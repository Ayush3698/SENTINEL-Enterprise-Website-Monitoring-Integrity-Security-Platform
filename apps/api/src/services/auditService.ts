import type { Request } from 'express';
import { prisma } from '../db/prisma.js';
import { logger } from '../config/logger.js';

export interface AuditInput {
  req?: Request;
  organizationId?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    const req = input.req;
    await prisma.auditLog.create({
      data: {
        organizationId: input.organizationId ?? req?.auth?.organizationId ?? null,
        actorId: input.actorId ?? req?.auth?.userId ?? null,
        actorEmail: input.actorEmail ?? req?.auth?.email ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        ipAddress: req?.ip ?? req?.socket?.remoteAddress ?? null,
        userAgent: typeof req?.headers?.['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
        metadata: input.metadata ? (input.metadata as object) : undefined,
      },
    });
  } catch (err) {
    logger.error({ err, action: input.action }, 'Failed to write audit log');
  }
}
