import { loadSafeHtml } from '../../lib/safeHtml.js';
import fs from 'node:fs';
import type { FindingType, Severity } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { safeFetch } from '../../lib/httpClient.js';
import { assertMatchesAllowedDomain, isLocalTestWebsite, validateOutboundUrl } from '../../lib/ssrfGuard.js';
import { sha256Hex, sha256CanonicalJson } from '../../lib/crypto.js';
import { Errors } from '../../lib/httpError.js';
import { storageService } from '../../services/storage/storageService.js';
import { createNotification } from '../../services/notificationService.js';
import { runChangeDetection } from './changeDetection.engine.js';
import { inspectDnsRecords, inspectTlsCertificate, isWebsiteInMaintenance } from '../monitoring/monitoring.engine.js';

const TRACKED_SECURITY_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'x-frame-options',
] as const;

const HEADER_POSTURE_SEVERITY: Record<(typeof TRACKED_SECURITY_HEADERS)[number], Severity> = {
  'content-security-policy': 'MEDIUM',
  'strict-transport-security': 'MEDIUM',
  'x-content-type-options': 'LOW',
  'referrer-policy': 'LOW',
  'permissions-policy': 'LOW',
  'x-frame-options': 'LOW',
};

const SECRET_PATTERNS: { id: string; label: string; regex: RegExp }[] = [
  { id: 'aws_access_key', label: 'Potential AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github_pat', label: 'Potential GitHub Personal Access Token', regex: /\bghp_[A-Za-z0-9]{36}\b/ },
  { id: 'slack_token', label: 'Potential Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { id: 'private_key_pem', label: 'Private Key PEM Block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
];

// Standard harmless AV test string (not malware)
const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

const EXPOSED_FILE_PROBES: { path: string; label: string; validate: (body: string) => boolean }[] = [
  {
    path: '/.env',
    label: 'Exposed environment file (/.env)',
    validate: (body) => /^[A-Z_][A-Z0-9_]{2,}\s*=\s*\S+/m.test(body),
  },
  {
    path: '/.git/config',
    label: 'Exposed Git configuration (/.git/config)',
    validate: (body) => body.includes('[core]') && body.includes('repositoryformatversion'),
  },
];

export interface CapturedResource {
  resourceType: 'SCRIPT' | 'STYLESHEET' | 'IMAGE' | 'IFRAME';
  url: string;
  isExternal: boolean;
  sha256Hash: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  integrityAttr: string | null;
}

interface PostureCandidate {
  dedupKey: string;
  findingType: FindingType;
  severity: Severity;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  affectedUrl: string;
  title: string;
  description: string;
  currentValue?: string | null;
  currentHash?: string | null;
}

function isExternalUrl(resourceUrl: string, baseUrl: string): boolean {
  try {
    const r = new URL(resourceUrl, baseUrl);
    const b = new URL(baseUrl);
    return r.host.toLowerCase() !== b.host.toLowerCase();
  } catch {
    return false;
  }
}

function computeHtmlFingerprint(html: string): string {
  const $ = loadSafeHtml(html);
  const scripts = $('script')
    .map((_, el) => $(el).attr('src') || `inline:${sha256Hex($(el).html() || '').slice(0, 16)}`)
    .get();
  const styles = $('link[rel="stylesheet"]')
    .map((_, el) => $(el).attr('href') || '')
    .get();
  const metaDesc = $('meta[name="description"]').attr('content') || '';
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();

  const structuralPayload = {
    title: $('title').text().trim(),
    metaDesc,
    scripts,
    styles,
    headings: $('h1,h2,h3')
      .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get(),
    links: $('a[href]')
      .slice(0, 100)
      .map((_, el) => $(el).attr('href') || '')
      .get(),
    textHash: sha256Hex(bodyText),
  };

  return sha256CanonicalJson(structuralPayload).hash;
}

function detectChromiumPath(): string | undefined {
  if (env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) return env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function tryPlaywrightRender(
  url: string,
  allowedDomain: string
): Promise<{ html: string; usedPlaywright: boolean; playwrightError?: string }> {
  if (!env.PLAYWRIGHT_ENABLED) {
    return { html: '', usedPlaywright: false };
  }
  try {
    const { chromium } = await import('playwright-core');
    const launchOpts: Parameters<typeof chromium.launch>[0] = {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    };
    const detected = detectChromiumPath();
    if (detected) {
      launchOpts.executablePath = detected;
    }

    const browser = await chromium.launch(launchOpts);
    try {
      const context = await browser.newContext({
        userAgent: env.SCANNER_USER_AGENT,
        javaScriptEnabled: true,
      });
      const page = await context.newPage();

      // Strictly enforce SSRF policy on every browser sub-request (IPv4/IPv6/loopback/RFC1918/metadata/DNS)
      await page.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith('data:') || reqUrl.startsWith('about:blank')) {
          return route.continue();
        }
        try {
          const parsed = new URL(reqUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return route.abort('blockedbyclient');
          }
          // Same-domain sub-requests (including dev demo target when scanning the demo target itself) must pass full SSRF guard
          // TODO: RE-ENABLE BEFORE PRODUCTION — uses isLocalTestWebsite so domain="localhost" works with localhost:8000/127.0.0.1:8000 during local testing.
          const isTargetDemoSite = isLocalTestWebsite(allowedDomain, url);
          await validateOutboundUrl(reqUrl, {
            allowedDomain: isLocalTestWebsite(parsed.host, reqUrl) ? allowedDomain : undefined,
            allowDemoTarget: isTargetDemoSite,
          });
          return route.continue();
        } catch {
          return route.abort('blockedbyclient');
        }
      });

      await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
      const html = await page.content();
      return { html, usedPlaywright: true };
    } finally {
      await browser.close();
    }
  } catch (err) {
    const msg = (err as Error).message;
    logger.warn({ url, err: msg }, 'Playwright render failed; falling back to static HTTP HTML');
    return { html: '', usedPlaywright: false, playwrightError: msg };
  }
}

function evaluateSetCookieHeaders(
  websiteId: string,
  pageUrl: string,
  rawSetCookie: string | undefined,
  isHttps: boolean
): PostureCandidate[] {
  if (!rawSetCookie) return [];
  const findings: PostureCandidate[] = [];
  // httpClient joins header arrays with ", "; split cookie definitions conservatively while ignoring Expires commas
  const cookieEntries = rawSetCookie.split(/,\s*(?=[^;,\s]+=)/);
  for (const entry of cookieEntries.slice(0, 15)) {
    const namePart = entry.split('=')[0]?.trim() || 'cookie';
    const lower = entry.toLowerCase();
    const missing: string[] = [];
    if (isHttps && !lower.includes('; secure') && !lower.includes(';secure')) missing.push('Secure');
    if (!lower.includes('; httponly') && !lower.includes(';httponly')) missing.push('HttpOnly');
    if (!lower.includes('; samesite=') && !lower.includes(';samesite=')) missing.push('SameSite');

    if (missing.length > 0) {
      const highRisk = missing.includes('Secure') || missing.includes('HttpOnly');
      findings.push({
        dedupKey: `cookie-sec:${websiteId}:${namePart.toLowerCase()}`,
        findingType: 'HEADER_CHANGED',
        severity: highRisk ? 'MEDIUM' : 'LOW',
        confidence: 'HIGH',
        affectedUrl: pageUrl,
        title: `Insecure cookie flags on "${namePart}"`,
        description: `Set-Cookie header for "${namePart}" is missing recommended security attribute(s): ${missing.join(', ')}.`,
        currentValue: `Missing: ${missing.join(', ')}`,
      });
    }
  }
  return findings;
}

function scanTextForSignatures(
  websiteId: string,
  sourceUrl: string,
  text: string
): PostureCandidate[] {
  const found: PostureCandidate[] = [];
  for (const pat of SECRET_PATTERNS) {
    const m = pat.regex.exec(text);
    if (m) {
      // NEVER store raw secret values — only a masked label & short SHA-256 fingerprint!
      const redactedDigest = sha256Hex(m[0]).slice(0, 8);
      found.push({
        dedupKey: `secret-pattern:${websiteId}:${pat.id}:${sourceUrl}`,
        findingType: 'RESOURCE_MODIFIED',
        severity: 'CRITICAL',
        confidence: 'HIGH',
        affectedUrl: sourceUrl,
        title: `${pat.label} exposed in response`,
        description: `Response body matched pattern "${pat.id}" (value redacted; hash prefix ${redactedDigest}). Rotate the credential if genuine and remove it from public assets.`,
        currentHash: redactedDigest,
        currentValue: `REDACTED:${pat.id}:${redactedDigest}`,
      });
    }
  }
  if (text.includes(EICAR_SIGNATURE)) {
    found.push({
      dedupKey: `eicar-sig:${websiteId}:${sourceUrl}`,
      findingType: 'RESOURCE_MODIFIED',
      severity: 'CRITICAL',
      confidence: 'HIGH',
      affectedUrl: sourceUrl,
      title: 'EICAR test malware signature detected',
      description: 'Fetched response contains the standard harmless EICAR test signature. Verify whether this is an authorized test fixture or unexpected injected content.',
      currentValue: 'EICAR-TEST-SIGNATURE',
    });
  }
  return found;
}

async function persistPostureFindings(params: {
  organizationId: string;
  websiteId: string;
  websiteName: string;
  scanId: string;
  evidenceId: string;
  isDemoData: boolean;
  candidates: PostureCandidate[];
}) {
  const activeKeys = new Set<string>();
  const persisted = [];

  for (const c of params.candidates) {
    activeKeys.add(c.dedupKey);
    const existing = await prisma.finding.findFirst({
      where: {
        websiteId: params.websiteId,
        dedupKey: c.dedupKey,
        status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      },
    });
    if (existing) {
      const updated = await prisma.finding.update({
        where: { id: existing.id },
        data: {
          scanId: params.scanId,
          evidenceId: params.evidenceId,
          severity: c.severity,
          title: c.title,
          description: c.description,
          currentValue: c.currentValue ?? existing.currentValue,
          currentHash: c.currentHash ?? existing.currentHash,
          lastObservedAt: new Date(),
          occurrenceCount: { increment: 1 },
        },
      });
      persisted.push(updated);
    } else {
      const created = await prisma.finding.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          scanId: params.scanId,
          evidenceId: params.evidenceId,
          dedupKey: c.dedupKey,
          affectedUrl: c.affectedUrl,
          findingType: c.findingType,
          severity: c.severity,
          confidence: c.confidence,
          title: c.title,
          description: c.description,
          currentValue: c.currentValue ?? null,
          currentHash: c.currentHash ?? null,
          isDemoData: params.isDemoData,
        },
      });
      persisted.push(created);

      if (c.severity === 'CRITICAL' || c.severity === 'HIGH') {
        await createNotification({
          organizationId: params.organizationId,
          type: 'SECURITY_CHANGE_ALERT',
          severity: c.severity,
          title: `${c.severity}: ${c.title}`,
          message: `${params.websiteName} — ${c.description}`,
          dedupKey: `posture:${c.dedupKey}`,
          dedupWindowMinutes: 120,
          relatedEntityType: 'FINDING',
          relatedEntityId: created.id,
        });
      }
    }
  }

  // Auto-resolve previously open posture findings that no longer trigger
  const posturePrefixes = [
    `missing-hdr:${params.websiteId}:`,
    `sri:${params.websiteId}:`,
    `cookie-sec:${params.websiteId}:`,
    `mixed-content:${params.websiteId}:`,
    `exposed-file:${params.websiteId}:`,
    `secret-pattern:${params.websiteId}:`,
    `eicar-sig:${params.websiteId}:`,
  ];
  const openPosture = await prisma.finding.findMany({
    where: {
      websiteId: params.websiteId,
      status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      OR: posturePrefixes.map((prefix) => ({ dedupKey: { startsWith: prefix } })),
    },
    select: { id: true, dedupKey: true },
  });
  const toResolve = openPosture.filter((f) => !activeKeys.has(f.dedupKey)).map((f) => f.id);
  if (toResolve.length > 0) {
    await prisma.finding.updateMany({
      where: { id: { in: toResolve } },
      data: {
        status: 'RESOLVED',
        reviewNotes: 'Auto-resolved: security posture condition no longer observed.',
        reviewedAt: new Date(),
        lastObservedAt: new Date(),
      },
    });
  }

  return persisted;
}

export async function runIntegrityScan(
  websiteId: string,
  options: { isBaseline?: boolean; bypassScopeCheckForDemo?: boolean } = {}
) {
  if (env.SCANNER_KILL_SWITCH) throw Errors.scannerDisabled();

  const website = await prisma.website.findFirst({
    where: { id: websiteId, isDeleted: false },
    include: { monitoringConfig: true },
  });
  if (!website) throw Errors.notFound('Website not found');

  if (!options.bypassScopeCheckForDemo && website.verificationStatus !== 'VERIFIED') {
    throw Errors.unverifiedDomain();
  }

  if (await isWebsiteInMaintenance(website.id)) {
    const skippedScan = await prisma.scan.create({
      data: {
        organizationId: website.organizationId,
        websiteId: website.id,
        type: 'INTEGRITY',
        status: 'SKIPPED_MAINTENANCE',
        targetUrl: website.primaryUrl,
        probeLocation: env.SCANNER_PROBE_REGION,
        completedAt: new Date(),
      },
    });
    return { scan: skippedScan, evidence: null, findings: [] };
  }

  const startedAt = new Date();
  const config = website.monitoringConfig;
  const diagnostics: { key: string; error: string }[] = [];

  const fetchRes = await safeFetch(website.primaryUrl, {
    allowedDomain: website.domain,
    timeoutMs: config?.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS,
    maxRedirects: config?.maxRedirects ?? env.SCANNER_MAX_REDIRECTS,
    maxBytes: env.SCANNER_MAX_RESPONSE_BYTES,
  });

  let html = fetchRes.body.toString('utf8');
  let usedPlaywright = false;
  if (config?.enablePlaywrightScan !== false) {
    const rendered = await tryPlaywrightRender(fetchRes.finalUrl, website.domain);
    if (rendered.usedPlaywright && rendered.html.length > 0) {
      html = rendered.html;
      usedPlaywright = true;
    } else if (rendered.playwrightError) {
      diagnostics.push({ key: 'playwright_fallback', error: rendered.playwrightError });
    }
  }

  const $ = loadSafeHtml(html);
  const pageTitle = $('title').text().trim() || null;
  const htmlFingerprint = computeHtmlFingerprint(html);
  const isPageHttps = fetchRes.finalUrl.startsWith('https://');

  const securityHeaders: Record<string, string | null> = {};
  for (const hdr of TRACKED_SECURITY_HEADERS) {
    securityHeaders[hdr] = fetchRes.headers[hdr] ?? null;
  }

  // Extract scripts, stylesheets, images, iframes + check first-party scripts for signatures
  const resources: CapturedResource[] = [];
  const postureCandidates: PostureCandidate[] = [];

  // 1. Absolute missing security headers check
  for (const hdr of TRACKED_SECURITY_HEADERS) {
    if (hdr === 'strict-transport-security' && !isPageHttps) continue;
    if (!securityHeaders[hdr]) {
      postureCandidates.push({
        dedupKey: `missing-hdr:${website.id}:${hdr}`,
        findingType: 'HEADER_CHANGED',
        severity: HEADER_POSTURE_SEVERITY[hdr],
        confidence: 'HIGH',
        affectedUrl: fetchRes.finalUrl,
        title: `Missing security header: ${hdr}`,
        description: `HTTP response for ${fetchRes.finalUrl} does not include the "${hdr}" security header.`,
        currentValue: 'MISSING',
      });
    }
  }

  // 2. Insecure Set-Cookie flags
  postureCandidates.push(
    ...evaluateSetCookieHeaders(website.id, fetchRes.finalUrl, fetchRes.headers['set-cookie'], isPageHttps)
  );

  // 3. Secret-pattern & EICAR check on page HTML
  postureCandidates.push(...scanTextForSignatures(website.id, fetchRes.finalUrl, html));

  const scriptEls = $('script').toArray().slice(0, 50);
  for (const el of scriptEls) {
    const src = $(el).attr('src');
    const integrity = $(el).attr('integrity') ?? null;
    if (src) {
      const fullUrl = new URL(src, fetchRes.finalUrl).toString();
      const external = isExternalUrl(fullUrl, fetchRes.finalUrl);
      let scriptHash: string | null = null;
      let sizeBytes: number | null = null;
      let contentType: string | null = null;

      if (!external) {
        try {
          const sr = await safeFetch(fullUrl, {
            allowedDomain: website.domain,
            timeoutMs: 5000,
            maxBytes: 1_048_576,
          });
          scriptHash = sha256Hex(sr.body);
          sizeBytes = sr.bytesRead;
          contentType = sr.headers['content-type'] ?? null;
          postureCandidates.push(...scanTextForSignatures(website.id, fullUrl, sr.body.toString('utf8')));
        } catch (err) {
          logger.warn({ websiteId: website.id, scriptUrl: fullUrl, err: (err as Error).message }, 'First-party script fetch failed');
          scriptHash = null;
        }
      } else {
        // 4. Missing SRI check on external scripts
        if (!integrity || integrity.trim().length === 0) {
          postureCandidates.push({
            dedupKey: `sri:${website.id}:${fullUrl}`,
            findingType: 'RESOURCE_MODIFIED',
            severity: 'MEDIUM',
            confidence: 'HIGH',
            affectedUrl: fullUrl,
            title: 'External script missing SRI integrity attribute',
            description: `External script "${fullUrl}" is loaded without a Subresource Integrity (integrity="...") attribute.`,
            currentValue: 'MISSING_SRI',
          });
        }
      }

      if (isPageHttps && fullUrl.startsWith('http://')) {
        postureCandidates.push({
          dedupKey: `mixed-content:${website.id}:${fullUrl}`,
          findingType: 'HTTPS_DOWNGRADE',
          severity: 'HIGH',
          confidence: 'HIGH',
          affectedUrl: fullUrl,
          title: 'Mixed content: HTTP script on HTTPS page',
          description: `HTTPS page ${fetchRes.finalUrl} references insecure HTTP resource "${fullUrl}".`,
          currentValue: fullUrl,
        });
      }

      resources.push({
        resourceType: 'SCRIPT',
        url: fullUrl,
        isExternal: external,
        sha256Hash: scriptHash,
        contentType,
        sizeBytes,
        integrityAttr: integrity,
      });
    } else {
      const inline = $(el).html() || '';
      if (inline.trim().length > 0) {
        resources.push({
          resourceType: 'SCRIPT',
          url: `${fetchRes.finalUrl}#inline-${sha256Hex(inline).slice(0, 12)}`,
          isExternal: false,
          sha256Hash: sha256Hex(inline),
          contentType: 'application/javascript',
          sizeBytes: Buffer.byteLength(inline, 'utf8'),
          integrityAttr: integrity,
        });
      }
    }
  }

  $('link[rel="stylesheet"]')
    .toArray()
    .slice(0, 30)
    .forEach((el) => {
      const href = $(el).attr('href');
      if (!href) return;
      const fullUrl = new URL(href, fetchRes.finalUrl).toString();
      if (isPageHttps && fullUrl.startsWith('http://')) {
        postureCandidates.push({
          dedupKey: `mixed-content:${website.id}:${fullUrl}`,
          findingType: 'HTTPS_DOWNGRADE',
          severity: 'HIGH',
          confidence: 'HIGH',
          affectedUrl: fullUrl,
          title: 'Mixed content: HTTP stylesheet on HTTPS page',
          description: `HTTPS page ${fetchRes.finalUrl} references insecure HTTP stylesheet "${fullUrl}".`,
          currentValue: fullUrl,
        });
      }
      resources.push({
        resourceType: 'STYLESHEET',
        url: fullUrl,
        isExternal: isExternalUrl(fullUrl, fetchRes.finalUrl),
        sha256Hash: null,
        contentType: 'text/css',
        sizeBytes: null,
        integrityAttr: $(el).attr('integrity') ?? null,
      });
    });

  $('img[src]')
    .toArray()
    .slice(0, 30)
    .forEach((el) => {
      const src = $(el).attr('src');
      if (!src || src.startsWith('data:')) return;
      const fullUrl = new URL(src, fetchRes.finalUrl).toString();
      if (isPageHttps && fullUrl.startsWith('http://')) {
        postureCandidates.push({
          dedupKey: `mixed-content:${website.id}:${fullUrl}`,
          findingType: 'HTTPS_DOWNGRADE',
          severity: 'HIGH',
          confidence: 'HIGH',
          affectedUrl: fullUrl,
          title: 'Mixed content: HTTP image on HTTPS page',
          description: `HTTPS page ${fetchRes.finalUrl} references insecure HTTP image "${fullUrl}".`,
          currentValue: fullUrl,
        });
      }
      resources.push({
        resourceType: 'IMAGE',
        url: fullUrl,
        isExternal: isExternalUrl(fullUrl, fetchRes.finalUrl),
        sha256Hash: null,
        contentType: null,
        sizeBytes: null,
        integrityAttr: null,
      });
    });

  // 5. Enforce allowedPaths crawl policy up to maxPagesPerScan (strictly same-origin/allowedDomain)
  const crawledPaths: { path: string; url: string; statusCode: number; htmlFingerprint?: string; error?: string }[] = [];
  const maxPages = Math.min(config?.maxPagesPerScan ?? env.SCANNER_MAX_PAGES_PER_SCAN, 10);
  const entryPath = new URL(fetchRes.finalUrl).pathname;
  const baseOrigin = new URL(website.primaryUrl).origin;
  const allowedPaths = (config?.allowedPaths ?? []).filter((p) => p.trim().length > 0);
  let pagesFetched = 1; // Entry URL already fetched

  if (website.scopeApproved) {
    for (const rawPath of allowedPaths) {
      if (pagesFetched >= maxPages) break;
      let target: URL;
      try {
        target = new URL(rawPath.trim(), baseOrigin);
        if (target.protocol !== 'http:' && target.protocol !== 'https:') continue;
        assertMatchesAllowedDomain(target, website.domain);
      } catch (err) {
        logger.warn({ websiteId: website.id, path: rawPath, err: (err as Error).message }, 'Skipped disallowed allowedPath');
        continue;
      }
      if (target.pathname === entryPath && target.search === '') continue;

      pagesFetched += 1;
      try {
        const pageRes = await safeFetch(target.toString(), {
          allowedDomain: website.domain,
          timeoutMs: Math.min(config?.timeoutMs ?? env.SCANNER_HTTP_TIMEOUT_MS, 8000),
          maxRedirects: Math.min(config?.maxRedirects ?? env.SCANNER_MAX_REDIRECTS, 3),
          maxBytes: Math.min(env.SCANNER_MAX_RESPONSE_BYTES, 1_048_576),
        });
        const subHtml = pageRes.body.toString('utf8');
        crawledPaths.push({
          path: target.pathname,
          url: pageRes.finalUrl,
          statusCode: pageRes.statusCode,
          htmlFingerprint: computeHtmlFingerprint(subHtml),
        });
        postureCandidates.push(...scanTextForSignatures(website.id, pageRes.finalUrl, subHtml));
        postureCandidates.push(
          ...evaluateSetCookieHeaders(website.id, pageRes.finalUrl, pageRes.headers['set-cookie'], pageRes.finalUrl.startsWith('https://'))
        );
      } catch (err) {
        const msg = (err as Error).message;
        logger.warn({ websiteId: website.id, url: target.toString(), err: msg }, 'allowedPath crawl failed');
        crawledPaths.push({ path: target.pathname, url: target.toString(), statusCode: 0, error: msg });
      }
    }
  }

  // 6. Safe, non-destructive exposed-file checks (/.env, /.git/config) — NEVER stores raw secrets
  if (env.SCANNER_CHECK_EXPOSED_FILES && website.scopeApproved) {
    for (const probe of EXPOSED_FILE_PROBES) {
      const probeUrl = `${baseOrigin}${probe.path}`;
      try {
        const res = await safeFetch(probeUrl, {
          allowedDomain: website.domain,
          timeoutMs: 3000,
          maxRedirects: 0,
          maxBytes: 4096,
        });
        if (res.statusCode === 200 && probe.validate(res.body.toString('utf8'))) {
          postureCandidates.push({
            dedupKey: `exposed-file:${website.id}:${probe.path}`,
            findingType: 'RESOURCE_MODIFIED',
            severity: 'CRITICAL',
            confidence: 'HIGH',
            affectedUrl: probeUrl,
            title: probe.label,
            description: `Public HTTP 200 response at "${probe.path}" matched the expected configuration file signature. Contents were NOT saved. Block public access immediately and rotate any exposed credentials.`,
            currentValue: `HTTP 200 signature match (${probe.path})`,
          });
        }
      } catch (err) {
        // Non-200, redirect, or timeout is expected for properly hardened sites
        logger.debug({ websiteId: website.id, probeUrl, err: (err as Error).message }, 'Exposed file probe did not match');
      }
    }
  }

  const dnsRecords = await inspectDnsRecords(website.domain).catch((err: unknown) => {
    const msg = (err as Error).message;
    logger.warn({ websiteId: website.id, domain: website.domain, err: msg }, 'DNS inspection failed during integrity scan');
    diagnostics.push({ key: 'dns_error', error: msg });
    return null;
  });

  const tlsInfo = await inspectTlsCertificate(fetchRes.finalUrl, website.domain).catch((err: unknown) => {
    const msg = (err as Error).message;
    logger.warn({ websiteId: website.id, url: fetchRes.finalUrl, err: msg }, 'TLS inspection failed during integrity scan');
    diagnostics.push({ key: 'tls_error', error: msg });
    return null;
  });

  const isBaseline = Boolean(options.isBaseline) || !website.baselineScanId;
  const completedAt = new Date();

  const scan = await prisma.scan.create({
    data: {
      organizationId: website.organizationId,
      websiteId: website.id,
      type: 'INTEGRITY',
      status: 'COMPLETED',
      isBaseline,
      probeLocation: env.SCANNER_PROBE_REGION,
      targetUrl: website.primaryUrl,
      finalUrl: fetchRes.finalUrl,
      httpStatus: fetchRes.statusCode,
      responseTimeMs: fetchRes.responseTimeMs,
      redirectChain: fetchRes.redirectChain,
      dnsRecords: dnsRecords ? (dnsRecords as object) : undefined,
      tlsInfo: tlsInfo ? (tlsInfo as object) : undefined,
      securityHeaders,
      htmlFingerprint,
      pageTitle,
      usedPlaywright,
      errorMessage:
        diagnostics.length > 0
          ? `[WARN] ${diagnostics.map((d) => `${d.key}: ${d.error}`).join('; ').slice(0, 500)}`
          : null,
      startedAt,
      completedAt,
      durationMs: completedAt.getTime() - startedAt.getTime(),
      isDemoData: website.isDemoData,
    },
  });

  const obsRows: {
    organizationId: string;
    websiteId: string;
    scanId: string;
    url: string;
    category: string;
    key: string;
    valueJson: object;
  }[] = [];

  for (const d of diagnostics) {
    obsRows.push({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      url: website.primaryUrl,
      category: 'DIAGNOSTIC',
      key: d.key,
      valueJson: { error: d.error },
    });
  }
  for (const cp of crawledPaths) {
    obsRows.push({
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      url: cp.url,
      category: 'ALLOWED_PATH_CRAWL',
      key: cp.path,
      valueJson: cp,
    });
  }
  if (obsRows.length > 0) {
    await prisma.scanObservation.createMany({ data: obsRows });
  }

  if (resources.length > 0) {
    await prisma.resourceInventory.createMany({
      data: resources.map((r) => ({
        organizationId: website.organizationId,
        websiteId: website.id,
        scanId: scan.id,
        resourceType: r.resourceType,
        url: r.url,
        isExternal: r.isExternal,
        sha256Hash: r.sha256Hash,
        contentType: r.contentType,
        sizeBytes: r.sizeBytes,
        integrityAttr: r.integrityAttr,
      })),
    });
  }

  const evidencePayload = {
    schemaVersion: '1.1',
    scanId: scan.id,
    websiteId: website.id,
    organizationId: website.organizationId,
    domain: website.domain,
    targetUrl: website.primaryUrl,
    finalUrl: fetchRes.finalUrl,
    capturedAt: completedAt.toISOString(),
    httpStatus: fetchRes.statusCode,
    htmlFingerprint,
    securityHeaders,
    redirectChain: fetchRes.redirectChain,
    crawledPaths,
    resourceCount: resources.length,
    resources: resources.map((r) => ({
      type: r.resourceType,
      url: r.url,
      external: r.isExternal,
      sha256: r.sha256Hash,
      integrityAttr: r.integrityAttr,
    })),
    diagnostics,
    note: 'Monitoring observation for human review; not automatic proof of a cyberattack.',
  };

  const canonical = sha256CanonicalJson(evidencePayload).canonical;
  const storageKey = `${website.organizationId}/${website.id}/scans/${scan.id}.json`;
  const stored = await storageService.putObject(storageKey, Buffer.from(canonical, 'utf8'), 'application/json');

  const retentionDays = env.EVIDENCE_DEFAULT_RETENTION_DAYS;
  const evidence = await prisma.evidence.create({
    data: {
      organizationId: website.organizationId,
      clientId: website.clientId,
      websiteId: website.id,
      scanId: scan.id,
      evidenceType: 'SCAN_MANIFEST',
      title: `${isBaseline ? 'Baseline' : 'Integrity'} Scan Manifest — ${website.name}`,
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      sha256Digest: stored.sha256Digest,
      fileSizeBytes: stored.fileSizeBytes,
      mimeType: 'application/json',
      retentionDays,
      retentionUntil: new Date(Date.now() + retentionDays * 86400 * 1000),
      verificationStatus: 'PENDING_ANCHORING',
      isDemoData: website.isDemoData,
      metadata: {
        htmlFingerprint,
        resourceCount: resources.length,
        usedPlaywright,
        crawledPathCount: crawledPaths.length,
      },
    },
  });

  // Always run security posture checks (even on baseline!)
  const postureFindings = await persistPostureFindings({
    organizationId: website.organizationId,
    websiteId: website.id,
    websiteName: website.name,
    scanId: scan.id,
    evidenceId: evidence.id,
    isDemoData: website.isDemoData,
    candidates: postureCandidates,
  });

  if (isBaseline) {
    await prisma.website.update({
      where: { id: website.id },
      data: {
        baselineScanId: scan.id,
        lastCheckAt: completedAt,
        lastSuccessfulCheckAt: completedAt,
        lastResponseTimeMs: fetchRes.responseTimeMs,
        lastHttpStatus: fetchRes.statusCode,
        healthStatus: 'OPERATIONAL',
      },
    });
    return { scan, evidence, findings: postureFindings };
  }

  await prisma.website.update({
    where: { id: website.id },
    data: {
      lastCheckAt: completedAt,
      lastSuccessfulCheckAt: completedAt,
      lastResponseTimeMs: fetchRes.responseTimeMs,
      lastHttpStatus: fetchRes.statusCode,
    },
  });

  const driftFindings = await runChangeDetection(scan.id, evidence.id);
  return { scan, evidence, findings: [...driftFindings, ...postureFindings] };
}
