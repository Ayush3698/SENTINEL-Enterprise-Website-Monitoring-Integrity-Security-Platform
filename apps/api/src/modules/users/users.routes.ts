import { Router } from 'express';
import { inviteUserSchema, PERMISSIONS, ROLES } from '@sentinel/shared';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { randomToken, sha256Hex } from '../../lib/crypto.js';
import { Errors } from '../../lib/httpError.js';
import { requireAuth, requirePermission, resolveScopedOrgFilter } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';
import { emailService } from '../../services/emailService.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(requireAuth);

// GET /api/users
router.get(
  '/',
  requirePermission(PERMISSIONS.USERS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(req, typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined);
    const memberships = await prisma.membership.findMany({
      where: scope,
      include: {
        role: true,
        organization: { select: { id: true, name: true, slug: true, type: true } },
        client: { select: { id: true, name: true } },
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            isActive: true,
            mfaEnabled: true,
            lastLoginAt: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const data = memberships.map((m) => ({
      membershipId: m.id,
      userId: m.user.id,
      email: m.user.email,
      fullName: m.user.fullName,
      isActive: m.user.isActive,
      mfaEnabled: m.user.mfaEnabled,
      lastLoginAt: m.user.lastLoginAt,
      role: m.role.name,
      organization: m.organization,
      client: m.client,
      createdAt: m.createdAt,
    }));

    return res.json({ success: true, data });
  })
);

// POST /api/users/invite
router.post(
  '/invite',
  validateBody(inviteUserSchema),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const { email, fullName, role, organizationId, clientId } = req.body;

    // Client admins can only invite CLIENT_ADMIN or CLIENT_VIEWER inside their own org
    if (!auth.isAgency) {
      if (auth.role !== ROLES.CLIENT_ADMIN) throw Errors.forbidden();
      if (organizationId !== auth.organizationId) throw Errors.forbidden('Cannot invite users into another tenant');
      if (role === ROLES.PLATFORM_ADMIN || role === ROLES.OPERATOR) {
        throw Errors.forbidden('Client administrators cannot assign agency roles');
      }
    } else if (auth.role !== ROLES.PLATFORM_ADMIN) {
      throw Errors.forbidden('Only Platform Administrators can invite users across organizations');
    }

    // Ensure optional clientId actually belongs to the target organizationId
    if (clientId) {
      const client = await prisma.client.findUnique({ where: { id: clientId }, select: { organizationId: true } });
      if (!client || client.organizationId !== organizationId) {
        throw Errors.badRequest('Specified client does not belong to the target organization.');
      }
    }

    const rawToken = randomToken(32);
    const invite = await prisma.userInvite.create({
      data: {
        email,
        fullName,
        roleName: role,
        organizationId,
        clientId: clientId ?? null,
        tokenHash: sha256Hex(rawToken),
        invitedById: auth.userId,
        expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
      },
    });

    const inviteUrl = `${env.APP_URL}/accept-invite?token=${rawToken}`;
    await emailService.send({
      to: email,
      subject: 'You are invited to LaunchPixel SENTINEL',
      text: `Hello ${fullName},\n\nYou have been invited to join LaunchPixel SENTINEL with role ${role}.\nAccept your invitation: ${inviteUrl}\n`,
    });

    await recordAuditLog({
      req,
      organizationId,
      action: 'USER_INVITED',
      entityType: 'UserInvite',
      entityId: invite.id,
      metadata: { email, role },
    });

    return res.status(201).json({
      success: true,
      data: {
        id: invite.id,
        email: invite.email,
        fullName: invite.fullName,
        role: invite.roleName,
        expiresAt: invite.expiresAt,
        invitePreviewUrl: env.NODE_ENV !== 'production' ? inviteUrl : undefined,
      },
    });
  })
);

// PATCH /api/users/:userId/status
router.patch(
  '/:userId/status',
  requirePermission(PERMISSIONS.USERS_MANAGE_ALL),
  validateBody(z.object({ isActive: z.boolean() })),
  asyncHandler(async (req, res) => {
    const userId = String(req.params.userId);
    if (userId === req.auth!.userId && !req.body.isActive) {
      throw Errors.badRequest('You cannot deactivate your own account.');
    }
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        isActive: req.body.isActive,
        deactivatedAt: req.body.isActive ? null : new Date(),
      },
      select: { id: true, email: true, fullName: true, isActive: true, deactivatedAt: true },
    });
    if (!req.body.isActive) {
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'USER_DEACTIVATED' },
      });
    }
    await recordAuditLog({
      req,
      action: req.body.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: userId,
    });
    return res.json({ success: true, data: updated });
  })
);

// GET /api/users/roles
router.get(
  '/roles',
  requirePermission(PERMISSIONS.USERS_READ),
  asyncHandler(async (_req, res) => {
    const roles = await prisma.role.findMany({
      include: { permissions: { include: { permission: true } } },
      orderBy: { name: 'asc' },
    });
    return res.json({
      success: true,
      data: roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        permissions: r.permissions.map((p) => p.permission.key),
      })),
    });
  })
);

export default router;
