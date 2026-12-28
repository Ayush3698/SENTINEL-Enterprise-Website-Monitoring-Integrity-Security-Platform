import { Router } from 'express';
import { PERMISSIONS, updateFindingSchema } from '@sentinel/shared';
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

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission(PERMISSIONS.FINDINGS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const findings = await prisma.finding.findMany({
      where: {
        ...scope,
        ...(severity ? { severity: severity as never } : {}),
        ...(status ? { status: status as never } : {}),
        ...(websiteId ? { websiteId } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { affectedUrl: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        reviewedBy: { select: { id: true, fullName: true, email: true } },
        evidence: { select: { id: true, sha256Digest: true, verificationStatus: true } },
      },
      orderBy: [{ lastObservedAt: 'desc' }],
      take: 200,
    });
    return res.json({ success: true, data: findings });
  })
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.FINDINGS_READ),
  asyncHandler(async (req, res) => {
    const finding = await prisma.finding.findUnique({
      where: { id: String(req.params.id) },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        scan: true,
        evidence: true,
        reviewedBy: { select: { id: true, fullName: true, email: true } },
        incidents: { include: { incident: true } },
      },
    });
    if (!finding) throw Errors.notFound('Finding not found');
    assertCanAccessOrganization(req, finding.organizationId);
    return res.json({ success: true, data: finding });
  })
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.FINDINGS_REVIEW),
  validateBody(updateFindingSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.finding.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw Errors.notFound('Finding not found');
    assertCanAccessOrganization(req, existing.organizationId);

    const updated = await prisma.finding.update({
      where: { id: existing.id },
      data: {
        status: req.body.status,
        reviewNotes: req.body.reviewNotes ?? existing.reviewNotes,
        reviewedById: req.auth!.userId,
        reviewedAt: new Date(),
      },
    });

    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: 'FINDING_REVIEWED',
      entityType: 'Finding',
      entityId: updated.id,
      metadata: { fromStatus: existing.status, toStatus: updated.status },
    });

    return res.json({ success: true, data: updated });
  })
);

export default router;
