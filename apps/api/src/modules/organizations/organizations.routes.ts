import { Router } from 'express';
import { createOrganizationSchema, PERMISSIONS } from '@sentinel/shared';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const where = req.auth!.isAgency ? {} : { id: req.auth!.organizationId };
    const orgs = await prisma.organization.findMany({
      where,
      include: {
        _count: { select: { clients: true, websites: true, memberships: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return res.json({ success: true, data: orgs });
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.ORGS_MANAGE),
  validateBody(createOrganizationSchema),
  asyncHandler(async (req, res) => {
    const org = await prisma.organization.create({
      data: {
        name: req.body.name,
        slug: req.body.slug,
        type: req.body.type,
        contactEmail: req.body.contactEmail ?? null,
      },
    });
    await recordAuditLog({
      req,
      organizationId: org.id,
      action: 'ORG_CREATED',
      entityType: 'Organization',
      entityId: org.id,
      metadata: { name: org.name, type: org.type },
    });
    return res.status(201).json({ success: true, data: org });
  })
);

export default router;
