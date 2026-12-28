import type { Severity } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { logger } from '../config/logger.js';
import { emailService } from './emailService.js';
import { dispatchWebhook } from './webhookService.js';

export interface NotifyInput {
  organizationId: string;
  userId?: string | null;
  type: string;
  severity: Severity;
  title: string;
  message: string;
  dedupKey?: string;
  dedupWindowMinutes?: number;
  relatedEntityType?: string;
  relatedEntityId?: string;
}

function isTypeEnabledForPref(
  pref: {
    emailEnabled: boolean;
    outageAlerts: boolean;
    tlsExpiryAlerts: boolean;
    securityChangeAlerts: boolean;
    incidentAssignedAlerts: boolean;
    reportReadyAlerts: boolean;
  },
  type: string
): boolean {
  if (!pref.emailEnabled) return false;
  switch (type) {
    case 'OUTAGE_ALERT':
    case 'RECOVERY_ALERT':
      return pref.outageAlerts;
    case 'TLS_EXPIRY_ALERT':
      return pref.tlsExpiryAlerts;
    case 'SECURITY_CHANGE_ALERT':
      return pref.securityChangeAlerts;
    case 'INCIDENT_ASSIGNED':
      return pref.incidentAssignedAlerts;
    case 'REPORT_READY':
      return pref.reportReadyAlerts;
    default:
      return true;
  }
}

export async function createNotification(input: NotifyInput) {
  const windowMinutes = input.dedupWindowMinutes ?? 60;

  if (input.dedupKey) {
    const cutoff = new Date(Date.now() - windowMinutes * 60 * 1000);
    const existing = await prisma.notification.findFirst({
      where: {
        organizationId: input.organizationId,
        dedupKey: input.dedupKey,
        createdAt: { gte: cutoff },
      },
      select: { id: true },
    });
    if (existing) {
      return null;
    }
  }

  const notification = await prisma.notification.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId ?? null,
      type: input.type,
      severity: input.severity,
      title: input.title,
      message: input.message,
      dedupKey: input.dedupKey ?? null,
      relatedEntityType: input.relatedEntityType ?? null,
      relatedEntityId: input.relatedEntityId ?? null,
    },
  });

  // Email delivery (supports both targeted userId AND broadcast org/agency fan-out)
  if (emailService.isConfigured()) {
    try {
      const recipients = new Set<string>();

      if (input.userId) {
        const pref = await prisma.notificationPreference.findUnique({
          where: {
            userId_organizationId: {
              userId: input.userId,
              organizationId: input.organizationId,
            },
          },
          include: { user: { select: { email: true, isActive: true } } },
        });
        if (pref?.user.isActive && pref.user.email && isTypeEnabledForPref(pref, input.type)) {
          recipients.add(pref.user.email.trim().toLowerCase());
        }
      } else {
        // Broadcast fan-out: active opted-in members of target org + active opted-in agency staff
        const prefs = await prisma.notificationPreference.findMany({
          where: {
            emailEnabled: true,
            user: {
              isActive: true,
              memberships: {
                some: {
                  OR: [
                    { organizationId: input.organizationId },
                    { organization: { type: 'AGENCY', isActive: true } },
                  ],
                },
              },
            },
          },
          include: {
            organization: { select: { id: true, type: true } },
            user: { select: { email: true, isActive: true } },
          },
        });

        for (const pref of prefs) {
          const relevantOrg =
            pref.organizationId === input.organizationId || pref.organization.type === 'AGENCY';
          if (!relevantOrg || !pref.user.isActive || !pref.user.email) continue;
          if (!isTypeEnabledForPref(pref, input.type)) continue;
          recipients.add(pref.user.email.trim().toLowerCase());
        }
      }

      let anySent = false;
      for (const to of recipients) {
        const res = await emailService.send({
          to,
          subject: `[SENTINEL ${input.severity}] ${input.title}`,
          text: `${input.title}\n\n${input.message}\n\nThis notification is an indicator for human review, not automatic proof of a cyberattack.`,
        });
        if (res.sent) anySent = true;
      }

      if (anySent) {
        await prisma.notification.update({
          where: { id: notification.id },
          data: { emailSentAt: new Date() },
        });
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message, notificationId: notification.id }, 'Notification email fan-out error');
    }
  }

  // Signed outgoing webhook dispatch (Slack/Teams/custom HTTPS endpoints; safe no-op when unconfigured)
  await dispatchWebhook({
    event: `sentinel.${input.type.toLowerCase()}`,
    notificationId: notification.id,
    organizationId: input.organizationId,
    type: input.type,
    severity: input.severity,
    title: input.title,
    message: input.message,
    text: `[SENTINEL ${input.severity}] ${input.title} — ${input.message}`,
    relatedEntityType: input.relatedEntityType ?? null,
    relatedEntityId: input.relatedEntityId ?? null,
    timestamp: notification.createdAt.toISOString(),
  });

  return notification;
}
