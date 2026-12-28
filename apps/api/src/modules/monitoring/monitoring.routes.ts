import { Router } from 'express';
import { PERMISSIONS } from '@sentinel/shared';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { Errors } from '../../lib/httpError.js';
import {
  assertCanAccessOrganization,
  requireAuth,
  requirePermission,
  resolveScopedOrgFilter,
} from '../../middleware/auth.js';
import { scanTriggerRateLimiter } from '../../middleware/rateLimit.js';
import { runAvailabilityCheck } from './monitoring.engine.js';
import { runIntegrityScan } from '../scans/scanner.engine.js';
import { runTechnicalSeoCheck } from '../seo/seo.engine.js';
import { recordAuditLog } from '../../services/auditService.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(requireAuth);

// GET /api/monitoring/overview
router.get(
  '/overview',
  requirePermission(PERMISSIONS.MONITORING_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );

    const [websites, recentScans, activeMaintenance, jobs] = await Promise.all([
      prisma.website.findMany({
        where: { ...scope, isDeleted: false },
        select: {
          id: true,
          name: true,
          domain: true,
          healthStatus: true,
          verificationStatus: true,
          monitoringEnabled: true,
          scopeApproved: true,
          lastCheckAt: true,
          lastResponseTimeMs: true,
          lastHttpStatus: true,
          tlsExpiresAt: true,
          isDemoData: true,
        },
        orderBy: { name: 'asc' },
      }),
      prisma.scan.findMany({
        where: scope,
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: { website: { select: { name: true, domain: true } } },
      }),
      prisma.maintenanceWindow.findMany({
        where: { ...scope, endsAt: { gte: new Date() } },
        include: { website: { select: { name: true, domain: true } } },
        orderBy: { startsAt: 'asc' },
      }),
      req.auth!.isAgency
        ? prisma.backgroundJob.findMany({ orderBy: { createdAt: 'desc' }, take: 25 })
        : Promise.resolve([]),
    ]);

    return res.json({
      success: true,
      data: {
        probeLocation: env.SCANNER_PROBE_REGION,
        scannerKillSwitch: env.SCANNER_KILL_SWITCH,
        websites,
        recentScans,
        activeMaintenance,
        backgroundJobs: jobs,
      },
    });
  })
);

// GET /api/monitoring/scans (and /api/scans)
router.get(
  '/scans',
  requirePermission(PERMISSIONS.SCANS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;

    const scans = await prisma.scan.findMany({
      where: {
        ...scope,
        ...(websiteId ? { websiteId } : {}),
        ...(type ? { type: type as never } : {}),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        _count: { select: { resources: true, findings: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({ success: true, data: scans });
  })
);

// GET /api/monitoring/scans/:scanId
router.get(
  '/scans/:scanId',
  requirePermission(PERMISSIONS.SCANS_READ),
  asyncHandler(async (req, res) => {
    const scan = await prisma.scan.findUnique({
      where: { id: String(req.params.scanId) },
      include: {
        website: { select: { id: true, name: true, domain: true, baselineScanId: true } },
        resources: { orderBy: { resourceType: 'asc' } },
        findings: { orderBy: { severity: 'asc' } },
        evidence: true,
      },
    });
    if (!scan) throw Errors.notFound('Scan not found');
    assertCanAccessOrganization(req, scan.organizationId);
    return res.json({ success: true, data: scan });
  })
);

// POST /api/monitoring/websites/:websiteId/check-availability
router.post(
  '/websites/:websiteId/check-availability',
  requirePermission(PERMISSIONS.SCANS_TRIGGER),
  scanTriggerRateLimiter,
  asyncHandler(async (req, res) => {
    const scan = await runAvailabilityCheck(String(req.params.websiteId), { manual: true });
    await recordAuditLog({
      req,
      organizationId: scan.organizationId,
      action: 'SCAN_AVAILABILITY_TRIGGERED',
      entityType: 'Scan',
      entityId: scan.id,
      metadata: { websiteId: req.params.websiteId, status: scan.status },
    });
    return res.status(201).json({ success: true, data: scan });
  })
);

// POST /api/monitoring/websites/:websiteId/scan-integrity
router.post(
  '/websites/:websiteId/scan-integrity',
  requirePermission(PERMISSIONS.SCANS_TRIGGER),
  scanTriggerRateLimiter,
  asyncHandler(async (req, res) => {
    const isBaseline = req.body?.isBaseline === true;
    const result = await runIntegrityScan(String(req.params.websiteId), { isBaseline });
    await recordAuditLog({
      req,
      organizationId: result.scan.organizationId,
      action: isBaseline ? 'SCAN_BASELINE_CAPTURED' : 'SCAN_INTEGRITY_TRIGGERED',
      entityType: 'Scan',
      entityId: result.scan.id,
    });
    return res.status(201).json({ success: true, data: result });
  })
);

// POST /api/monitoring/websites/:websiteId/check-seo
router.post(
  '/websites/:websiteId/check-seo',
  requirePermission(PERMISSIONS.SCANS_TRIGGER),
  scanTriggerRateLimiter,
  asyncHandler(async (req, res) => {
    const snapshot = await runTechnicalSeoCheck(String(req.params.websiteId));
    await recordAuditLog({
      req,
      organizationId: snapshot.organizationId,
      action: 'SCAN_SEO_TRIGGERED',
      entityType: 'SeoCheckSnapshot',
      entityId: snapshot.id,
    });
    return res.status(201).json({ success: true, data: snapshot });
  })
);

export default router;
