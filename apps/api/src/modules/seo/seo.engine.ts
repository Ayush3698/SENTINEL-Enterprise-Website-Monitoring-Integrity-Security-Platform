import { loadSafeHtml } from '../../lib/safeHtml.js';
import { prisma } from '../../db/prisma.js';
import { safeFetch } from '../../lib/httpClient.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Errors } from '../../lib/httpError.js';

export async function runTechnicalSeoCheck(websiteId: string, opts: { bypassScopeForDemo?: boolean } = {}) {
  if (env.SCANNER_KILL_SWITCH) throw Errors.scannerDisabled();
  const website = await prisma.website.findFirst({ where: { id: websiteId, isDeleted: false } });
  if (!website) throw Errors.notFound('Website not found');
  if (!opts.bypassScopeForDemo && website.verificationStatus !== 'VERIFIED') {
    throw Errors.unverifiedDomain();
  }

  const base = new URL(website.primaryUrl);
  const robotsUrl = `${base.origin}/robots.txt`;
  const sitemapUrl = `${base.origin}/sitemap.xml`;
  const diagnostics: { key: string; error: string }[] = [];

  const [homeRes, robotsRes, sitemapRes] = await Promise.all([
    safeFetch(website.primaryUrl, { allowedDomain: website.domain, timeoutMs: 10000 }),
    safeFetch(robotsUrl, { allowedDomain: website.domain, timeoutMs: 6000 }).catch((err: unknown) => {
      const msg = (err as Error).message;
      logger.warn({ websiteId: website.id, url: robotsUrl, err: msg }, 'SEO robots.txt fetch failed');
      diagnostics.push({ key: 'robots_fetch_error', error: msg });
      return null;
    }),
    safeFetch(sitemapUrl, { allowedDomain: website.domain, timeoutMs: 6000 }).catch((err: unknown) => {
      const msg = (err as Error).message;
      logger.warn({ websiteId: website.id, url: sitemapUrl, err: msg }, 'SEO sitemap.xml fetch failed');
      diagnostics.push({ key: 'sitemap_fetch_error', error: msg });
      return null;
    }),
  ]);

  const $ = loadSafeHtml(homeRes.body.toString('utf8'));
  const pageTitle = $('title').text().trim() || null;
  const metaDescription = $('meta[name="description"]').attr('content')?.trim() || null;
  const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || null;
  const robotsMeta = $('meta[name="robots"]').attr('content')?.toLowerCase() || '';
  const indexable = !robotsMeta.includes('noindex');
  const httpsEnabled = homeRes.finalUrl.startsWith('https://');
  const robotsTxtOk = Boolean(robotsRes && robotsRes.statusCode >= 200 && robotsRes.statusCode < 300);
  const sitemapOk = Boolean(sitemapRes && sitemapRes.statusCode >= 200 && sitemapRes.statusCode < 300);

  // Bounded same-domain link check (up to 10 links)
  const sameOriginLinks = Array.from(
    new Set(
      $('a[href]')
        .map((_, el) => $(el).attr('href'))
        .get()
        .filter((h): h is string => Boolean(h && !h.startsWith('#') && !h.startsWith('mailto:') && !h.startsWith('tel:')))
        .map((h) => {
          try {
            return new URL(h, homeRes.finalUrl).toString();
          } catch {
            return null;
          }
        })
        .filter((u): u is string => Boolean(u && new URL(u).origin === base.origin))
    )
  ).slice(0, 10);

  const brokenLinks: { url: string; statusCode: number | string }[] = [];
  for (const link of sameOriginLinks) {
    try {
      const check = await safeFetch(link, {
        allowedDomain: website.domain,
        method: 'HEAD',
        timeoutMs: 4000,
        maxRedirects: 3,
      });
      if (check.statusCode >= 400) {
        brokenLinks.push({ url: link, statusCode: check.statusCode });
      }
    } catch (err) {
      brokenLinks.push({ url: link, statusCode: (err as Error).message });
    }
  }

  const issues: { code: string; severity: 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO'; message: string; title: string }[] = [];
  if (!httpsEnabled) {
    issues.push({ code: 'NO_HTTPS', severity: 'HIGH', title: 'SEO: Primary URL not served over HTTPS', message: 'Primary URL does not resolve over HTTPS.' });
  }
  if (!robotsTxtOk) {
    issues.push({ code: 'MISSING_ROBOTS', severity: 'MEDIUM', title: 'SEO: robots.txt unavailable', message: 'robots.txt is unavailable or returned non-2xx.' });
  }
  if (!sitemapOk) {
    issues.push({ code: 'MISSING_SITEMAP', severity: 'MEDIUM', title: 'SEO: sitemap.xml unavailable', message: 'sitemap.xml is unavailable or returned non-2xx.' });
  }
  if (!pageTitle) {
    issues.push({ code: 'MISSING_TITLE', severity: 'HIGH', title: 'SEO: Missing <title> tag', message: 'Page <title> tag is missing.' });
  }
  if (!metaDescription) {
    issues.push({ code: 'MISSING_META_DESC', severity: 'MEDIUM', title: 'SEO: Missing meta description', message: 'Meta description is missing.' });
  }
  if (!canonicalUrl) {
    issues.push({ code: 'MISSING_CANONICAL', severity: 'LOW', title: 'SEO: Missing canonical tag', message: 'Canonical link tag is missing.' });
  }
  if (!indexable) {
    issues.push({ code: 'NOINDEX_DIRECTIVE', severity: 'MEDIUM', title: 'SEO: Page marked noindex', message: 'Meta robots directive contains noindex.' });
  }
  if (brokenLinks.length > 0) {
    issues.push({
      code: 'BROKEN_LINKS',
      severity: 'MEDIUM',
      title: `SEO: ${brokenLinks.length} broken internal link(s)`,
      message: `${brokenLinks.length} broken internal link(s) detected within scan limit: ${brokenLinks.slice(0, 5).map((b) => `${b.url} (${b.statusCode})`).join(', ')}`,
    });
  }

  const redirectIssues =
    homeRes.redirectChain.length > 2
      ? [{ message: `Redirect chain has ${homeRes.redirectChain.length} hops`, chain: homeRes.redirectChain }]
      : [];

  const scan = await prisma.scan.create({
    data: {
      organizationId: website.organizationId,
      websiteId: website.id,
      type: 'SEO',
      status: 'COMPLETED',
      targetUrl: website.primaryUrl,
      finalUrl: homeRes.finalUrl,
      httpStatus: homeRes.statusCode,
      responseTimeMs: homeRes.responseTimeMs,
      redirectChain: homeRes.redirectChain,
      pageTitle,
      probeLocation: env.SCANNER_PROBE_REGION,
      errorMessage: diagnostics.length > 0
        ? `[WARN] ${diagnostics.map((d) => `${d.key}: ${d.error}`).join('; ').slice(0, 500)}`
        : null,
      completedAt: new Date(),
      isDemoData: website.isDemoData,
    },
  });

  if (diagnostics.length > 0) {
    await prisma.scanObservation.createMany({
      data: diagnostics.map((d) => ({
        organizationId: website.organizationId,
        websiteId: website.id,
        scanId: scan.id,
        url: website.primaryUrl,
        category: 'DIAGNOSTIC',
        key: d.key,
        valueJson: { error: d.error },
      })),
    });
  }

  // Persist actionable SEO issues into Finding table with dedup, and auto-resolve cleared issues!
  const activeSeoKeys = new Set<string>();
  for (const issue of issues) {
    const dedupKey = `seo:${website.id}:${issue.code}`;
    activeSeoKeys.add(dedupKey);
    const existing = await prisma.finding.findFirst({
      where: {
        websiteId: website.id,
        dedupKey,
        status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      },
    });
    if (existing) {
      await prisma.finding.update({
        where: { id: existing.id },
        data: {
          scanId: scan.id,
          severity: issue.severity,
          title: issue.title,
          description: issue.message,
          lastObservedAt: new Date(),
          occurrenceCount: { increment: 1 },
        },
      });
    } else {
      await prisma.finding.create({
        data: {
          organizationId: website.organizationId,
          websiteId: website.id,
          scanId: scan.id,
          dedupKey,
          affectedUrl: homeRes.finalUrl || website.primaryUrl,
          findingType: 'SEO_ISSUE',
          severity: issue.severity,
          confidence: 'HIGH',
          title: issue.title,
          description: issue.message,
          currentValue: issue.code,
          isDemoData: website.isDemoData,
        },
      });
    }
  }

  // Auto-resolve previously open SEO findings that are no longer observed
  const openSeoFindings = await prisma.finding.findMany({
    where: {
      websiteId: website.id,
      findingType: 'SEO_ISSUE',
      dedupKey: { startsWith: `seo:${website.id}:` },
      status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
    },
    select: { id: true, dedupKey: true },
  });
  const toResolve = openSeoFindings.filter((f) => !activeSeoKeys.has(f.dedupKey)).map((f) => f.id);
  if (toResolve.length > 0) {
    await prisma.finding.updateMany({
      where: { id: { in: toResolve } },
      data: {
        status: 'RESOLVED',
        reviewNotes: 'Auto-resolved: SEO issue no longer detected on latest crawl.',
        reviewedAt: new Date(),
        lastObservedAt: new Date(),
      },
    });
  }

  return prisma.seoCheckSnapshot.create({
    data: {
      organizationId: website.organizationId,
      websiteId: website.id,
      scanId: scan.id,
      robotsTxtOk,
      robotsTxtUrl: robotsUrl,
      sitemapOk,
      sitemapUrl,
      canonicalUrl,
      indexable,
      httpsEnabled,
      pageTitle,
      metaDescription,
      brokenLinks,
      redirectIssues,
      issues: issues.map(({ code, severity, message }) => ({ code, severity, message })),
      isDemoData: website.isDemoData,
    },
  });
}
