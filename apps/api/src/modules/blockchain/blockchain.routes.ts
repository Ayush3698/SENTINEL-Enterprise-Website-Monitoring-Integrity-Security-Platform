import { Router } from 'express';
import { PERMISSIONS } from '@sentinel/shared';
import { z } from 'zod';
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
  anchorEvidenceBatch,
  getBlockchainConfigStatus,
  verifyEvidenceIntegrity,
} from './blockchain.service.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/status',
  requirePermission(PERMISSIONS.BLOCKCHAIN_READ),
  asyncHandler(async (_req, res) => {
    return res.json({ success: true, data: getBlockchainConfigStatus() });
  })
);

router.get(
  '/anchors',
  requirePermission(PERMISSIONS.BLOCKCHAIN_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const anchors = await prisma.blockchainAnchor.findMany({
      where: scope,
      include: {
        organization: { select: { id: true, name: true } },
        manifest: { select: { id: true, manifestHash: true, evidenceCount: true, batchRef: true } },
        _count: { select: { merkleProofs: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({
      success: true,
      data: anchors.map((a) => ({
        ...a,
        blockNumber: a.blockNumber ? Number(a.blockNumber) : null,
      })),
    });
  })
);

router.post(
  '/anchor',
  requirePermission(PERMISSIONS.BLOCKCHAIN_ANCHOR),
  validateBody(
    z.object({
      organizationId: z.string().uuid(),
      evidenceIds: z.array(z.string().uuid()).max(200).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const result = await anchorEvidenceBatch(req.body.organizationId, req.body.evidenceIds);
    await recordAuditLog({
      req,
      organizationId: req.body.organizationId,
      action: 'BLOCKCHAIN_BATCH_ANCHORED',
      entityType: 'BlockchainAnchor',
      entityId: result.anchor.id,
      metadata: {
        batchRef: result.anchor.batchRef,
        merkleRoot: result.anchor.merkleRoot,
        anchoredOnChain: result.anchoredOnChain,
      },
    });
    return res.status(201).json({
      success: true,
      data: {
        ...result,
        anchor: {
          ...result.anchor,
          blockNumber: result.anchor.blockNumber ? Number(result.anchor.blockNumber) : null,
        },
      },
    });
  })
);

router.get(
  '/verify/:evidenceId',
  requirePermission(PERMISSIONS.BLOCKCHAIN_READ),
  asyncHandler(async (req, res) => {
    const evidence = await prisma.evidence.findUnique({ where: { id: String(req.params.evidenceId) } });
    if (!evidence) throw Errors.notFound('Evidence not found');
    assertCanAccessOrganization(req, evidence.organizationId);

    const verification = await verifyEvidenceIntegrity(evidence.id);
    return res.json({ success: true, data: verification });
  })
);

export default router;
