import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { Errors } from '../../lib/httpError.js';

export function getPageSpeedStatus() {
  return {
    configured: Boolean(env.PAGESPEED_API_KEY),
    provider: 'Google PageSpeed Insights & CrUX v5',
    note: env.PAGESPEED_API_KEY
      ? 'Live PageSpeed Insights API key configured.'
      : 'PAGESPEED_API_KEY is not configured. Live synthetic/CrUX captures require a Google API key; previously recorded snapshots remain visible.',
  };
}

/**
 * Fetches PageSpeed Insights v5 (both Lighthouse LAB data and CrUX FIELD data when present).
 * Never fabricates missing metrics.
 */
export async function capturePageSpeedSnapshot(websiteId: string, strategy: 'MOBILE' | 'DESKTOP' = 'MOBILE') {
  if (!env.PAGESPEED_API_KEY) {
    throw Errors.integrationNotConfigured('PageSpeed Insights / CrUX');
  }

  const website = await prisma.website.findFirst({ where: { id: websiteId, isDeleted: false } });
  if (!website) throw Errors.notFound('Website not found');
  if (website.verificationStatus !== 'VERIFIED') throw Errors.unverifiedDomain();

  const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  endpoint.searchParams.set('url', website.primaryUrl);
  endpoint.searchParams.set('strategy', strategy.toLowerCase());
  endpoint.searchParams.set('category', 'PERFORMANCE');
  endpoint.searchParams.set('key', env.PAGESPEED_API_KEY);

  const res = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(30000) });
  if (!res.ok) {
    throw Errors.badRequest(`PageSpeed Insights API returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    lighthouseResult?: {
      categories?: { performance?: { score?: number } };
      audits?: Record<string, { numericValue?: number }>;
    };
    loadingExperience?: {
      metrics?: Record<string, { percentile?: number }>;
    };
  };

  const created = [];
  const audits = data.lighthouseResult?.audits;
  const perfScore = data.lighthouseResult?.categories?.performance?.score;
  if (audits || perfScore !== undefined) {
    created.push(
      await prisma.performanceSnapshot.create({
        data: {
          organizationId: website.organizationId,
          websiteId: website.id,
          url: website.primaryUrl,
          dataSource: 'LAB',
          strategy,
          lcpMs: audits?.['largest-contentful-paint']?.numericValue ?? null,
          inpMs: audits?.['interaction-to-next-paint']?.numericValue ?? null,
          cls: audits?.['cumulative-layout-shift']?.numericValue ?? null,
          ttfbMs: audits?.['server-response-time']?.numericValue ?? null,
          fcpMs: audits?.['first-contentful-paint']?.numericValue ?? null,
          performanceScore: perfScore !== undefined ? Math.round(perfScore * 100) : null,
          rawMetrics: { source: 'lighthouse-lab', strategy },
        },
      })
    );
  }

  const field = data.loadingExperience?.metrics;
  if (field && Object.keys(field).length > 0) {
    created.push(
      await prisma.performanceSnapshot.create({
        data: {
          organizationId: website.organizationId,
          websiteId: website.id,
          url: website.primaryUrl,
          dataSource: 'FIELD',
          strategy,
          lcpMs: field['LARGEST_CONTENTFUL_PAINT_MS']?.percentile ?? null,
          inpMs: field['INTERACTION_TO_NEXT_PAINT']?.percentile ?? null,
          cls: field['CUMULATIVE_LAYOUT_SHIFT_SCORE']?.percentile
            ? field['CUMULATIVE_LAYOUT_SHIFT_SCORE'].percentile / 100
            : null,
          ttfbMs: field['EXPERIMENTAL_TIME_TO_FIRST_BYTE']?.percentile ?? null,
          fcpMs: field['FIRST_CONTENTFUL_PAINT_MS']?.percentile ?? null,
          performanceScore: null,
          rawMetrics: { source: 'crux-field', strategy },
        },
      })
    );
  }

  return created;
}
