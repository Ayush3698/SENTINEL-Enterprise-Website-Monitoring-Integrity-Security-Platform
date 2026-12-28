import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { PERMISSIONS } from '@sentinel/shared';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { encryptSecret, timingSafeEqualStr } from '../../lib/crypto.js';
import { Errors } from '../../lib/httpError.js';
import {
  assertCanAccessOrganization,
  requireAuth,
  requirePermission,
  resolveScopedOrgFilter,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';
import { capturePageSpeedSnapshot, getPageSpeedStatus } from '../performance/performance.service.js';

const OAUTH_STATE_COOKIE = 'sentinel_oauth_state';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

interface OAuthStatePayload {
  provider: 'GA4' | 'GSC';
  websiteId: string;
  organizationId: string;
  userId: string;
  nonce: string;
  exp: number;
}

function signOAuthState(payload: OAuthStatePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOAuthState(token: string, expectedProvider: 'GA4' | 'GSC'): OAuthStatePayload {
  const parts = token.split('.');
  if (parts.length !== 2) throw Errors.badRequest('Invalid OAuth state format.');
  const [encoded, sig] = parts as [string, string];
  const expectedSig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(encoded).digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) {
    throw Errors.forbidden('OAuth state signature verification failed.');
  }
  let payload: OAuthStatePayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
  } catch {
    throw Errors.badRequest('Malformed OAuth state payload.');
  }
  if (!payload || payload.provider !== expectedProvider || !payload.websiteId || !payload.organizationId) {
    throw Errors.badRequest('OAuth state does not match integration provider.');
  }
  if (typeof payload.exp !== 'number' || payload.exp < Date.now()) {
    throw Errors.badRequest('OAuth state has expired. Please restart authorization.');
  }
  return payload;
}

async function handleOAuthStart(
  req: Request,
  res: Response,
  provider: 'GA4' | 'GSC',
  scope: string,
  redirectUri: string,
  label: string
) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    throw Errors.integrationNotConfigured(label);
  }
  const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId.trim() : '';
  if (!websiteId) {
    throw Errors.badRequest('websiteId query parameter is required to initiate OAuth.');
  }
  const website = await prisma.website.findFirst({ where: { id: websiteId, isDeleted: false } });
  if (!website) throw Errors.notFound('Website not found');
  assertCanAccessOrganization(req, website.organizationId);

  const statePayload: OAuthStatePayload = {
    provider,
    websiteId: website.id,
    organizationId: website.organizationId,
    userId: req.auth!.userId,
    nonce: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + OAUTH_STATE_TTL_MS,
  };
  const state = signOAuthState(statePayload);

  res.cookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    maxAge: OAUTH_STATE_TTL_MS,
    path: '/api',
  });

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', env.GOOGLE_OAUTH_CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('scope', scope);
  url.searchParams.set('state', state);

  return res.json({ success: true, data: { authorizationUrl: url.toString(), state } });
}

async function handleOAuthCallback(
  req: Request,
  res: Response,
  provider: 'GA4' | 'GSC',
  scope: string,
  redirectUri: string,
  label: string
) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    throw Errors.integrationNotConfigured(label);
  }
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
  const cookieState = typeof req.cookies?.[OAUTH_STATE_COOKIE] === 'string' ? req.cookies[OAUTH_STATE_COOKIE] : '';

  if (!state) {
    throw Errors.badRequest('Missing OAuth state parameter.');
  }
  if (!cookieState || !timingSafeEqualStr(state, cookieState)) {
    throw Errors.forbidden('OAuth CSRF state mismatch.');
  }
  const payload = verifyOAuthState(state, provider);
  res.clearCookie(OAUTH_STATE_COOKIE, { path: '/api' });

  if (!code) {
    throw Errors.badRequest('Missing OAuth authorization code.');
  }

  assertCanAccessOrganization(req, payload.organizationId);
  if (req.auth!.userId !== payload.userId) {
    throw Errors.forbidden('OAuth state user mismatch.');
  }

  // Exchange authorization code for OAuth tokens
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!tokenRes.ok) {
    throw Errors.badRequest(`Google token exchange failed with HTTP ${tokenRes.status}`);
  }

  const tokens = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokens.access_token) {
    throw Errors.badRequest('OAuth token response missing access_token.');
  }

  const connection = await prisma.analyticsConnection.upsert({
    where: { websiteId_provider: { websiteId: payload.websiteId, provider } },
    update: {
      encryptedAccessToken: encryptSecret(tokens.access_token),
      ...(tokens.refresh_token ? { encryptedRefreshToken: encryptSecret(tokens.refresh_token) } : {}),
      tokenExpiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
      scopes: tokens.scope ? tokens.scope.split(/\s+/) : [scope],
      status: 'CONNECTED',
      lastSyncError: null,
      connectedById: req.auth!.userId,
    },
    create: {
      organizationId: payload.organizationId,
      websiteId: payload.websiteId,
      provider,
      encryptedAccessToken: encryptSecret(tokens.access_token),
      encryptedRefreshToken: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      tokenExpiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
      scopes: tokens.scope ? tokens.scope.split(/\s+/) : [scope],
      status: 'CONNECTED',
      connectedById: req.auth!.userId,
    },
    select: {
      id: true,
      websiteId: true,
      provider: true,
      status: true,
      scopes: true,
      tokenExpiresAt: true,
    },
  });

  await recordAuditLog({
    req,
    organizationId: payload.organizationId,
    action: `${provider}_OAUTH_CONNECTED`,
    entityType: 'AnalyticsConnection',
    entityId: connection.id,
    metadata: { websiteId: payload.websiteId },
  });

  return res.json({ success: true, data: connection });
}

export const performanceRouter = Router();
performanceRouter.use(requireAuth);

performanceRouter.get(
  '/status',
  requirePermission(PERMISSIONS.PERFORMANCE_READ),
  asyncHandler(async (_req, res) => res.json({ success: true, data: getPageSpeedStatus() }))
);

performanceRouter.get(
  '/',
  requirePermission(PERMISSIONS.PERFORMANCE_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const dataSource =
      req.query.dataSource === 'LAB' || req.query.dataSource === 'FIELD' ? req.query.dataSource : undefined;

    const snapshots = await prisma.performanceSnapshot.findMany({
      where: {
        ...scope,
        ...(websiteId ? { websiteId } : {}),
        ...(dataSource ? { dataSource } : {}),
      },
      include: { website: { select: { id: true, name: true, domain: true } } },
      orderBy: { capturedAt: 'desc' },
      take: 100,
    });
    return res.json({ success: true, data: { status: getPageSpeedStatus(), snapshots } });
  })
);

performanceRouter.post(
  '/capture/:websiteId',
  requirePermission(PERMISSIONS.SCANS_TRIGGER),
  validateBody(z.object({ strategy: z.enum(['MOBILE', 'DESKTOP']).default('MOBILE') }).optional()),
  asyncHandler(async (req, res) => {
    const snaps = await capturePageSpeedSnapshot(String(req.params.websiteId), req.body?.strategy ?? 'MOBILE');
    return res.status(201).json({ success: true, data: snaps });
  })
);

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

function getGa4ConfigStatus() {
  const configured = Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
  return {
    provider: 'Google Analytics 4 (GA4)',
    configured,
    oauthRedirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
    scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
    note: configured
      ? 'Google OAuth credentials configured. Authorize individual client properties via read-only OAuth.'
      : 'GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET not configured. Connect Google OAuth to import live GA4 telemetry.',
  };
}

analyticsRouter.get(
  '/',
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;

    const [connections, snapshots] = await Promise.all([
      prisma.analyticsConnection.findMany({
        where: { ...scope, provider: 'GA4', ...(websiteId ? { websiteId } : {}) },
        select: {
          id: true,
          websiteId: true,
          propertyId: true,
          status: true,
          scopes: true,
          lastSyncAt: true,
          lastSyncError: true,
          website: { select: { name: true, domain: true } },
        },
      }),
      prisma.analyticsSnapshot.findMany({
        where: { ...scope, ...(websiteId ? { websiteId } : {}) },
        include: { website: { select: { id: true, name: true, domain: true } } },
        orderBy: { periodEnd: 'desc' },
        take: 60,
      }),
    ]);

    return res.json({ success: true, data: { config: getGa4ConfigStatus(), connections, snapshots } });
  })
);

analyticsRouter.get(
  '/oauth/start',
  requirePermission(PERMISSIONS.INTEGRATIONS_MANAGE),
  asyncHandler((req, res) =>
    handleOAuthStart(
      req,
      res,
      'GA4',
      'https://www.googleapis.com/auth/analytics.readonly',
      env.GOOGLE_OAUTH_REDIRECT_URI || '',
      'Google Analytics 4 OAuth'
    )
  )
);

analyticsRouter.get(
  '/oauth/callback',
  requirePermission(PERMISSIONS.INTEGRATIONS_MANAGE),
  asyncHandler((req, res) =>
    handleOAuthCallback(
      req,
      res,
      'GA4',
      'https://www.googleapis.com/auth/analytics.readonly',
      env.GOOGLE_OAUTH_REDIRECT_URI || '',
      'Google Analytics 4 OAuth'
    )
  )
);

export const searchConsoleRouter = Router();
searchConsoleRouter.use(requireAuth);

function getGscConfigStatus() {
  const configured = Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
  return {
    provider: 'Google Search Console (GSC)',
    configured,
    oauthRedirectUri: env.GSC_OAUTH_REDIRECT_URI,
    scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
    note: configured
      ? 'Google OAuth credentials configured. Authorize Search Console sites via read-only OAuth.'
      : 'GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET not configured. Connect Google OAuth to import live search query telemetry.',
  };
}

searchConsoleRouter.get(
  '/',
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;

    const [connections, snapshots] = await Promise.all([
      prisma.analyticsConnection.findMany({
        where: { ...scope, provider: 'GSC', ...(websiteId ? { websiteId } : {}) },
        select: {
          id: true,
          websiteId: true,
          siteUrl: true,
          status: true,
          scopes: true,
          lastSyncAt: true,
          lastSyncError: true,
          website: { select: { name: true, domain: true } },
        },
      }),
      prisma.searchConsoleSnapshot.findMany({
        where: { ...scope, ...(websiteId ? { websiteId } : {}) },
        include: { website: { select: { id: true, name: true, domain: true } } },
        orderBy: { periodEnd: 'desc' },
        take: 60,
      }),
    ]);

    return res.json({ success: true, data: { config: getGscConfigStatus(), connections, snapshots } });
  })
);

searchConsoleRouter.get(
  '/oauth/start',
  requirePermission(PERMISSIONS.INTEGRATIONS_MANAGE),
  asyncHandler((req, res) =>
    handleOAuthStart(
      req,
      res,
      'GSC',
      'https://www.googleapis.com/auth/webmasters.readonly',
      env.GSC_OAUTH_REDIRECT_URI || '',
      'Google Search Console OAuth'
    )
  )
);

searchConsoleRouter.get(
  '/oauth/callback',
  requirePermission(PERMISSIONS.INTEGRATIONS_MANAGE),
  asyncHandler((req, res) =>
    handleOAuthCallback(
      req,
      res,
      'GSC',
      'https://www.googleapis.com/auth/webmasters.readonly',
      env.GSC_OAUTH_REDIRECT_URI || '',
      'Google Search Console OAuth'
    )
  )
);

export const seoRouter = Router();
seoRouter.use(requireAuth);

seoRouter.get(
  '/',
  requirePermission(PERMISSIONS.MONITORING_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const snapshots = await prisma.seoCheckSnapshot.findMany({
      where: { ...scope, ...(websiteId ? { websiteId } : {}) },
      include: { website: { select: { id: true, name: true, domain: true } } },
      orderBy: { capturedAt: 'desc' },
      take: 60,
    });
    return res.json({ success: true, data: snapshots });
  })
);
