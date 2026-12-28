import { Router } from 'express';
import { PERMISSIONS } from '@sentinel/shared';
import { z } from 'zod';
import { prisma } from '../../db/prisma.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { sha256Hex } from '../../lib/crypto.js';
import { Errors } from '../../lib/httpError.js';
import {
  assertCanAccessOrganization,
  requireAuth,
  requirePermission,
  resolveScopedOrgFilter,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/errorHandler.js';
import { storageService } from '../../services/storage/storageService.js';
import { recordAuditLog } from '../../services/auditService.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission(PERMISSIONS.EVIDENCE_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const verificationStatus =
      typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined;

    const evidence = await prisma.evidence.findMany({
      where: {
        ...scope,
        ...(websiteId ? { websiteId } : {}),
        ...(verificationStatus ? { verificationStatus } : {}),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        client: { select: { id: true, name: true } },
        merkleProofs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            anchor: {
              select: { id: true, batchRef: true, status: true, network: true, txHash: true, anchoredAt: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    return res.json({ success: true, data: evidence });
  })
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.EVIDENCE_READ),
  asyncHandler(async (req, res) => {
    const item = await prisma.evidence.findUnique({
      where: { id: String(req.params.id) },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        client: { select: { id: true, name: true } },
        scan: true,
        merkleProofs: { include: { anchor: true, manifest: true } },
      },
    });
    if (!item) throw Errors.notFound('Evidence not found');
    assertCanAccessOrganization(req, item.organizationId);
    return res.json({ success: true, data: item });
  })
);

// POST /api/evidence (create authorized evidence record/manifest)
router.post(
  '/',
  requirePermission(PERMISSIONS.EVIDENCE_CREATE),
  validateBody(
    z.object({
      websiteId: z.string().uuid(),
      title: z.string().min(3).max(200),
      evidenceType: z.string().min(2).max(60).default('OPERATOR_CAPTURE'),
      contentText: z.string().min(1).max(200_000),
      mimeType: z.string().default('application/json'),
      retentionDays: z.number().int().min(30).max(3650).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const website = await prisma.website.findFirst({ where: { id: req.body.websiteId, isDeleted: false } });
    if (!website) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, website.organizationId);

    const buf = Buffer.from(req.body.contentText, 'utf8');
    const storageKey = `${website.organizationId}/${website.id}/manual/${Date.now()}-${sha256Hex(buf).slice(0, 12)}.dat`;
    const stored = await storageService.putObject(storageKey, buf, req.body.mimeType);
    const retentionDays = req.body.retentionDays ?? env.EVIDENCE_DEFAULT_RETENTION_DAYS;

    const evidence = await prisma.evidence.create({
      data: {
        organizationId: website.organizationId,
        clientId: website.clientId,
        websiteId: website.id,
        evidenceType: req.body.evidenceType,
        title: req.body.title,
        storageProvider: stored.storageProvider,
        storageKey: stored.storageKey,
        sha256Digest: stored.sha256Digest,
        fileSizeBytes: stored.fileSizeBytes,
        mimeType: req.body.mimeType,
        retentionDays,
        retentionUntil: new Date(Date.now() + retentionDays * 86400 * 1000),
        verificationStatus: 'PENDING_ANCHORING',
      },
    });

    await recordAuditLog({
      req,
      organizationId: website.organizationId,
      action: 'EVIDENCE_CREATED',
      entityType: 'Evidence',
      entityId: evidence.id,
      metadata: { sha256Digest: evidence.sha256Digest },
    });

    return res.status(201).json({ success: true, data: evidence });
  })
);

// GET /api/evidence/:id/download (decrypted, tenant-checked, integrity header verified)
router.get(
  '/:id/download',
  requirePermission(PERMISSIONS.EVIDENCE_READ),
  asyncHandler(async (req, res) => {
    const item = await prisma.evidence.findUnique({ where: { id: String(req.params.id) } });
    if (!item) throw Errors.notFound('Evidence not found');
    assertCanAccessOrganization(req, item.organizationId);

    const content = await storageService.getObject(item.storageProvider, item.storageKey);
    const computed = sha256Hex(content);
    const ext = item.mimeType.includes('json') ? 'json' : item.mimeType.includes('png') ? 'png' : 'txt';

    await recordAuditLog({
      req,
      organizationId: item.organizationId,
      action: 'EVIDENCE_DOWNLOADED',
      entityType: 'Evidence',
      entityId: item.id,
      metadata: { integrityMatch: computed === item.sha256Digest },
    });

    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="evidence-${item.id.slice(0, 8)}.${ext}"`);
    res.setHeader('X-Sentinel-SHA256-Recorded', item.sha256Digest);
    res.setHeader('X-Sentinel-SHA256-Computed', computed);
    res.setHeader('X-Sentinel-Integrity-Match', String(computed === item.sha256Digest));
    res.send(content);
  })
);

// PATCH /api/evidence/:id/retention
router.patch(
  '/:id/retention',
  requirePermission(PERMISSIONS.RETENTION_MANAGE),
  validateBody(
    z.object({
      retentionStatus: z.enum(['ACTIVE', 'LEGAL_HOLD', 'EXPIRING_SOON', 'ARCHIVED']),
      retentionDays: z.number().int().min(30).max(3650).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const existing = await prisma.evidence.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw Errors.notFound('Evidence not found');
    assertCanAccessOrganization(req, existing.organizationId);

    const updated = await prisma.evidence.update({
      where: { id: existing.id },
      data: {
        retentionStatus: req.body.retentionStatus,
        ...(req.body.retentionDays
          ? {
              retentionDays: req.body.retentionDays,
              retentionUntil: new Date(existing.createdAt.getTime() + req.body.retentionDays * 86400 * 1000),
            }
          : {}),
      },
    });
    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: 'EVIDENCE_RETENTION_UPDATED',
      entityType: 'Evidence',
      entityId: updated.id,
      metadata: { retentionStatus: updated.retentionStatus },
    });
    return res.json({ success: true, data: updated });
  })
);

export default router;
