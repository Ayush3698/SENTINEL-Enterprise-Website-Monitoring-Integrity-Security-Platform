import { Router } from 'express';
import {
  createMaintenanceWindowSchema,
  createWebsiteSchema,
  PERMISSIONS,
  updateWebsiteSchema,
} from '@sentinel/shared';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { Errors } from '../../lib/httpError.js';
import {
  assertCanAccessOrganization,
  requireAuth,
  requirePermission,
  resolveScopedOrgFilter,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';
import {
  approveMonitoringScope,
  checkDomainVerification,
  initiateDomainVerification,
  revokeDomainVerification,
} from '../verification/verification.service.js';
import { env } from '../../config/env.js';
import { assertMatchesAllowedDomain } from '../../lib/ssrfGuard.js';
import { syncRecurringMonitoringJobs } from '../../queues/queues.js';

const router = Router();
router.use(requireAuth);

// GET /api/websites
router.get(
  '/',
  requirePermission(PERMISSIONS.WEBSITES_READ),
  asyncHandler(async (req, res) => {
    const orgScope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const healthStatus = typeof req.query.healthStatus === 'string' ? req.query.healthStatus : undefined;
    const verificationStatus =
      typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined;
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : undefined;

    const websites = await prisma.website.findMany({
      where: {
        ...orgScope,
        isDeleted: false,
        ...(healthStatus ? { healthStatus: healthStatus as never } : {}),
        ...(verificationStatus ? { verificationStatus: verificationStatus as never } : {}),
        ...(clientId ? { clientId } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { domain: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        client: { select: { id: true, name: true, slug: true } },
        organization: { select: { id: true, name: true } },
        monitoringConfig: true,
        _count: {
          select: {
            findings: { where: { status: { in: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] } } },
            incidents: { where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'REOPENED'] } } },
          },
        },
      },
      orderBy: [{ criticality: 'asc' }, { createdAt: 'desc' }],
    });

    return res.json({ success: true, data: websites });
  })
);

// GET /api/websites/:id
router.get(
  '/:id',
  requirePermission(PERMISSIONS.WEBSITES_READ),
  asyncHandler(async (req, res) => {
    const website = await prisma.website.findFirst({
      where: { id: String(req.params.id), isDeleted: false },
      include: {
        client: true,
        organization: { select: { id: true, name: true, slug: true } },
        monitoringConfig: true,
        verifications: { orderBy: { createdAt: 'desc' }, take: 5 },
        maintenanceWindows: { orderBy: { startsAt: 'desc' }, take: 10 },
        scans: { orderBy: { createdAt: 'desc' }, take: 25 },
        findings: { orderBy: { createdAt: 'desc' }, take: 25 },
        incidents: { orderBy: { createdAt: 'desc' }, take: 15 },
        evidence: { orderBy: { createdAt: 'desc' }, take: 15 },
        seoCheckSnapshots: { orderBy: { capturedAt: 'desc' }, take: 3 },
        performanceSnapshots: { orderBy: { capturedAt: 'desc' }, take: 10 },
      },
    });
    if (!website) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, website.organizationId);
    return res.json({ success: true, data: website });
  })
);

// POST /api/websites
router.post(
  '/',
  requirePermission(PERMISSIONS.WEBSITES_WRITE),
  validateBody(createWebsiteSchema),
  asyncHandler(async (req, res) => {
    const body = req.body;
    const client = await prisma.client.findUnique({ where: { id: body.clientId } });
    if (!client) throw Errors.notFound('Client not found');
    assertCanAccessOrganization(req, client.organizationId);

    // Enforce safe primary URL scheme and ensure primaryUrl hostname matches registered domain
    const parsedUrl = new URL(body.primaryUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw Errors.badRequest('Primary URL must use http:// or https://');
    }
    assertMatchesAllowedDomain(parsedUrl, body.domain);

    const existingActive = await prisma.website.findFirst({
      where: {
        organizationId: client.organizationId,
        domain: body.domain,
        isDeleted: false,
      },
      select: { id: true },
    });
    if (existingActive) {
      throw Errors.conflict('This domain is already registered.');
    }

    let website;
    try {
      website = await prisma.website.create({
        data: {
          organizationId: client.organizationId,
          clientId: client.id,
          name: body.name,
          domain: body.domain,
          primaryUrl: body.primaryUrl,
          hostingProvider: body.hostingProvider ?? null,
          cmsPlatform: body.cmsPlatform ?? null,
          environment: body.environment,
          criticality: body.criticality,
          tags: body.tags,
          verificationStatus: 'PENDING',
          monitoringEnabled: false, // NEVER enable recurring monitoring before DNS verification
          scopeApproved: false,
          monitoringConfig: {
            create: {
              organizationId: client.organizationId,
              checkIntervalSec: body.checkIntervalSec,
              integrityIntervalHours: body.integrityIntervalHours,
              allowedPaths: body.allowedPaths,
              criticalEndpoints: body.criticalEndpoints,
              maxPagesPerScan: body.maxPagesPerScan,
            },
          },
        },
        include: { monitoringConfig: true, client: { select: { id: true, name: true } } },
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw Errors.conflict('This domain is already registered.');
      }
      throw err;
    }

    // Automatically generate initial DNS TXT challenge
    const verification = await initiateDomainVerification(website.id);

    await recordAuditLog({
      req,
      organizationId: website.organizationId,
      action: 'WEBSITE_REGISTERED',
      entityType: 'Website',
      entityId: website.id,
      metadata: { domain: website.domain, verificationId: verification.id },
    });

    return res.status(201).json({ success: true, data: { website, verification } });
  })
);

// PATCH /api/websites/:id
router.patch(
  '/:id',
  requirePermission(PERMISSIONS.WEBSITES_WRITE),
  validateBody(updateWebsiteSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.website.findFirst({ where: { id: String(req.params.id), isDeleted: false } });
    if (!existing) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, existing.organizationId);

    if (req.body.monitoringEnabled === true) {
      if (existing.verificationStatus !== 'VERIFIED' || (!existing.scopeApproved && !req.body.scopeApproved)) {
        throw Errors.unverifiedDomain(
          'Recurring monitoring cannot be enabled until domain ownership is verified and scope is approved.'
        );
      }
    }

    const updated = await prisma.website.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.hostingProvider !== undefined ? { hostingProvider: req.body.hostingProvider } : {}),
        ...(req.body.cmsPlatform !== undefined ? { cmsPlatform: req.body.cmsPlatform } : {}),
        ...(req.body.environment !== undefined ? { environment: req.body.environment } : {}),
        ...(req.body.criticality !== undefined ? { criticality: req.body.criticality } : {}),
        ...(req.body.tags !== undefined ? { tags: req.body.tags } : {}),
        ...(req.body.monitoringEnabled !== undefined ? { monitoringEnabled: req.body.monitoringEnabled } : {}),
        ...(req.body.scopeApproved === true && existing.verificationStatus === 'VERIFIED'
          ? { scopeApproved: true, scopeApprovedAt: new Date(), scopeApprovedById: req.auth!.userId }
          : req.body.scopeApproved === false
          ? { scopeApproved: false, monitoringEnabled: false }
          : {}),
      },
      include: { monitoringConfig: true },
    });

    if (
      req.body.checkIntervalSec !== undefined ||
      req.body.integrityIntervalHours !== undefined ||
      req.body.allowedPaths !== undefined ||
      req.body.maxPagesPerScan !== undefined
    ) {
      await prisma.monitoringConfiguration.upsert({
        where: { websiteId: existing.id },
        update: {
          ...(req.body.checkIntervalSec !== undefined ? { checkIntervalSec: req.body.checkIntervalSec } : {}),
          ...(req.body.integrityIntervalHours !== undefined ? { integrityIntervalHours: req.body.integrityIntervalHours } : {}),
          ...(req.body.allowedPaths !== undefined ? { allowedPaths: req.body.allowedPaths } : {}),
          ...(req.body.maxPagesPerScan !== undefined ? { maxPagesPerScan: req.body.maxPagesPerScan } : {}),
        },
        create: {
          organizationId: existing.organizationId,
          websiteId: existing.id,
          checkIntervalSec: req.body.checkIntervalSec ?? 300,
          integrityIntervalHours: req.body.integrityIntervalHours ?? 24,
        },
      });
    }

    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: 'WEBSITE_UPDATED',
      entityType: 'Website',
      entityId: updated.id,
    });
    if (env.NODE_ENV !== 'test') {
      void syncRecurringMonitoringJobs().catch(() => {});
    }
    return res.json({ success: true, data: updated });
  })
);

// DELETE /api/websites/:id (soft delete honoring retention)
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.WEBSITES_DELETE),
  asyncHandler(async (req, res) => {
    const existing = await prisma.website.findFirst({ where: { id: String(req.params.id), isDeleted: false } });
    if (!existing) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, existing.organizationId);

    const heldEvidence = await prisma.evidence.count({
      where: { websiteId: existing.id, retentionStatus: 'LEGAL_HOLD' },
    });
    if (heldEvidence > 0) {
      throw Errors.conflict('Website has evidence records under LEGAL_HOLD and cannot be deleted.');
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.domainVerification.updateMany({
        where: { websiteId: existing.id, status: { in: ['PENDING', 'VERIFIED', 'FAILED'] } },
        data: { status: 'REVOKED', revokedAt: now },
      }),
      prisma.website.update({
        where: { id: existing.id },
        data: {
          isDeleted: true,
          deletedAt: now,
          monitoringEnabled: false,
          scopeApproved: false,
        },
      }),
    ]);

    await recordAuditLog({
      req,
      organizationId: existing.organizationId,
      action: 'WEBSITE_DELETED',
      entityType: 'Website',
      entityId: existing.id,
      metadata: { domain: existing.domain },
    });
    if (env.NODE_ENV !== 'test') {
      void syncRecurringMonitoringJobs().catch(() => {});
    }
    return res.json({ success: true, data: { deleted: true } });
  })
);

// Domain Verification endpoints
router.post(
  '/:id/verification/initiate',
  requirePermission(PERMISSIONS.VERIFICATION_MANAGE),
  asyncHandler(async (req, res) => {
    const verification = await initiateDomainVerification(String(req.params.id));
    await recordAuditLog({
      req,
      organizationId: verification.organizationId,
      action: 'DOMAIN_VERIFICATION_INITIATED',
      entityType: 'Website',
      entityId: verification.websiteId,
    });
    return res.json({ success: true, data: verification });
  })
);

router.post(
  '/:id/verification/check',
  requirePermission(PERMISSIONS.VERIFICATION_MANAGE),
  asyncHandler(async (req, res) => {
    const verification = await checkDomainVerification(String(req.params.id));
    await recordAuditLog({
      req,
      organizationId: verification.organizationId,
      action: 'DOMAIN_VERIFICATION_CHECKED',
      entityType: 'Website',
      entityId: verification.websiteId,
      metadata: { status: verification.status },
    });
    return res.json({ success: true, data: verification });
  })
);

router.post(
  '/:id/verification/revoke',
  requirePermission(PERMISSIONS.VERIFICATION_MANAGE),
  asyncHandler(async (req, res) => {
    const website = await revokeDomainVerification(String(req.params.id));
    await recordAuditLog({
      req,
      organizationId: website.organizationId,
      action: 'DOMAIN_VERIFICATION_REVOKED',
      entityType: 'Website',
      entityId: website.id,
    });
    if (env.NODE_ENV !== 'test') {
      void syncRecurringMonitoringJobs().catch(() => {});
    }
    return res.json({ success: true, data: website });
  })
);

router.post(
  '/:id/scope/approve',
  requirePermission(PERMISSIONS.SCOPE_APPROVE),
  asyncHandler(async (req, res) => {
    const website = await approveMonitoringScope(String(req.params.id), req.auth!.userId);
    await recordAuditLog({
      req,
      organizationId: website.organizationId,
      action: 'MONITORING_SCOPE_APPROVED',
      entityType: 'Website',
      entityId: website.id,
    });
    if (env.NODE_ENV !== 'test') {
      void syncRecurringMonitoringJobs().catch(() => {});
    }
    return res.json({ success: true, data: website });
  })
);

// Development-only endpoint strictly limited to the local demo target fixture
router.post(
  '/:id/verification/approve-demo-fixture',
  requirePermission(PERMISSIONS.SCOPE_APPROVE),
  asyncHandler(async (req, res) => {
    if (env.NODE_ENV === 'production' || !env.SCANNER_ALLOW_LOCAL_DEMO_TARGET) {
      throw Errors.forbidden('Demo fixture approval is strictly disabled outside development mode.');
    }
    const website = await prisma.website.findFirst({ where: { id: String(req.params.id), isDeleted: false } });
    if (!website) throw Errors.notFound('Website not found');
    if (
      !website.isDemoData ||
      website.domain.toLowerCase() !== env.SCANNER_DEMO_TARGET_HOST.toLowerCase()
    ) {
      throw Errors.forbidden('Only the designated local demo target fixture may use this helper.');
    }
    await prisma.domainVerification.updateMany({
      where: { websiteId: website.id, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'VERIFIED', verifiedAt: new Date(), lastError: null, method: 'DEMO_FIXTURE_LOCAL' },
    });
    const updated = await prisma.website.update({
      where: { id: website.id },
      data: {
        verificationStatus: 'VERIFIED',
        scopeApproved: true,
        scopeApprovedAt: new Date(),
        scopeApprovedById: req.auth!.userId,
        monitoringEnabled: true,
      },
    });
    return res.json({ success: true, data: updated });
  })
);

// Maintenance Windows
router.post(
  '/:id/maintenance',
  requirePermission(PERMISSIONS.MONITORING_CONFIGURE),
  validateBody(createMaintenanceWindowSchema.omit({ websiteId: true })),
  asyncHandler(async (req, res) => {
    const website = await prisma.website.findFirst({ where: { id: String(req.params.id), isDeleted: false } });
    if (!website) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, website.organizationId);
    const startsAt = new Date(req.body.startsAt);
    const endsAt = new Date(req.body.endsAt);
    if (endsAt <= startsAt) throw Errors.badRequest('Maintenance end time must be after start time');

    const win = await prisma.maintenanceWindow.create({
      data: {
        organizationId: website.organizationId,
        websiteId: website.id,
        title: req.body.title,
        reason: req.body.reason ?? null,
        startsAt,
        endsAt,
        createdById: req.auth!.userId,
      },
    });
    return res.status(201).json({ success: true, data: win });
  })
);

export default router;
