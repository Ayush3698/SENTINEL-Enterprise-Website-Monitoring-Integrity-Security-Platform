import { Router } from 'express';
import { createClientSchema, PERMISSIONS, updateClientSchema } from '@sentinel/shared';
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

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission(PERMISSIONS.CLIENTS_READ),
  asyncHandler(async (req, res) => {
    const orgScope = resolveScopedOrgFilter(
      req,
      typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined
    );
    const includeArchived = req.query.includeArchived === 'true';
    const clients = await prisma.client.findMany({
      where: {
        ...orgScope,
        ...(includeArchived ? {} : { isArchived: false }),
      },
      include: {
        organization: { select: { id: true, name: true, slug: true, type: true } },
        _count: { select: { websites: { where: { isDeleted: false } }, reports: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: clients });
  })
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.CLIENTS_READ),
  asyncHandler(async (req, res) => {
    const client = await prisma.client.findUnique({
      where: { id: String(req.params.id) },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        websites: { where: { isDeleted: false }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!client) throw Errors.notFound('Client not found');
    assertCanAccessOrganization(req, client.organizationId);
    return res.json({ success: true, data: client });
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.CLIENTS_WRITE),
  validateBody(createClientSchema),
  asyncHandler(async (req, res) => {
    const body = req.body;
    // Create a dedicated isolated tenant Organization automatically if none supplied
    let organizationId = body.organizationId;
    if (organizationId) {
      assertCanAccessOrganization(req, organizationId);
      const existingClient = await prisma.client.findFirst({
        where: { organizationId, slug: body.slug },
        select: { id: true, isArchived: true },
      });
      if (existingClient) {
        throw Errors.conflict(
          existingClient.isArchived
            ? 'A client with this slug is archived. Restore it from the Clients page (show archived) instead of creating a duplicate.'
            : 'A client with this slug already exists.'
        );
      }
    } else {
      const existingOrg = await prisma.organization.findUnique({
        where: { slug: `${body.slug}-org` },
        select: { id: true },
      });
      if (existingOrg) {
        throw Errors.conflict('A client organization with this slug already exists. If archived, restore it from the Clients page.');
      }
      const org = await prisma.organization.create({
        data: {
          name: body.name,
          slug: `${body.slug}-org`,
          type: 'CLIENT',
          contactEmail: body.primaryContactEmail ?? null,
        },
      });
      organizationId = org.id;
    }

    const client = await prisma.client.create({
      data: {
        organizationId,
        name: body.name,
        slug: body.slug,
        industry: body.industry ?? null,
        primaryContactName: body.primaryContactName ?? null,
        primaryContactEmail: body.primaryContactEmail ?? null,
        notificationEmail: body.notificationEmail ?? body.primaryContactEmail ?? null,
        notes: body.notes ?? null,
      },
      include: { organization: { select: { id: true, name: true, slug: true } } },
    });

    await recordAuditLog({
      req,
      organizationId: client.organizationId,
      action: 'CLIENT_CREATED',
      entityType: 'Client',
      entityId: client.id,
      metadata: { name: client.name },
    });

    return res.status(201).json({ success: true, data: client });
  })
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.CLIENTS_WRITE),
  validateBody(updateClientSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.client.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw Errors.notFound('Client not found');
    assertCanAccessOrganization(req, existing.organizationId);

    const updated = await prisma.client.update({
      where: { id: existing.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.industry !== undefined ? { industry: req.body.industry } : {}),
        ...(req.body.primaryContactName !== undefined ? { primaryContactName: req.body.primaryContactName } : {}),
        ...(req.body.primaryContactEmail !== undefined ? { primaryContactEmail: req.body.primaryContactEmail } : {}),
        ...(req.body.notificationEmail !== undefined ? { notificationEmail: req.body.notificationEmail } : {}),
        ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        ...(req.body.isArchived !== undefined
          ? { isArchived: req.body.isArchived, archivedAt: req.body.isArchived ? new Date() : null }
          : {}),
      },
    });

    await recordAuditLog({
      req,
      organizationId: updated.organizationId,
      action: req.body.isArchived ? 'CLIENT_ARCHIVED' : 'CLIENT_UPDATED',
      entityType: 'Client',
      entityId: updated.id,
    });
    return res.json({ success: true, data: updated });
  })
);

export default router;
