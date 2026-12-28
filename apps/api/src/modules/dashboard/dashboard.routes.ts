import { Router } from 'express';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { requireAuth, resolveScopedOrgFilter } from '../../middleware/auth.js';

const router = Router();
router.use(requireAuth);

// GET /api/dashboard/overview — Strictly computed from real database records
router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );

    const now = new Date();
    const soonTls = new Date(Date.now() + 30 * 86400 * 1000);
    const fourteenDaysAgo = new Date(Date.now() - 14 * 86400 * 1000);

    const [
      websites,
      openIncidents,
      criticalAlerts,
      recentFindings,
      recentScans,
      clients,
      evidenceCount,
      anchoredCount,
    ] = await Promise.all([
      prisma.website.findMany({
        where: { ...scope, isDeleted: false },
        include: {
          client: { select: { id: true, name: true } },
          _count: {
            select: {
              findings: { where: { status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] } } },
              incidents: { where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'REOPENED'] } } },
            },
          },
        },
      }),
      prisma.incident.findMany({
        where: {
          ...scope,
          status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'REOPENED'] },
        },
        include: {
          website: { select: { id: true, name: true, domain: true } },
          assignedTo: { select: { id: true, fullName: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 15,
      }),
      prisma.finding.count({
        where: {
          ...scope,
          severity: 'CRITICAL',
          status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
        },
      }),
      prisma.finding.findMany({
        where: { ...scope, createdAt: { gte: fourteenDaysAgo } },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { website: { select: { name: true, domain: true } } },
      }),
      prisma.scan.findMany({
        where: { ...scope, createdAt: { gte: fourteenDaysAgo } },
        orderBy: { createdAt: 'asc' },
        take: 500,
        select: {
          id: true,
          type: true,
          status: true,
          responseTimeMs: true,
          createdAt: true,
          isDemoData: true,
          website: { select: { id: true, name: true, domain: true } },
        },
      }),
      prisma.client.findMany({
        where: { ...scope, isArchived: false },
        select: {
          id: true,
          name: true,
          _count: { select: { websites: { where: { isDeleted: false } } } },
        },
      }),
      prisma.evidence.count({ where: scope }),
      prisma.blockchainAnchor.count({ where: { ...scope, status: 'ANCHORED' } }),
    ]);

    const totalWebsites = websites.length;
    const verifiedWebsites = websites.filter((w) => w.verificationStatus === 'VERIFIED').length;
    const onlineWebsites = websites.filter((w) => w.healthStatus === 'OPERATIONAL').length;
    const degradedWebsites = websites.filter((w) => w.healthStatus === 'DEGRADED').length;
    const downWebsites = websites.filter((w) => w.healthStatus === 'DOWN').length;
    const maintenanceWebsites = websites.filter((w) => w.healthStatus === 'MAINTENANCE').length;
    const unknownWebsites = websites.filter((w) => w.healthStatus === 'UNKNOWN').length;
    const securityReviewWebsites = websites.filter((w) => w._count.findings > 0).length;
    const tlsExpiringSoon = websites.filter(
      (w) => w.tlsExpiresAt && w.tlsExpiresAt > now && w.tlsExpiresAt <= soonTls
    ).length;

    const latencySamples = websites
      .map((w) => w.lastResponseTimeMs)
      .filter((v): v is number => v !== null && v > 0);
    const avgResponseTimeMs =
      latencySamples.length > 0
        ? Math.round(latencySamples.reduce((a, b) => a + b, 0) / latencySamples.length)
        : 0;

    const availScans = recentScans.filter((s) => s.type === 'AVAILABILITY' && s.status !== 'SKIPPED_MAINTENANCE');
    const successfulAvail = availScans.filter((s) => s.status === 'COMPLETED').length;
    const portfolioUptimePct =
      availScans.length > 0 ? Number(((successfulAvail / availScans.length) * 100).toFixed(2)) : 0;

    // Daily time-series buckets for Recharts (strictly aggregated from Scan & Finding rows)
    const dayMap = new Map<
      string,
      { date: string; totalScans: number; okScans: number; latencySum: number; latencyCount: number; findings: number }
    >();
    for (let d = 13; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400 * 1000);
      const key = dt.toISOString().slice(0, 10);
      dayMap.set(key, { date: key, totalScans: 0, okScans: 0, latencySum: 0, latencyCount: 0, findings: 0 });
    }
    for (const s of recentScans) {
      const key = s.createdAt.toISOString().slice(0, 10);
      const bucket = dayMap.get(key);
      if (!bucket) continue;
      if (s.type === 'AVAILABILITY' && s.status !== 'SKIPPED_MAINTENANCE') {
        bucket.totalScans += 1;
        if (s.status === 'COMPLETED') bucket.okScans += 1;
      }
      if (s.responseTimeMs !== null) {
        bucket.latencySum += s.responseTimeMs;
        bucket.latencyCount += 1;
      }
    }
    for (const f of recentFindings) {
      const key = f.createdAt.toISOString().slice(0, 10);
      const bucket = dayMap.get(key);
      if (bucket) bucket.findings += 1;
    }

    const trends = Array.from(dayMap.values()).map((b) => ({
      date: b.date.slice(5),
      fullDate: b.date,
      uptimePct: b.totalScans > 0 ? Number(((b.okScans / b.totalScans) * 100).toFixed(1)) : null,
      avgLatencyMs: b.latencyCount > 0 ? Math.round(b.latencySum / b.latencyCount) : null,
      findingsCount: b.findings,
    }));

    const severityCounts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 };
    for (const f of recentFindings) {
      severityCounts[f.severity as keyof typeof severityCounts] =
        (severityCounts[f.severity as keyof typeof severityCounts] ?? 0) + 1;
    }

    const hasDemoData =
      websites.some((w) => w.isDemoData) || recentScans.some((s) => s.isDemoData);

    return res.json({
      success: true,
      data: {
        hasDemoData,
        kpis: {
          totalWebsites,
          verifiedWebsites,
          onlineWebsites,
          degradedWebsites,
          downWebsites,
          maintenanceWebsites,
          unknownWebsites,
          securityReviewWebsites,
          tlsExpiringSoon,
          openIncidents: openIncidents.length,
          criticalAlerts,
          avgResponseTimeMs,
          portfolioUptimePct,
          evidenceCount,
          anchoredBatches: anchoredCount,
        },
        healthDistribution: [
          { name: 'Operational', value: onlineWebsites, color: '#14b8a6' },
          { name: 'Degraded', value: degradedWebsites, color: '#f59e0b' },
          { name: 'Down', value: downWebsites, color: '#ef4444' },
          { name: 'Maintenance', value: maintenanceWebsites, color: '#38bdf8' },
          { name: 'Unknown', value: unknownWebsites, color: '#64748b' },
        ].filter((item) => item.value > 0),
        incidentSeverityDistribution: Object.entries(severityCounts).map(([name, value]) => ({ name, value })),
        clientDistribution: clients.map((c) => ({ name: c.name, websites: c._count.websites })),
        trends,
        criticalIncidents: openIncidents.slice(0, 6),
        attentionWebsites: websites
          .filter((w) => w.healthStatus !== 'OPERATIONAL' || w._count.findings > 0 || w.verificationStatus !== 'VERIFIED')
          .slice(0, 8),
        recentActivity: [
          ...recentFindings.slice(0, 6).map((f) => ({
            id: f.id,
            kind: 'FINDING' as const,
            severity: f.severity,
            title: f.title,
            subtitle: f.website.name,
            timestamp: f.createdAt,
          })),
          ...openIncidents.slice(0, 4).map((i) => ({
            id: i.id,
            kind: 'INCIDENT' as const,
            severity: i.severity,
            title: i.title,
            subtitle: i.website.name,
            timestamp: i.createdAt,
          })),
        ]
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, 8),
      },
    });
  })
);

export default router;
