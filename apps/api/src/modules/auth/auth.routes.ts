import { Router, type Response } from 'express';
import crypto from 'node:crypto';
import {
  acceptInviteSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from '@sentinel/shared';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  randomToken,
  sha256Hex,
  verifyPassword,
} from '../../lib/crypto.js';
import {
  COOKIE_NAMES,
  signAccessToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
} from '../../lib/jwt.js';
import {
  generateBackupCodes,
  generateTotpEnrollment,
  hashBackupCode,
  verifyTotpCode,
} from '../../lib/totp.js';
import { Errors } from '../../lib/httpError.js';
import { requireAuth } from '../../middleware/auth.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';
import { emailService } from '../../services/emailService.js';
import { z } from 'zod';

const router = Router();

const MAX_FAILED_ATTEMPTS = 6;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
  const baseCookie = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax' as const,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };

  res.cookie(COOKIE_NAMES.ACCESS, accessToken, { ...baseCookie, maxAge: 15 * 60 * 1000 });
  res.cookie(COOKIE_NAMES.REFRESH, refreshToken, {
    ...baseCookie,
    path: '/api/auth',
    maxAge: env.JWT_REFRESH_TTL_DAYS * 86400 * 1000,
  });

  // Double-submit CSRF token readable by the frontend SPA
  const csrfToken = randomToken(24);
  res.cookie(COOKIE_NAMES.CSRF, csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: env.JWT_REFRESH_TTL_DAYS * 86400 * 1000,
  });
  return csrfToken;
}

function clearSessionCookies(res: Response) {
  res.clearCookie(COOKIE_NAMES.ACCESS, { path: '/' });
  res.clearCookie(COOKIE_NAMES.REFRESH, { path: '/api/auth' });
  res.clearCookie(COOKIE_NAMES.CSRF, { path: '/' });
}

async function issueSession(userId: string, ip: string | undefined, userAgent: string | undefined, familyId?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      memberships: {
        include: { role: true, organization: true },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      },
    },
  });
  if (!user || !user.isActive) throw Errors.unauthorized('Account inactive');
  const membership = user.memberships[0];
  if (!membership || !membership.organization.isActive) {
    throw Errors.unauthorized('No active organization membership found');
  }

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    orgId: membership.organizationId,
    orgType: membership.organization.type,
    clientId: membership.clientId,
    role: membership.role.name,
    jti: crypto.randomUUID(),
  });

  const rawRefresh = randomToken(40);
  const refreshHash = sha256Hex(rawRefresh);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86400 * 1000);

  const createdRefresh = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: refreshHash,
      familyId: familyId ?? crypto.randomUUID(),
      expiresAt,
      ipAddress: ip ?? null,
      userAgent: userAgent?.slice(0, 300) ?? null,
    },
  });

  return { user, membership, accessToken, rawRefresh, refreshRecordId: createdRefresh.id };
}

function formatUserResponse(user: {
  id: string;
  email: string;
  fullName: string;
  mfaEnabled: boolean;
  lastLoginAt: Date | null;
}, membership: {
  organizationId: string;
  clientId: string | null;
  role: { name: string };
  organization: { name: string; slug: string; type: string };
}) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    mfaEnabled: user.mfaEnabled,
    lastLoginAt: user.lastLoginAt,
    role: membership.role.name,
    organizationId: membership.organizationId,
    organizationName: membership.organization.name,
    organizationSlug: membership.organization.slug,
    organizationType: membership.organization.type,
    clientId: membership.clientId,
  };
}

// POST /api/auth/login
router.post(
  '/login',
  authRateLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password, totpCode } = req.body;
    const ip = req.ip;
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          include: { role: true, organization: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!user || !user.isActive) {
      await prisma.loginHistory.create({
        data: { email, success: false, failureReason: 'INVALID_CREDENTIALS_OR_INACTIVE', ipAddress: ip, userAgent: ua?.slice(0, 300) },
      });
      throw Errors.unauthorized('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await prisma.loginHistory.create({
        data: { userId: user.id, email, success: false, failureReason: 'ACCOUNT_LOCKED', ipAddress: ip, userAgent: ua?.slice(0, 300) },
      });
      throw Errors.tooManyRequests('Account temporarily locked due to repeated failed attempts.');
    }

    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok) {
      const nextCount = user.failedLoginCount + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextCount,
          lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MS) : null,
        },
      });
      await prisma.loginHistory.create({
        data: {
          userId: user.id,
          organizationId: user.memberships[0]?.organizationId ?? null,
          email,
          success: false,
          failureReason: 'BAD_PASSWORD',
          ipAddress: ip,
          userAgent: ua?.slice(0, 300),
        },
      });
      throw Errors.unauthorized('Invalid email or password');
    }

    // MFA Challenge
    if (user.mfaEnabled && user.mfaSecretEncrypted) {
      if (!totpCode) {
        const challengeToken = signMfaChallengeToken(user.id);
        return res.json({
          success: true,
          data: { mfaRequired: true, challengeToken },
        });
      }
      const secret = decryptSecret(user.mfaSecretEncrypted);
      if (!verifyTotpCode(secret, totpCode)) {
        await prisma.loginHistory.create({
          data: {
            userId: user.id,
            organizationId: user.memberships[0]?.organizationId ?? null,
            email,
            success: false,
            failureReason: 'INVALID_TOTP',
            mfaUsed: true,
            ipAddress: ip,
            userAgent: ua?.slice(0, 300),
          },
        });
        throw Errors.unauthorized('Invalid authenticator code');
      }
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const session = await issueSession(user.id, ip, ua);
    const csrfToken = setSessionCookies(res, session.accessToken, session.rawRefresh);

    await prisma.loginHistory.create({
      data: {
        userId: user.id,
        organizationId: session.membership.organizationId,
        email,
        success: true,
        mfaUsed: user.mfaEnabled,
        ipAddress: ip,
        userAgent: ua?.slice(0, 300),
      },
    });

    await recordAuditLog({
      req,
      organizationId: session.membership.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user.id,
      metadata: { mfaUsed: user.mfaEnabled },
    });

    return res.json({
      success: true,
      data: {
        mfaRequired: false,
        user: formatUserResponse(session.user, session.membership),
        accessToken: session.accessToken,
        csrfToken,
      },
    });
  })
);

// POST /api/auth/mfa/verify (completes MFA login challenge with TOTP or single-use backup code)
router.post(
  '/mfa/verify',
  authRateLimiter,
  validateBody(
    z.object({
      challengeToken: z.string().min(10),
      code: z.string().min(6).max(16),
    })
  ),
  asyncHandler(async (req, res) => {
    const { challengeToken, code } = req.body;
    const payload = verifyMfaChallengeToken(challengeToken);
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive || !user.mfaEnabled || !user.mfaSecretEncrypted) {
      throw Errors.unauthorized('Invalid MFA challenge');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw Errors.tooManyRequests('Account temporarily locked due to repeated failed attempts.');
    }

    const secret = decryptSecret(user.mfaSecretEncrypted);
    const trimmed = code.trim();
    let verified = verifyTotpCode(secret, trimmed);
    let usedBackup = false;

    if (!verified && user.mfaBackupCodeHashes.length > 0) {
      const candidateHash = hashBackupCode(trimmed);
      if (user.mfaBackupCodeHashes.includes(candidateHash)) {
        verified = true;
        usedBackup = true;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            mfaBackupCodeHashes: user.mfaBackupCodeHashes.filter((h) => h !== candidateHash),
          },
        });
      }
    }

    if (!verified) {
      const nextCount = user.failedLoginCount + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextCount,
          lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MS) : null,
        },
      });
      await prisma.loginHistory.create({
        data: {
          userId: user.id,
          email: user.email,
          success: false,
          failureReason: 'INVALID_TOTP_CHALLENGE',
          mfaUsed: true,
          ipAddress: req.ip,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : undefined,
        },
      });
      throw Errors.unauthorized('Invalid authenticator or backup code');
    }

    const ip = req.ip;
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });

    const session = await issueSession(user.id, ip, ua);
    const csrfToken = setSessionCookies(res, session.accessToken, session.rawRefresh);

    await prisma.loginHistory.create({
      data: {
        userId: user.id,
        organizationId: session.membership.organizationId,
        email: user.email,
        success: true,
        mfaUsed: true,
        ipAddress: ip,
        userAgent: ua?.slice(0, 300),
      },
    });

    await recordAuditLog({
      req,
      organizationId: session.membership.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      action: 'AUTH_MFA_LOGIN',
      entityType: 'User',
      entityId: user.id,
      metadata: { usedBackupCode: usedBackup },
    });

    return res.json({
      success: true,
      data: {
        user: formatUserResponse(session.user, session.membership),
        accessToken: session.accessToken,
        csrfToken,
      },
    });
  })
);

// POST /api/auth/refresh (with token rotation and reuse detection!)
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[COOKIE_NAMES.REFRESH] || req.body?.refreshToken;
    if (typeof rawToken !== 'string' || rawToken.length < 20) {
      clearSessionCookies(res);
      throw Errors.unauthorized('Refresh token missing');
    }

    const tokenHash = sha256Hex(rawToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!existing) {
      clearSessionCookies(res);
      throw Errors.unauthorized('Invalid refresh token');
    }

    // Reuse detection: revoked token presented again -> revoke entire family!
    if (existing.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'TOKEN_REUSE_DETECTED' },
      });
      clearSessionCookies(res);
      throw Errors.unauthorized('Session invalidated due to refresh token reuse.');
    }

    if (existing.expiresAt.getTime() < Date.now()) {
      clearSessionCookies(res);
      throw Errors.unauthorized('Refresh token expired');
    }

    const session = await issueSession(
      existing.userId,
      req.ip,
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      existing.familyId
    );

    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        revocationReason: 'ROTATED',
        replacedByTokenId: session.refreshRecordId,
      },
    });

    const csrfToken = setSessionCookies(res, session.accessToken, session.rawRefresh);
    return res.json({
      success: true,
      data: {
        user: formatUserResponse(session.user, session.membership),
        accessToken: session.accessToken,
        csrfToken,
      },
    });
  })
);

// POST /api/auth/logout
router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawRefresh = req.cookies?.[COOKIE_NAMES.REFRESH];
    if (typeof rawRefresh === 'string') {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256Hex(rawRefresh), revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'LOGOUT' },
      });
    }
    clearSessionCookies(res);
    return res.json({ success: true, data: { loggedOut: true } });
  })
);

// GET /api/auth/me
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const org = await prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { name: true, slug: true, type: true },
    });
    return res.json({
      success: true,
      data: {
        id: auth.userId,
        email: auth.email,
        fullName: auth.fullName,
        role: auth.role,
        permissions: auth.permissions,
        organizationId: auth.organizationId,
        organizationName: org?.name ?? '',
        organizationSlug: org?.slug ?? '',
        organizationType: auth.organizationType,
        clientId: auth.clientId,
        mfaEnabled: auth.mfaEnabled,
        isAgency: auth.isAgency,
      },
    });
  })
);

// POST /api/auth/mfa/enroll
router.post(
  '/mfa/enroll',
  requireAuth,
  asyncHandler(async (req, res) => {
    const enrollment = await generateTotpEnrollment(req.auth!.email);
    await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { mfaPendingEncrypted: encryptSecret(enrollment.secretBase32) },
    });
    return res.json({
      success: true,
      data: {
        qrCodeDataUrl: enrollment.qrCodeDataUrl,
        manualEntryKey: enrollment.secretBase32,
        otpauthUrl: enrollment.otpauthUrl,
      },
    });
  })
);

// POST /api/auth/mfa/enable
router.post(
  '/mfa/enable',
  requireAuth,
  validateBody(z.object({ code: z.string().regex(/^\d{6}$/) })),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user?.mfaPendingEncrypted) {
      throw Errors.badRequest('No pending MFA enrollment. Start enrollment first.');
    }
    const secret = decryptSecret(user.mfaPendingEncrypted);
    if (!verifyTotpCode(secret, req.body.code)) {
      throw Errors.badRequest('Invalid verification code. Please check your authenticator app.');
    }
    const backups = generateBackupCodes(8);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: true,
        mfaSecretEncrypted: user.mfaPendingEncrypted,
        mfaPendingEncrypted: null,
        mfaBackupCodeHashes: backups.hashes,
      },
    });
    await recordAuditLog({ req, action: 'MFA_ENABLED', entityType: 'User', entityId: user.id });
    return res.json({ success: true, data: { enabled: true, backupCodes: backups.plain } });
  })
);

// POST /api/auth/mfa/disable
router.post(
  '/mfa/disable',
  requireAuth,
  validateBody(z.object({ password: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user || !(await verifyPassword(user.passwordHash, req.body.password))) {
      throw Errors.unauthorized('Password confirmation failed');
    }
    await prisma.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaPendingEncrypted: null,
        mfaBackupCodeHashes: [],
      },
    });
    await recordAuditLog({ req, action: 'MFA_DISABLED', entityType: 'User', entityId: user.id });
    return res.json({ success: true, data: { enabled: false } });
  })
);

// POST /api/auth/forgot-password
router.post(
  '/forgot-password',
  authRateLimiter,
  validateBody(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    const { email } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    // Always return identical generic message to prevent email enumeration
    if (user && user.isActive) {
      const rawToken = randomToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const resetLink = `${env.APP_URL}/reset-password?token=${rawToken}`;
      await emailService.send({
        to: user.email,
        subject: 'SENTINEL Password Reset Request',
        text: `Use the link below to reset your password (expires in 1 hour):\n${resetLink}`,
      });
      await recordAuditLog({
        req,
        actorId: user.id,
        actorEmail: user.email,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.id,
      });
    }
    return res.json({
      success: true,
      data: {
        message: 'If an active account matches that email, password reset instructions have been issued.',
      },
    });
  })
);

// POST /api/auth/reset-password
router.post(
  '/reset-password',
  authRateLimiter,
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const tokenHash = sha256Hex(req.body.token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw Errors.badRequest('Invalid or expired password reset token.');
    }
    const passwordHash = await hashPassword(req.body.password);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
      }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'PASSWORD_RESET' },
      }),
    ]);
    return res.json({ success: true, data: { reset: true } });
  })
);

// POST /api/auth/accept-invite
router.post(
  '/accept-invite',
  authRateLimiter,
  validateBody(acceptInviteSchema),
  asyncHandler(async (req, res) => {
    const invite = await prisma.userInvite.findUnique({
      where: { tokenHash: sha256Hex(req.body.token) },
    });
    if (!invite || invite.acceptedAt || invite.expiresAt.getTime() < Date.now()) {
      throw Errors.badRequest('Invalid or expired invitation token.');
    }
    const role = await prisma.role.findUnique({ where: { name: invite.roleName } });
    if (!role) throw Errors.badRequest('Assigned role not found');

    const existingUser = await prisma.user.findUnique({ where: { email: invite.email } });
    if (existingUser && !existingUser.isActive) {
      throw Errors.forbidden('This account has been deactivated. Contact an administrator.');
    }
    const passwordHash = await hashPassword(req.body.password);
    const user =
      existingUser ??
      (await prisma.user.create({
        data: {
          email: invite.email,
          fullName: req.body.fullName || invite.fullName,
          passwordHash,
          isActive: true,
        },
      }));

    await prisma.membership.upsert({
      where: { userId_organizationId: { userId: user.id, organizationId: invite.organizationId } },
      update: { roleId: role.id, clientId: invite.clientId },
      create: {
        userId: user.id,
        organizationId: invite.organizationId,
        clientId: invite.clientId,
        roleId: role.id,
        isPrimary: true,
      },
    });
    await prisma.userInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
    await recordAuditLog({
      req,
      organizationId: invite.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      action: 'USER_INVITE_ACCEPTED',
      entityType: 'UserInvite',
      entityId: invite.id,
      metadata: { role: invite.roleName, existingAccount: Boolean(existingUser) },
    });

    return res.json({ success: true, data: { email: user.email, accepted: true } });
  })
);

// GET /api/auth/login-history
router.get(
  '/login-history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const where = req.auth!.isAgency
      ? {}
      : { organizationId: req.auth!.organizationId, userId: req.auth!.userId };
    const records = await prisma.loginHistory.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return res.json({ success: true, data: records });
  })
);

export default router;
