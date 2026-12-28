import dns from 'node:dns/promises';
import tls from 'node:tls';
import type { FindingType, Severity } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { safeFetch } from '../../lib/httpClient.js';
import { assertMatchesAllowedDomain, validateOutboundUrl } from '../../lib/ssrfGuard.js';
import { Errors } from '../../lib/httpError.js';
import { createNotification } from '../../services/notificationService.js';

export interface TlsInspectionResult {
  valid: boolean;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  hostnameMatch: boolean;
  protocol: string | null;
  authorizationError: string | null;
}

export async function isWebsiteInMaintenance(websiteId: string, at = new Date()): Promise<boolean> {
  const win = await prisma.maintenanceWindow.findFirst({
    where: {
      websiteId,
      startsAt: { lte: at },
      endsAt: { gte: at },
    },
    select: { id: true },
  });
  return Boolean(win);
}

export async function inspectDnsRecords(hostname: string) {
  const cleanHost = hostname.split(':')[0]!;
  const [a, aaaa, mx, txt, ns] = await Promise.allSettled([
    dns.resolve4(cleanHost),
    dns.resolve6(cleanHost),
    dns.resolveMx(cleanHost),
    dns.resolveTxt(cleanHost),
    dns.resolveNs(cleanHost),
  ]);
  return {
    a: a.status === 'fulfilled' ? a.value : [],
    aaaa: aaaa.status === 'fulfilled' ? aaaa.value : [],
    mx: mx.status === 'fulfilled' ? mx.value.map((m) => `${m.priority} ${m.exchange}`) : [],
    txt: txt.status === 'fulfilled' ? txt.value.map((r) => r.join('')) : [],
    ns: ns.status === 'fulfilled' ? ns.value : [],
    resolvedAt: new Date().toISOString(),
  };
}

export async function inspectTlsCertificate(urlStr: string, allowedDomain: string): Promise<TlsInspectionResult | null> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:') return null;

  const validated = await validateOutboundUrl(urlStr, { allowedDomain });

  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: validated.resolvedIp,
        port: validated.port,
        servername: validated.hostname,
        rejectUnauthorized: false, // We inspect and report invalid certs instead of throwing blindly
        timeout: 8000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const authErr = socket.authorizationError ? String(socket.authorizationError) : null;
          const validToDate = cert.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validToDate
            ? Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          const hostnameErr = tls.checkServerIdentity(validated.hostname, cert);

          const subjectCn = cert.subject?.CN;
          resolve({
            valid: socket.authorized && !hostnameErr && (daysRemaining ?? -1) > 0,
            issuer: cert.issuer ? Object.values(cert.issuer).filter(Boolean).join(', ') : null,
            subject: Array.isArray(subjectCn) ? (subjectCn[0] ?? null) : (subjectCn ?? null),
            validFrom: cert.valid_from ? new Date(cert.valid_from).toISOString() : null,
            validTo: validToDate ? validToDate.toISOString() : null,
            daysRemaining,
            hostnameMatch: !hostnameErr,
            protocol: socket.getProtocol() ?? null,
            authorizationError: authErr ?? (hostnameErr ? hostnameErr.message : null),
          });
        } catch (err) {
          resolve({
            valid: false,
            issuer: null,
            subject: null,
            validFrom: null,
            validTo: null,
            daysRemaining: null,
            hostnameMatch: false,
            protocol: null,
            authorizationError: (err as Error).message,
          });
        } finally {
          socket.end();
        }
      }
    );

    socket.on('timeout', () => {
      socket.destroy();
      resolve({
        valid: false,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        hostnameMatch: false,
        protocol: null,
        authorizationError: 'TLS handshake timeout',
      });
    });

    socket.on('error', (err) => {
      resolve({
        valid: false,
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        hostnameMatch: false,
        protocol: null,
        authorizationError: err.message,
      });
    });
  });
}

async function upsertDedupFinding(params: {
  organizationId: string;
  websiteId: string;
  scanId: string;
  dedupKey: string;
  affectedUrl: string;
  findingType: FindingType;
  severity: Severity;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  description: string;
  currentValue?: string | null;
}) {
  const existing = await prisma.finding.findFirst({
    where: {
      websiteId: params.websiteId,
      dedupKey: params.dedupKey,
      status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
    },
  });

  if (existing) {
    return prisma.finding.update({
      where: { id: existing.id },
      data: {
        lastObservedAt: new Date(),
        occurrenceCount: { increment: 1 },
        scanId: params.scanId,
        severity: params.severity,
        title: params.title,
        description: params.description,
        currentValue: params.currentValue ?? existing.currentValue,
      },
    });
  }

  return prisma.finding.create({
    data: {
      organizationId: params.organizationId,
      websiteId: params.websiteId,
      scanId: params.scanId,
      dedupKey: params.dedupKey,
      affectedUrl: params.affectedUrl,
      findingType: params.findingType,
      severity: params.severity,
      confidence: params.confidence,
      title: params.title,
      description: params.description,
      currentValue: params.currentValue ?? null,
    },
  });
}

async function autoResolveFindings(websiteId: string, dedupKey: string, note: string) {
  await prisma.finding.updateMany({
    where: {
      websiteId,
      dedupKey,
      status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
    },
    data: {
      status: 'RESOLVED',
      reviewNotes: note,
      reviewedAt: new Date(),
      lastObservedAt: new Date(),
    },
  });
}

/**
 * Runs an availability + DNS + TLS + critical endpoint health check for a verified website.
 * Enforces confirmation probing, finding deduplication, recovery auto-resolution, and alerts.
 */
export async function runAvailabilityCheck(websiteId: string, options: { manual?: boolean } = {}) {
  if (env.SCANNER_KILL_SWITCH) {
    throw Errors.scannerDisabled();
  }

  const website = await prisma.website.findFirst({
    where: { id: websiteId, isDeleted: false },
    include: { monitoringConfig: true },
  });
  if (!website) throw Errors.notFound('Website not found');

  if (!options.manual && (website.verificationStatus !== 'VERIFIED' || !website.scopeApproved)) {
    throw Errors.unverifiedDomain();
  }
  if (options.manual && website.verificationStatus !== 'VERIFIED') {
    throw Errors.unverifiedDomain();
  }

  if (await isWebsiteInMaintenance(website.id)) {
    const skipped = await prisma.scan.create({
      data: {
        organizationId: website.organizationId,
        websiteId: website.id,
        type: 'AVAILABILITY',
        status: 'SKIPPED_MAINTENANCE',
        targetUrl: website.primaryUrl,
        probeLocation: env.SCANNER_PROBE_REGION,
        completedAt: new Date(),
      },
    });
    await prisma.website.update({
      where: { id: website.id },
      data: { healthStatus: 'MAINTENANCE', lastCheckAt: new Date() },
    });
    return skipped;
  }

  const previousHealth = website.healthStatus;
  const config = website.monitoringConfig;
  const startedAt = new Date();
  let httpStatus: number | null = null;
  let responseTimeMs: number | null = null;
  let finalUrl: string | null = null;
  let redirectChain: unknown = null;
  let errorMessage: string | null = null;
  let checkSucceeded = false;
  const diagnostics: { key: string; error: string }[] = [];

  try {
    const res = await safeFetch(website.primaryUrl, {
      allowedDomain: website.domain,
      timeoutMs: config?.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS,
      maxRedirects: config?.maxRedirects ?? env.SCANNER_MAX_REDIRECTS,
      maxBytes: env.SCANNER_MAX_RESPONSE_BYTES,
      method: 'GET',
    });
    httpStatus = res.statusCode;
    responseTimeMs = res.responseTimeMs;
    finalUrl = res.finalUrl;
    redirectChain = res.redirectChain;
    checkSucceeded = res.statusCode >= 200 && res.statusCode < 500;
  } catch (err) {
    errorMessage = (err as Error).message;
  }

  const dnsRecords = await inspectDnsRecords(website.domain).catch((err: unknown) => {
    const msg = (err as Error).message;
    logger.warn({ websiteId: website.id, domain: website.domain, err: msg }, 'DNS inspection failed');
    diagnostics.push({ key: 'dns_error', error: msg });
    return null;
  });

  const tlsInfo = await inspectTlsCertificate(website.primaryUrl, website.domain).catch((err: unknown) => {
    const msg = (err as Error).message;
    logger.warn({ websiteId: website.id, url: website.primaryUrl, err: msg }, 'TLS inspection failed');
    diagnostics.push({ key: 'tls_error', error: msg });
    return null;
  });

  let nextHealth: 'OPERATIONAL' | 'DEGRADED' | 'DOWN' = 'OPERATIONAL';
  let confirmationTriggered = false;

  if (!checkSucceeded || (httpStatus !== null && httpStatus >= 500)) {
    // Confirmation probe before declaring a confirmed outage (waits briefly then re-checks)
    confirmationTriggered = true;
    await new Promise((r) => setTimeout(r, 1500));
    let confirmFailed = true;
    try {
      const confirmRes = await safeFetch(website.primaryUrl, {
        allowedDomain: website.domain,
        timeoutMs: config?.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS,
        maxRedirects: config?.maxRedirects ?? env.SCANNER_MAX_REDIRECTS,
        method: 'GET',
      });
      confirmFailed = confirmRes.statusCode >= 500;
      if (!confirmFailed) {
        httpStatus = confirmRes.statusCode;
        responseTimeMs = confirmRes.responseTimeMs;
        finalUrl = confirmRes.finalUrl;
        checkSucceeded = true;
        errorMessage = null;
        nextHealth = 'DEGRADED';
      }
    } catch (err) {
      confirmFailed = true;
      errorMessage = (err as Error).message;
    }

    if (confirmFailed) {
      nextHealth = 'DOWN';
    }
  } else if (httpStatus !== null && httpStatus >= 400 && httpStatus < 500) {
    nextHealth = 'DEGRADED';
  } else if (responseTimeMs !== null && responseTimeMs >= (config?.responseTimeWarningMs ?? 2500)) {
    nextHealth = 'DEGRADED';
  } else if (tlsInfo && !tlsInfo.valid) {
    nextHealth = 'DEGRADED';
  }

  // Enforce configured criticalEndpoints policy (strictly scoped to website domain)
  const criticalEndpointResults: { endpoint: string; url: string; ok: boolean; statusCode: number | null; responseTimeMs: number | null; error?: string }[] = [];
  const rawEndpoints = (config?.criticalEndpoints ?? []).slice(0, 10);
  if (rawEndpoints.length > 0 && website.scopeApproved) {
    const base = new URL(website.primaryUrl);
    for (const rawEp of rawEndpoints) {
      const trimmed = rawEp.trim();
      if (!trimmed) continue;
      let epUrl: string;
      try {
        const u = new URL(trimmed, base.origin);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        assertMatchesAllowedDomain(u, website.domain);
        epUrl = u.toString();
      } catch (err) {
        const msg = (err as Error).message;
        logger.warn({ websiteId: website.id, endpoint: trimmed, err: msg }, 'Skipped invalid criticalEndpoint');
        criticalEndpointResults.push({ endpoint: trimmed, url: trimmed, ok: false, statusCode: null, responseTimeMs: null, error: msg });
        continue;
      }

      try {
        const epRes = await safeFetch(epUrl, {
          allowedDomain: website.domain,
          timeoutMs: Math.min(config?.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS, 8000),
          maxRedirects: Math.min(config?.maxRedirects ?? env.SCANNER_MAX_REDIRECTS, 3),
          maxBytes: 65_536,
          method: 'GET',
        });
        const ok = epRes.statusCode >= 200 && epRes.statusCode < 400;
        criticalEndpointResults.push({ endpoint: trimmed, url: epUrl, ok, statusCode: epRes.statusCode, responseTimeMs: epRes.responseTimeMs });
        if (!ok && nextHealth === 'OPERATIONAL') {
          nextHealth = 'DEGRADED';
        }
      } catch (err) {
        const msg = (err as Error).message;
        logger.warn({ websiteId: website.id, endpoint: epUrl, err: msg }, 'Critical endpoint probe failed');
        criticalEndpointResults.push({ endpoint: trimmed, url: epUrl, ok: false, statusCode: null, responseTimeMs: null, error: msg });
        if (nextHealth === 'OPERATIONAL') {
          nextHealth = 'DEGRADED';
        }
      }
    }
  }

  const combinedError =
    errorMessage ??
    (diagnostics.length > 0
      ? `[WARN] ${diagnostics.map((d) => `${d.key}: ${d.error}`).join('; ').slice(0, 500)}`
      : null);

  const completedAt = new Date();
  const scan = await prisma.scan.create({
    data: {
      organizationId: website.organizationId,
      websiteId: website.id,
      type: 'AVAILABILITY',
      status: checkSucceeded ? 'COMPLETED' : 'FAILED',
      isConfirmationProbe: confirmationTriggered,
      probeLocation: env.SCANNER_PROBE_REGION,
      targetUrl: website.primaryUrl,
      finalUrl,
      httpStatus,
      responseTimeMs,
      redirectChain: redirectChain ? (redirectChain as object) : undefined,
      dnsRecords: dnsRecords ? (dnsRecords as object) : undefined,
      tlsInfo: tlsInfo ? (tlsInfo as object) : undefined,
      errorMessage: combinedError,
      startedAt,
      completedAt,
      durationMs: completedAt.getTime() - startedAt.getTime(),
    },
  });

  // Record diagnostic and critical endpoint observations
  const obsToCreate: {
    organizationId: string;
    websiteId: string;
    scanId: string;
    url: string;
    category: string;
    key: string;
    valueJson: object;
  }[] = [];

  for (const d of diagnostics) {
    obsToCreate.push({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      url: website.primaryUrl,
      category: 'DIAGNOSTIC',
      key: d.key,
      valueJson: { error: d.error },
    });
  }
  for (const ep of criticalEndpointResults) {
    obsToCreate.push({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      url: ep.url,
      category: 'CRITICAL_ENDPOINT',
      key: ep.endpoint,
      valueJson: ep,
    });
  }
  if (obsToCreate.length > 0) {
    await prisma.scanObservation.createMany({ data: obsToCreate });
  }

  await prisma.website.update({
    where: { id: website.id },
    data: {
      healthStatus: nextHealth,
      lastCheckAt: completedAt,
      ...(checkSucceeded ? { lastSuccessfulCheckAt: completedAt, consecutiveFailures: 0 } : { consecutiveFailures: { increment: 1 } }),
      ...(responseTimeMs !== null ? { lastResponseTimeMs: responseTimeMs } : {}),
      ...(httpStatus !== null ? { lastHttpStatus: httpStatus } : {}),
      ...(tlsInfo?.validTo ? { tlsExpiresAt: new Date(tlsInfo.validTo) } : {}),
      ...(tlsInfo?.issuer ? { tlsIssuer: tlsInfo.issuer } : {}),
    },
  });

  // Critical endpoint findings & auto-resolution
  for (const ep of criticalEndpointResults) {
    const epKey = `critical-ep:${website.id}:${ep.endpoint}`;
    if (!ep.ok) {
      await upsertDedupFinding({
        organizationId: website.organizationId,
        websiteId: website.id,
        scanId: scan.id,
        dedupKey: epKey,
        affectedUrl: ep.url,
        findingType: 'OUTAGE_CONFIRMED',
        severity: 'HIGH',
        confidence: 'HIGH',
        title: `Critical endpoint failing: ${ep.endpoint}`,
        description: `Configured critical endpoint "${ep.endpoint}" returned ${ep.statusCode !== null ? `HTTP ${ep.statusCode}` : ep.error ?? 'error'}.`,
        currentValue: ep.statusCode !== null ? `HTTP ${ep.statusCode}` : ep.error ?? 'error',
      });
    } else {
      await autoResolveFindings(website.id, epKey, `Auto-resolved: critical endpoint ${ep.endpoint} returned HTTP ${ep.statusCode}.`);
    }
  }

  // Persistent HTTP 4xx / 404 finding & auto-resolution
  const http4xxKey = `http-4xx:${website.id}`;
  if (nextHealth !== 'DOWN' && httpStatus !== null && httpStatus >= 400 && httpStatus < 500) {
    const sev: Severity = httpStatus === 404 ? 'HIGH' : 'MEDIUM';
    await upsertDedupFinding({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      dedupKey: http4xxKey,
      affectedUrl: finalUrl || website.primaryUrl,
      findingType: 'OUTAGE_CONFIRMED',
      severity: sev,
      confidence: 'HIGH',
      title: `HTTP ${httpStatus} response on ${website.name}`,
      description: `Primary URL returned client error HTTP ${httpStatus} from probe "${env.SCANNER_PROBE_REGION}". Review routing, deployment, or access rules.`,
      currentValue: `HTTP ${httpStatus}`,
    });
    await createNotification({
      organizationId: website.organizationId,
      type: 'OUTAGE_ALERT',
      severity: sev,
      title: `HTTP ${httpStatus}: ${website.name}`,
      message: `Primary URL ${website.primaryUrl} returned HTTP ${httpStatus}.`,
      dedupKey: http4xxKey,
      dedupWindowMinutes: 60,
      relatedEntityType: 'WEBSITE',
      relatedEntityId: website.id,
    });
  } else if (httpStatus !== null && httpStatus >= 200 && httpStatus < 400) {
    await autoResolveFindings(website.id, http4xxKey, `Auto-resolved: primary URL recovered to HTTP ${httpStatus}.`);
  }

  // Deduplicated outage alert & incident creation
  const outageDedupKey = `outage:${website.id}`;
  if (nextHealth === 'DOWN') {
    await upsertDedupFinding({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      dedupKey: outageDedupKey,
      affectedUrl: website.primaryUrl,
      findingType: 'OUTAGE_CONFIRMED',
      severity: 'CRITICAL',
      confidence: 'HIGH',
      title: `Confirmed availability outage on ${website.name}`,
      description: `Two consecutive checks from probe "${env.SCANNER_PROBE_REGION}" failed. Last error: ${errorMessage ?? `HTTP ${httpStatus}`}. Treat as an indicator for operator investigation.`,
      currentValue: errorMessage ?? `HTTP ${httpStatus}`,
    });

    const existingIncident = await prisma.incident.findFirst({
      where: {
        websiteId: website.id,
        dedupKey: outageDedupKey,
        status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'REOPENED'] },
      },
    });

    if (!existingIncident) {
      const incident = await prisma.incident.create({
        data: {
          organizationId: website.organizationId,
          websiteId: website.id,
          dedupKey: outageDedupKey,
          title: `Outage detected on ${website.name}`,
          description: `Confirmed by secondary probe check (${env.SCANNER_PROBE_REGION}). Error: ${errorMessage ?? `HTTP ${httpStatus}`}`,
          severity: 'CRITICAL',
          status: 'OPEN',
        },
      });
      await prisma.incidentTimelineEvent.create({
        data: {
          organizationId: website.organizationId,
          incidentId: incident.id,
          eventType: 'CREATED',
          summary: `Incident automatically opened after confirmed availability probe failure (${errorMessage ?? `HTTP ${httpStatus}`}).`,
        },
      });
      await createNotification({
        organizationId: website.organizationId,
        type: 'OUTAGE_ALERT',
        severity: 'CRITICAL',
        title: `Outage: ${website.name}`,
        message: `Availability check confirmed down (${errorMessage ?? `HTTP ${httpStatus}`}).`,
        dedupKey: outageDedupKey,
        dedupWindowMinutes: 30,
        relatedEntityType: 'INCIDENT',
        relatedEntityId: incident.id,
      });
    }
  } else if (nextHealth === 'OPERATIONAL') {
    // Recovery transition: auto-resolve open outage findings & incidents + notify!
    const openOutageIncidents = await prisma.incident.findMany({
      where: {
        websiteId: website.id,
        dedupKey: outageDedupKey,
        status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'REOPENED'] },
      },
    });
    const resolvedFindings = await prisma.finding.updateMany({
      where: {
        websiteId: website.id,
        dedupKey: outageDedupKey,
        status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      },
      data: {
        status: 'RESOLVED',
        reviewNotes: `Auto-resolved after HTTP ${httpStatus} recovery check.`,
        reviewedAt: completedAt,
        lastObservedAt: completedAt,
      },
    });

    if (previousHealth === 'DOWN' || openOutageIncidents.length > 0 || resolvedFindings.count > 0) {
      for (const inc of openOutageIncidents) {
        await prisma.incident.update({
          where: { id: inc.id },
          data: {
            status: 'RESOLVED',
            resolvedAt: completedAt,
            resolutionSummary: `Automatically resolved when ${website.name} recovered to HTTP ${httpStatus} (${responseTimeMs ?? 0} ms).`,
          },
        });
        await prisma.incidentTimelineEvent.create({
          data: {
            organizationId: website.organizationId,
            incidentId: inc.id,
            eventType: 'AUTO_RESOLVED',
            summary: `Automatically resolved after healthy check returned HTTP ${httpStatus} (${responseTimeMs ?? 0} ms) from probe "${env.SCANNER_PROBE_REGION}".`,
          },
        });
      }

      await createNotification({
        organizationId: website.organizationId,
        type: 'RECOVERY_ALERT',
        severity: 'INFO',
        title: `Recovered: ${website.name}`,
        message: `${website.name} is back OPERATIONAL (HTTP ${httpStatus}, ${responseTimeMs ?? 0} ms). ${openOutageIncidents.length} incident(s) auto-resolved.`,
        dedupKey: `recovery:${website.id}:${scan.id}`,
        dedupWindowMinutes: 15,
        relatedEntityType: openOutageIncidents[0] ? 'INCIDENT' : 'WEBSITE',
        relatedEntityId: openOutageIncidents[0]?.id ?? website.id,
      });
    }
  }

  // TLS expiry alert
  if (tlsInfo?.daysRemaining !== null && tlsInfo?.daysRemaining !== undefined) {
    const warnDays = config?.tlsExpiryWarningDays ?? 30;
    const tlsDedupKey = `tls-expiry:${website.id}`;
    if (tlsInfo.daysRemaining <= warnDays) {
      const sev: Severity = tlsInfo.daysRemaining <= 7 ? 'CRITICAL' : 'HIGH';
      await upsertDedupFinding({
        organizationId: website.organizationId,
        websiteId: website.id,
        scanId: scan.id,
        dedupKey: tlsDedupKey,
        affectedUrl: website.primaryUrl,
        findingType: tlsInfo.daysRemaining <= 0 ? 'TLS_INVALID' : 'TLS_EXPIRING_SOON',
        severity: sev,
        confidence: 'HIGH',
        title: `TLS certificate ${tlsInfo.daysRemaining <= 0 ? 'expired' : `expires in ${tlsInfo.daysRemaining} days`}`,
        description: `Certificate issued by "${tlsInfo.issuer ?? 'Unknown'}" expires on ${tlsInfo.validTo}.`,
        currentValue: `${tlsInfo.daysRemaining} days remaining`,
      });
      await createNotification({
        organizationId: website.organizationId,
        type: 'TLS_EXPIRY_ALERT',
        severity: sev,
        title: `TLS Expiry Warning: ${website.name}`,
        message: `Certificate expires in ${tlsInfo.daysRemaining} days.`,
        dedupKey: tlsDedupKey,
        dedupWindowMinutes: 1440,
        relatedEntityType: 'WEBSITE',
        relatedEntityId: website.id,
      });
    } else {
      await autoResolveFindings(website.id, tlsDedupKey, `Auto-resolved: TLS certificate valid for ${tlsInfo.daysRemaining} days.`);
    }
  }

  return scan;
}
