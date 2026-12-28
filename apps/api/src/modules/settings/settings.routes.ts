import { Router } from 'express';
import { PERMISSIONS } from '@sentinel/shared';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { requireAuth, requirePermission, resolveScopedOrgFilter } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { recordAuditLog } from '../../services/auditService.js';
import { getBlockchainConfigStatus } from '../blockchain/blockchain.service.js';
import { getPageSpeedStatus } from '../performance/performance.service.js';
import { emailService } from '../../services/emailService.js';
import { isWebhookConfigured } from '../../services/webhookService.js';

const router = Router();
router.use(requireAuth);

// GET /api/settings/integrations (agency staff only — avoids exposing runtime config to client tenants)
router.get(
  '/integrations',
  requirePermission(PERMISSIONS.CLIENTS_READ),
  asyncHandler(async (req, res) => {
    if (!req.auth!.isAgency) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Integration configuration details are restricted to LaunchPixel staff.' },
      });
    }
    return res.json({
      success: true,
      data: {
        storage: {
          provider: env.STORAGE_PROVIDER,
          bucket: env.STORAGE_PROVIDER === 's3' ? env.S3_BUCKET : 'local-encrypted-aes256gcm',
          configured: env.STORAGE_PROVIDER === 'local' || Boolean(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY),
        },
        blockchain: getBlockchainConfigStatus(),
        pagespeed: getPageSpeedStatus(),
        ga4: {
          configured: Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET),
          scopes: ['analytics.readonly'],
          redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
        },
        gsc: {
          configured: Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET),
          scopes: ['webmasters.readonly'],
          redirectUri: env.GSC_OAUTH_REDIRECT_URI,
        },
        smtp: {
          enabled: env.SMTP_ENABLED,
          configured: emailService.isConfigured(),
          from: env.SMTP_FROM,
        },
        webhook: {
          enabled: env.WEBHOOK_ENABLED,
          configured: isWebhookConfigured(),
          signingEnabled: Boolean(env.WEBHOOK_SECRET),
        },
        scanner: {
          killSwitchActive: env.SCANNER_KILL_SWITCH,
          probeRegion: env.SCANNER_PROBE_REGION,
          playwrightEnabled: env.PLAYWRIGHT_ENABLED,
          allowLocalDemoTarget: env.SCANNER_ALLOW_LOCAL_DEMO_TARGET,
          httpTimeoutMs: env.SCANNER_HTTP_TIMEOUT_MS,
          maxRedirects: env.SCANNER_MAX_REDIRECTS,
          maxPagesPerScan: env.SCANNER_MAX_PAGES_PER_SCAN,
        },
      },
    });
  })
);

// GET /api/settings/platform
router.get(
  '/platform',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  asyncHandler(async (_req, res) => {
    const settings = await prisma.platformSetting.findMany({ orderBy: { key: 'asc' } });
    return res.json({
      success: true,
      data: {
        settings,
        runtimeDefaults: {
          evidenceDefaultRetentionDays: env.EVIDENCE_DEFAULT_RETENTION_DAYS,
          scannerKillSwitch: env.SCANNER_KILL_SWITCH,
          probeRegion: env.SCANNER_PROBE_REGION,
          blockchainNetwork: env.BLOCKCHAIN_NETWORK,
          blockchainEnabled: env.BLOCKCHAIN_ENABLED,
        },
      },
    });
  })
);

// PUT /api/settings/platform/:key
router.put(
  '/platform/:key',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateBody(z.object({ value: z.any(), description: z.string().max(400).optional() })),
  asyncHandler(async (req, res) => {
    const key = String(req.params.key).replace(/[^a-zA-Z0-9._-]/g, '');
    const saved = await prisma.platformSetting.upsert({
      where: { key },
      update: { value: req.body.value, description: req.body.description, updatedById: req.auth!.userId },
      create: { key, value: req.body.value, description: req.body.description, updatedById: req.auth!.userId },
    });
    await recordAuditLog({
      req,
      action: 'PLATFORM_SETTING_UPDATED',
      entityType: 'PlatformSetting',
      entityId: saved.id,
      metadata: { key },
    });
    return res.json({ success: true, data: saved });
  })
);

// GET /api/settings/search?q=... — Tenant-scoped global search
router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      return res.json({ success: true, data: { websites: [], clients: [], incidents: [], findings: [] } });
    }
    const scope = resolveScopedOrgFilter(req);

    const [websites, clients, incidents, findings] = await Promise.all([
      prisma.website.findMany({
        where: {
          ...scope,
          isDeleted: false,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { domain: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, domain: true, healthStatus: true },
        take: 6,
      }),
      prisma.client.findMany({
        where: { ...scope, isArchived: false, name: { contains: q, mode: 'insensitive' } },
        select: { id: true, name: true, industry: true },
        take: 5,
      }),
      prisma.incident.findMany({
        where: { ...scope, title: { contains: q, mode: 'insensitive' } },
        select: { id: true, title: true, severity: true, status: true },
        take: 5,
      }),
      prisma.finding.findMany({
        where: {
          ...scope,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { affectedUrl: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, title: true, severity: true, status: true },
        take: 5,
      }),
    ]);

    return res.json({ success: true, data: { websites, clients, incidents, findings } });
  })
);

// GET /api/settings/demo-target/state — Safe helper for inspecting local demo fixture mode (agency only)
router.get(
  '/demo-target/state',
  asyncHandler(async (req, res) => {
    if (!req.auth!.isAgency || env.NODE_ENV === 'production' || !env.SCANNER_ALLOW_LOCAL_DEMO_TARGET) {
      return res.json({ success: true, data: { available: false } });
    }
    try {
      const r = await fetch(`http://${env.SCANNER_DEMO_TARGET_HOST}/__control/state`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!r.ok) return res.json({ success: true, data: { available: false } });
      const data = (await r.json()) as Record<string, unknown>;
      return res.json({ success: true, data: { available: true, ...data } });
    } catch {
      return res.json({ success: true, data: { available: false } });
    }
  })
);

router.post(
  '/demo-target/mode',
  requirePermission(PERMISSIONS.SCANS_TRIGGER),
  validateBody(
    z.object({
      mode: z.enum(['baseline', 'script-injected', 'header-removed', 'redirect-added', 'content-modified']),
    })
  ),
  asyncHandler(async (req, res) => {
    if (env.NODE_ENV === 'production' || !env.SCANNER_ALLOW_LOCAL_DEMO_TARGET) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Demo target controls disabled in production' },
      });
    }
    const r = await fetch(`http://${env.SCANNER_DEMO_TARGET_HOST}/__control/mode/${req.body.mode}`, {
      method: 'POST',
      signal: AbortSignal.timeout(2000),
    });
    const data = await r.json();
    return res.json({ success: true, data });
  })
);

export default router;
