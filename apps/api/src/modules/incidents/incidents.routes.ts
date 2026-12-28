import { Router } from 'express';
import {
  createIncidentNoteSchema,
  createIncidentSchema,
  PERMISSIONS,
  updateIncidentSchema,
} from '@sentinel/shared';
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
import { createNotification } from '../../services/notificationService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission(PERMISSIONS.INCIDENTS_READ),
  asyncHandler(async (req, res) => {
    const scope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
    const websiteId = typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const incidents = await prisma.incident.findMany({
      where: {
        ...scope,
        ...(status ? { status: status as never } : {}),
        ...(severity ? { severity: severity as never } : {}),
        ...(websiteId ? { websiteId } : {}),
        ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
      },
      include: {
        website: { select: { id: true, name: true, domain: true } },
        assignedTo: { select: { id: true, fullName: true, email: true } },
        _count: { select: { findings: true, notes: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 150,
    });
    return res.json({ success: true, data: incidents });
  })
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.INCIDENTS_READ),
  asyncHandler(async (req, res) => {
    const incident = await prisma.incident.findUnique({
      where: { id: String(req.params.id) },
      include: {
        website: { select: { id: true, name: true, domain: true, healthStatus: true } },
        assignedTo: { select: { id: true, fullName: true, email: true } },
        createdBy: { select: { id: true, fullName: true, email: true } },
        findings: { include: { finding: true } },
        notes: {
          where: req.auth!.isAgency ? {} : { isInternal: false },
          include: { author: { select: { id: true, fullName: true, email: true } } },
          orderBy: { createdAt: 'asc' },
        },
        timeline: {
          include: { actor: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!incident) throw Errors.notFound('Incident not found');
    assertCanAccessOrganization(req, incident.organizationId);
    return res.json({ success: true, data: incident });
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.INCIDENTS_MANAGE),
  validateBody(createIncidentSchema),
  asyncHandler(async (req, res) => {
    const website = await prisma.website.findFirst({
      where: { id: req.body.websiteId, isDeleted: false },
    });
    if (!website) throw Errors.notFound('Website not found');
    assertCanAccessOrganization(req, website.organizationId);

    const incident = await prisma.incident.create({
      data: {
        organizationId: website.organizationId,
        websiteId: website.id,
        title: req.body.title,
        description: req.body.description ?? null,
        severity: req.body.severity,
        assignedToId: req.body.assignedToId ?? null,
        createdById: req.auth!.userId,
      },
    });

    if (req.body.findingIds?.length) {
      const validFindings = await prisma.finding.findMany({
        where: { id: { in: req.body.findingIds }, organizationId: website.organizationId },
        select: { id: true },
      });
      if (validFindings.length > 0) {
        await prisma.incidentFinding.createMany({
          data: validFindings.map((f) => ({
            incidentId: incident.id,
            findingId: f.id,
          })),
          skipDuplicates: true,
        });
      }
    }

    await prisma.incidentTimelineEvent.create({
      data: {
        organizationId: website.organizationId,
        incidentId: incident.id,
        actorId: req.auth!.userId,
        eventType: 'CREATED',
        summary: `Incident created by ${req.auth!.fullName} with severity ${incident.severity}.`,
      },
    });

    if (incident.assignedToId) {
      await createNotification({
        organizationId: website.organizationId,
        userId: incident.assignedToId,
        type: 'INCIDENT_ASSIGNED',
        severity: incident.severity,
        title: `Assigned Incident: ${incident.title}`,
        message: `You were assigned to investigate ${website.name}.`,
        relatedEntityType: 'INCIDENT',
        relatedEntityId: incident.id,
      });
    }

    await recordAuditLog({
      req,
      organizationId: website.organizationId,
      action: 'INCIDENT_CREATED',
      entityType: 'Incident',
      entityId: incident.id,
    });

    return res.status(201).json({ success: true, data: incident });
  })
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.INCIDENTS_MANAGE),
  validateBody(updateIncidentSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.incident.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw Errors.notFound('Incident not found');
    assertCanAccessOrganization(req, existing.organizationId);

    const now = new Date();
    const status = req.body.status;
    const updated = await prisma.incident.update({
      where: { id: existing.id },
      data: {
        ...(status ? { status } : {}),
        ...(req.body.severity ? { severity: req.body.severity } : {}),
        ...(req.body.assignedToId !== undefined ? { assignedToId: req.body.assignedToId } : {}),
        ...(req.body.title !== undefined ? { title: req.body.title } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
        ...(req.body.resolutionSummary !== undefined ? { resolutionSummary: req.body.resolutionSummary } : {}),
        ...(status === 'ACKNOWLEDGED' && !existing.acknowledgedAt ? { acknowledgedAt: now } : {}),
        ...(status === 'RESOLVED' ? { resolvedAt: now } : {}),
        ...(status === 'REOPENED' ? { reopenedAt: now, resolvedAt: null } : {}),
      },
    });

    if (status && status !== existing.status) {
      await prisma.incidentTimelineEvent.create({
        data: {
          organizationId: existing.organizationId,
          incidentId: existing.id,
          actorId: req.auth!.userId,
          eventType: `STATUS_${status}`,
          summary: `${req.auth!.fullName} changed status from ${existing.status} to ${status}.`,
        },
      });
    }
    if (req.body.assignedToId && req.body.assignedToId !== existing.assignedToId) {
      await prisma.incidentTimelineEvent.create({
        data: {
          organizationId: existing.organizationId,
          incidentId: existing.id,
          actorId: req.auth!.userId,
          eventType: 'ASSIGNED',
          summary: `Incident assigned by ${req.auth!.fullName}.`,
        },
      });
      await createNotification({
        organizationId: existing.organizationId,
        userId: req.body.assignedToId,
        type: 'INCIDENT_ASSIGNED',
        severity: updated.severity,
        title: `Incident assigned: ${updated.title}`,
        message: `Assigned by ${req.auth!.fullName}.`,
        relatedEntityType: 'INCIDENT',
        relatedEntityId: updated.id,
      });
    }

    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: 'INCIDENT_UPDATED',
      entityType: 'Incident',
      entityId: updated.id,
      metadata: { fromStatus: existing.status, toStatus: updated.status },
    });

    return res.json({ success: true, data: updated });
  })
);

router.post(
  '/:id/notes',
  requirePermission(PERMISSIONS.INCIDENTS_MANAGE),
  validateBody(createIncidentNoteSchema),
  asyncHandler(async (req, res) => {
    const incident = await prisma.incident.findUnique({ where: { id: String(req.params.id) } });
    if (!incident) throw Errors.notFound('Incident not found');
    assertCanAccessOrganization(req, incident.organizationId);

    const note = await prisma.incidentNote.create({
      data: {
        organizationId: incident.organizationId,
        incidentId: incident.id,
        authorId: req.auth!.userId,
        body: req.body.body,
        isInternal: req.body.isInternal,
      },
      include: { author: { select: { id: true, fullName: true, email: true } } },
    });

    await prisma.incidentTimelineEvent.create({
      data: {
        organizationId: incident.organizationId,
        incidentId: incident.id,
        actorId: req.auth!.userId,
        eventType: 'NOTE_ADDED',
        summary: `${req.auth!.fullName} added ${note.isInternal ? 'an internal' : 'an'} investigation note.`,
      },
    });

    return res.status(201).json({ success: true, data: note });
  })
);

export default router;
