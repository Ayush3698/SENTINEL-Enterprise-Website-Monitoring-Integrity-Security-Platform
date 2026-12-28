import type { FindingType, Severity } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { sha256Hex } from '../../lib/crypto.js';
import { createNotification } from '../../services/notificationService.js';

interface CandidateFinding {
  findingType: FindingType;
  severity: Severity;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  affectedUrl: string;
  title: string;
  description: string;
  previousValue?: string | null;
  currentValue?: string | null;
  previousHash?: string | null;
  currentHash?: string | null;
}

/**
 * Compares the current integrity scan against the website's baseline scan
 * (and most recent prior scan), creating deduplicated reviewable findings.
 *
 * IMPORTANT: Findings are indicators for human investigation, not proof of an attack.
 */
export async function runChangeDetection(currentScanId: string, evidenceId?: string) {
  const current = await prisma.scan.findUnique({
    where: { id: currentScanId },
    include: { resources: true, website: true },
  });
  if (!current) return [];

  const baselineScanId = current.website.baselineScanId;
  let reference = baselineScanId
    ? await prisma.scan.findUnique({ where: { id: baselineScanId }, include: { resources: true } })
    : null;

  if (!reference || reference.id === current.id) {
    reference = await prisma.scan.findFirst({
      where: {
        websiteId: current.websiteId,
        type: 'INTEGRITY',
        status: 'COMPLETED',
        id: { not: current.id },
      },
      orderBy: { createdAt: 'desc' },
      include: { resources: true },
    });
  }

  if (!reference) return [];

  const candidates: CandidateFinding[] = [];

  // 1. HTML fingerprint drift
  if (reference.htmlFingerprint && current.htmlFingerprint && reference.htmlFingerprint !== current.htmlFingerprint) {
    candidates.push({
      findingType: 'FINGERPRINT_CHANGED',
      severity: 'MEDIUM',
      confidence: 'HIGH',
      affectedUrl: current.finalUrl || current.targetUrl,
      title: 'Page HTML structural fingerprint changed',
      description:
        'The structural content fingerprint differs from the approved baseline. Review whether an authorized deployment or content update occurred.',
      previousHash: reference.htmlFingerprint,
      currentHash: current.htmlFingerprint,
    });
  }

  // 2. Redirect chain changes
  const prevChain = JSON.stringify(reference.redirectChain ?? []);
  const currChain = JSON.stringify(current.redirectChain ?? []);
  if (prevChain !== currChain) {
    candidates.push({
      findingType: 'REDIRECT_CHANGED',
      severity: 'HIGH',
      confidence: 'HIGH',
      affectedUrl: current.targetUrl,
      title: 'Redirect chain changed from baseline',
      description:
        'The observed HTTP redirect chain changed. Unexpected redirects warrant immediate human review.',
      previousValue: prevChain,
      currentValue: currChain,
      previousHash: sha256Hex(prevChain),
      currentHash: sha256Hex(currChain),
    });
  }

  // 3. HTTPS downgrade check
  if (
    reference.finalUrl?.startsWith('https://') &&
    current.finalUrl &&
    current.finalUrl.startsWith('http://')
  ) {
    candidates.push({
      findingType: 'HTTPS_DOWNGRADE',
      severity: 'CRITICAL',
      confidence: 'HIGH',
      affectedUrl: current.finalUrl,
      title: 'HTTPS downgrade detected',
      description: 'Page previously resolved over HTTPS and now resolves over unencrypted HTTP.',
      previousValue: reference.finalUrl,
      currentValue: current.finalUrl,
    });
  }

  // 4. Security headers drift
  const prevHeaders = (reference.securityHeaders ?? {}) as Record<string, string | null>;
  const currHeaders = (current.securityHeaders ?? {}) as Record<string, string | null>;
  const allHeaderKeys = new Set([...Object.keys(prevHeaders), ...Object.keys(currHeaders)]);

  for (const key of allHeaderKeys) {
    const prev = prevHeaders[key] ?? null;
    const curr = currHeaders[key] ?? null;
    if (prev && !curr) {
      candidates.push({
        findingType: 'HEADER_REMOVED',
        severity: key === 'content-security-policy' || key === 'strict-transport-security' ? 'HIGH' : 'MEDIUM',
        confidence: 'HIGH',
        affectedUrl: current.finalUrl || current.targetUrl,
        title: `Security header removed: ${key}`,
        description: `The "${key}" HTTP security header was present in the baseline scan and is now missing.`,
        previousValue: prev,
        currentValue: null,
      });
    } else if (!prev && curr) {
      candidates.push({
        findingType: 'HEADER_ADDED',
        severity: 'INFO',
        confidence: 'HIGH',
        affectedUrl: current.finalUrl || current.targetUrl,
        title: `Security header added: ${key}`,
        description: `The "${key}" HTTP header was added compared to the baseline scan.`,
        previousValue: null,
        currentValue: curr,
      });
    } else if (prev !== curr) {
      candidates.push({
        findingType: 'HEADER_CHANGED',
        severity: 'MEDIUM',
        confidence: 'HIGH',
        affectedUrl: current.finalUrl || current.targetUrl,
        title: `Security header modified: ${key}`,
        description: `The value of "${key}" changed relative to the baseline scan.`,
        previousValue: prev,
        currentValue: curr,
      });
    }
  }

  // 5. Script & resource inventory comparison
  const prevResources = new Map(reference.resources.map((r) => [`${r.resourceType}:${r.url}`, r]));
  const currResources = new Map(current.resources.map((r) => [`${r.resourceType}:${r.url}`, r]));

  for (const [k, currRes] of currResources.entries()) {
    const prevRes = prevResources.get(k);
    if (!prevRes) {
      if (currRes.resourceType === 'SCRIPT') {
        candidates.push({
          findingType: 'SCRIPT_ADDED',
          severity: currRes.isExternal ? 'HIGH' : 'MEDIUM',
          confidence: 'HIGH',
          affectedUrl: currRes.url,
          title: `${currRes.isExternal ? 'External' : 'New'} script detected`,
          description: `Script "${currRes.url}" was not present in the baseline inventory. Verify whether this resource is approved.`,
          currentValue: currRes.url,
          currentHash: currRes.sha256Hash,
        });
      } else {
        candidates.push({
          findingType: 'RESOURCE_ADDED',
          severity: 'LOW',
          confidence: 'MEDIUM',
          affectedUrl: currRes.url,
          title: `New ${currRes.resourceType.toLowerCase()} resource observed`,
          description: `Resource "${currRes.url}" was added since the baseline scan.`,
          currentValue: currRes.url,
        });
      }
    } else if (
      currRes.resourceType === 'SCRIPT' &&
      prevRes.sha256Hash &&
      currRes.sha256Hash &&
      prevRes.sha256Hash !== currRes.sha256Hash
    ) {
      candidates.push({
        findingType: 'SCRIPT_HASH_CHANGED',
        severity: 'HIGH',
        confidence: 'HIGH',
        affectedUrl: currRes.url,
        title: `Script content hash changed: ${currRes.url}`,
        description: `The SHA-256 hash of script "${currRes.url}" no longer matches the baseline hash.`,
        previousHash: prevRes.sha256Hash,
        currentHash: currRes.sha256Hash,
        previousValue: prevRes.sha256Hash,
        currentValue: currRes.sha256Hash,
      });
    }
  }

  for (const [k, prevRes] of prevResources.entries()) {
    if (!currResources.has(k)) {
      candidates.push({
        findingType: prevRes.resourceType === 'SCRIPT' ? 'SCRIPT_REMOVED' : 'RESOURCE_REMOVED',
        severity: prevRes.resourceType === 'SCRIPT' ? 'MEDIUM' : 'LOW',
        confidence: 'HIGH',
        affectedUrl: prevRes.url,
        title: `${prevRes.resourceType === 'SCRIPT' ? 'Script' : 'Resource'} removed from baseline`,
        description: `"${prevRes.url}" was observed in the baseline scan but is no longer present.`,
        previousValue: prevRes.url,
        previousHash: prevRes.sha256Hash,
      });
    }
  }

  // Persist with deduplication so repeated scans update occurrenceCount rather than spamming duplicates.
  // Include normalized title (e.g. header name) so distinct header removals never collide on dedupKey.
  const persisted = [];
  for (const c of candidates) {
    const dedupKey = sha256Hex(
      `${current.websiteId}:${c.findingType}:${c.title.trim().toLowerCase()}:${c.affectedUrl}:${c.currentHash ?? ''}:${c.currentValue ?? ''}`
    ).slice(0, 32);
    const existing = await prisma.finding.findFirst({
      where: {
        websiteId: current.websiteId,
        dedupKey,
        status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      },
    });

    if (existing) {
      const updated = await prisma.finding.update({
        where: { id: existing.id },
        data: {
          lastObservedAt: new Date(),
          occurrenceCount: { increment: 1 },
          scanId: current.id,
          ...(evidenceId ? { evidenceId } : {}),
        },
      });
      persisted.push(updated);
    } else {
      const created = await prisma.finding.create({
        data: {
          organizationId: current.organizationId,
          websiteId: current.websiteId,
          scanId: current.id,
          dedupKey,
          affectedUrl: c.affectedUrl,
          findingType: c.findingType,
          severity: c.severity,
          confidence: c.confidence,
          title: c.title,
          description: c.description,
          previousValue: c.previousValue ?? null,
          currentValue: c.currentValue ?? null,
          previousHash: c.previousHash ?? null,
          currentHash: c.currentHash ?? null,
          evidenceId: evidenceId ?? null,
          isDemoData: current.isDemoData,
        },
      });
      persisted.push(created);

      if (c.severity === 'CRITICAL' || c.severity === 'HIGH') {
        await createNotification({
          organizationId: current.organizationId,
          type: 'SECURITY_CHANGE_ALERT',
          severity: c.severity,
          title: `${c.severity}: ${c.title}`,
          message: `${current.website.name} — ${c.description}`,
          dedupKey: `finding:${dedupKey}`,
          dedupWindowMinutes: 120,
          relatedEntityType: 'FINDING',
          relatedEntityId: created.id,
        });
      }
    }
  }

  // Flag website as degraded if high/critical findings exist and website isn't already DOWN
  const hasSevere = persisted.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');
  if (hasSevere && current.website.healthStatus === 'OPERATIONAL') {
    await prisma.website.update({
      where: { id: current.websiteId },
      data: { healthStatus: 'DEGRADED' },
    });
  }

  return persisted;
}
