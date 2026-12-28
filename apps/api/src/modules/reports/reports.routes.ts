import { Router } from 'express';
import { generateReportSchema, PERMISSIONS } from '@sentinel/shared';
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
import { storageService } from '../../services/storage/storageService.js';
import { recordAuditLog } from '../../services/auditService.js';
import { generateReportArtifact } from './report.service.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission(PERMISSIONS.REPORTS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const reports = await prisma.report.findMany({
      where: {
        ...scope,
        ...(req.auth!.isAgency ? {} : { clientVisible: true }),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        client: { select: { id: true, name: true } },
        generatedBy: { select: { id: true, fullName: true } },
        _count: { select: { downloads: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({ success: true, data: reports });
  })
);

router.post(
  '/generate',
  requirePermission(PERMISSIONS.REPORTS_GENERATE),
  validateBody(generateReportSchema.extend({ organizationId: z.string().uuid().optional() })),
  asyncHandler(async (req, res) => {
    const targetOrgId = req.body.organizationId ?? req.auth!.organizationId;
    assertCanAccessOrganization(req, targetOrgId);
    if (req.body.websiteId) {
      const site = await prisma.website.findFirst({
        where: { id: req.body.websiteId, isDeleted: false },
        select: { organizationId: true },
      });
      if (!site || site.organizationId !== targetOrgId) {
        throw Errors.badRequest('Selected website does not belong to the target organization.');
      }
    }
    if (req.body.clientId) {
      const client = await prisma.client.findUnique({
        where: { id: req.body.clientId },
        select: { organizationId: true },
      });
      if (!client || client.organizationId !== targetOrgId) {
        throw Errors.badRequest('Selected client does not belong to the target organization.');
      }
    }
    const report = await generateReportArtifact({
      organizationId: targetOrgId,
      generatedById: req.auth!.userId,
      type: req.body.type,
      format: req.body.format,
      clientId: req.body.clientId ?? null,
      websiteId: req.body.websiteId ?? null,
      periodStart: new Date(req.body.periodStart),
      periodEnd: new Date(req.body.periodEnd),
      title: req.body.title,
      clientVisible: req.body.clientVisible,
    });
    await recordAuditLog({
      req,
      organizationId: targetOrgId,
      action: 'REPORT_GENERATED',
      entityType: 'Report',
      entityId: report.id,
      metadata: { type: report.type, format: report.format, clientVisible: report.clientVisible },
    });
    return res.status(201).json({ success: true, data: report });
  })
);

router.patch(
  '/:id/visibility',
  requirePermission(PERMISSIONS.REPORTS_APPROVE),
  validateBody(z.object({ clientVisible: z.boolean() })),
  asyncHandler(async (req, res) => {
    const existingReport = await prisma.report.findUnique({ where: { id: String(req.params.id) } });
    if (!existingReport) throw Errors.notFound('Report not found');
    assertCanAccessOrganization(req, existingReport.organizationId);
    const updated = await prisma.report.update({
      where: { id: existingReport.id },
      data: { clientVisible: req.body.clientVisible },
    });
    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: 'REPORT_VISIBILITY_CHANGED',
      entityType: 'Report',
      entityId: updated.id,
      metadata: { clientVisible: updated.clientVisible },
    });
    return res.json({ success: true, data: updated });
  })
);

router.get(
  '/:id/download',
  requirePermission(PERMISSIONS.REPORTS_READ),
  asyncHandler(async (req, res) => {
    const report = await prisma.report.findUnique({ where: { id: String(req.params.id) } });
    if (!report) throw Errors.notFound('Report not found');
    assertCanAccessOrganization(req, report.organizationId);
    if (!req.auth!.isAgency && !report.clientVisible) {
      throw Errors.forbidden('This report has not been approved for client access.');
    }
    if (!report.storageKey || report.status !== 'READY') {
      throw Errors.badRequest('Report artifact is not ready for download.');
    }

    const buffer = await storageService.getObject(report.storageProvider, report.storageKey);
    await prisma.reportDownload.create({
      data: {
        organizationId: report.organizationId,
        reportId: report.id,
        downloadedById: req.auth!.userId,
        ipAddress: req.ip ?? null,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
      },
    });
    await recordAuditLog({
      req,
      organizationId: report.organizationId,
      action: 'REPORT_DOWNLOADED',
      entityType: 'Report',
      entityId: report.id,
    });

    const isCsv = report.format === 'CSV';
    res.setHeader('Content-Type', isCsv ? 'text/csv; charset=utf-8' : 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sentinel-${report.type.toLowerCase()}-${report.id.slice(0, 8)}.${isCsv ? 'csv' : 'pdf'}"`
    );
    if (report.sha256Digest) res.setHeader('X-Sentinel-SHA256', report.sha256Digest);
    res.send(buffer);
  })
);

export default router;
