import { Router } from 'express';
import { PERMISSIONS, hasPermission } from '@sentinel/shared';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { Errors } from '../../lib/httpError.js';
import { requireAuth } from '../../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const canAll = hasPermission(auth.role, PERMISSIONS.AUDIT_READ_ALL);
    const canTenant = hasPermission(auth.role, PERMISSIONS.AUDIT_READ_TENANT);
    if (!canAll && !canTenant) {
      throw Errors.forbidden('Insufficient permissions to inspect audit logs');
    }

    const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const where = canAll
      ? {
          ...(typeof req.query.organizationId === 'string' && req.query.organizationId
            ? { organizationId: req.query.organizationId }
            : {}),
          ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
        }
      : {
          organizationId: auth.organizationId,
          ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
        };

    const logs = await prisma.auditLog.findMany({
      where,
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return res.json({ success: true, data: logs });
  })
);

export default router;
