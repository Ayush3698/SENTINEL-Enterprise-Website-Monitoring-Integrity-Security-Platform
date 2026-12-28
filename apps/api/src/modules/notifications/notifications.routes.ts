import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { requireAuth, assertCanAccessOrganization } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { Errors } from '../../lib/httpError.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const where = auth.isAgency
      ? { OR: [{ userId: auth.userId }, { userId: null }] }
      : {
          organizationId: auth.organizationId,
          OR: [{ userId: auth.userId }, { userId: null }],
        };
    const items = await prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    const unreadCount = items.filter((n) => !n.isRead).length;
    return res.json({ success: true, data: { items, unreadCount } });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const existing = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw Errors.notFound('Notification not found');
    assertCanAccessOrganization(req, existing.organizationId);
    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
    return res.json({ success: true, data: updated });
  })
);

router.post(
  '/mark-all-read',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    await prisma.notification.updateMany({
      where: auth.isAgency
        ? { isRead: false, OR: [{ userId: auth.userId }, { userId: null }] }
        : { organizationId: auth.organizationId, isRead: false, OR: [{ userId: auth.userId }, { userId: null }] },
      data: { isRead: true, readAt: new Date() },
    });
    return res.json({ success: true, data: { marked: true } });
  })
);

router.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const pref = await prisma.notificationPreference.findUnique({
      where: {
        userId_organizationId: {
          userId: req.auth!.userId,
          organizationId: req.auth!.organizationId,
        },
      },
    });
    return res.json({
      success: true,
      data: pref ?? {
        inAppEnabled: true,
        emailEnabled: false,
        outageAlerts: true,
        tlsExpiryAlerts: true,
        securityChangeAlerts: true,
        incidentAssignedAlerts: true,
        reportReadyAlerts: true,
        tlsExpiryDaysThreshold: 30,
      },
    });
  })
);

router.put(
  '/preferences',
  validateBody(
    z.object({
      inAppEnabled: z.boolean(),
      emailEnabled: z.boolean(),
      outageAlerts: z.boolean(),
      tlsExpiryAlerts: z.boolean(),
      securityChangeAlerts: z.boolean(),
      incidentAssignedAlerts: z.boolean(),
      reportReadyAlerts: z.boolean(),
      tlsExpiryDaysThreshold: z.number().int().min(7).max(90),
    })
  ),
  asyncHandler(async (req, res) => {
    const saved = await prisma.notificationPreference.upsert({
      where: {
        userId_organizationId: {
          userId: req.auth!.userId,
          organizationId: req.auth!.organizationId,
        },
      },
      update: req.body,
      create: {
        userId: req.auth!.userId,
        organizationId: req.auth!.organizationId,
        ...req.body,
      },
    });
    return res.json({ success: true, data: saved });
  })
);

export default router;
