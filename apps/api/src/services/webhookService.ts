import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../db/prisma.js';
import { validateOutboundUrl } from '../lib/ssrfGuard.js';

export interface WebhookPayload {
  event: string;
  notificationId: string;
  organizationId: string;
  type: string;
  severity: string;
  title: string;
  message: string;
  text: string; // Slack/Teams compatible fallback summary
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  timestamp: string;
}

interface ResolvedWebhookConfig {
  enabled: boolean;
  url: string;
  secret: string;
}

export async function resolveWebhookConfig(organizationId: string): Promise<ResolvedWebhookConfig> {
  // Per-org PlatformSetting override: key = "webhook:<organizationId>"
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: `webhook:${organizationId}` },
    });
    if (setting?.value && typeof setting.value === 'object') {
      const val = setting.value as { enabled?: boolean; url?: string; secret?: string };
      if (val.url) {
        return {
          enabled: val.enabled !== false,
          url: val.url.trim(),
          secret: typeof val.secret === 'string' ? val.secret : '',
        };
      }
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, organizationId }, 'Failed to read org webhook setting');
  }

  return {
    enabled: env.WEBHOOK_ENABLED && Boolean(env.WEBHOOK_URL),
    url: env.WEBHOOK_URL.trim(),
    secret: env.WEBHOOK_SECRET,
  };
}

export function isWebhookConfigured(): boolean {
  return env.WEBHOOK_ENABLED && Boolean(env.WEBHOOK_URL);
}

export function signWebhookBody(rawBody: string, secret: string, timestamp: string): string {
  return `sha256=${crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex')}`;
}

export async function dispatchWebhook(
  payload: WebhookPayload
): Promise<{ sent: boolean; statusCode?: number; reason?: string }> {
  const cfg = await resolveWebhookConfig(payload.organizationId);
  if (!cfg.enabled || !cfg.url) {
    return { sent: false, reason: 'WEBHOOK_NOT_CONFIGURED' };
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(cfg.url);
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return { sent: false, reason: 'INVALID_WEBHOOK_SCHEME' };
    }
    const isLocalLoopback =
      targetUrl.hostname === '127.0.0.1' || targetUrl.hostname === 'localhost';
    const allowLocalDevWebhook =
      env.NODE_ENV !== 'production' && env.TEMP_LOCAL_TESTING_MODE && isLocalLoopback;

    if (!allowLocalDevWebhook) {
      await validateOutboundUrl(cfg.url, { allowDemoTarget: false });
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, organizationId: payload.organizationId }, 'Webhook URL blocked by safety policy');
    return { sent: false, reason: (err as Error).message };
  }

  const rawBody = JSON.stringify(payload);
  const timestamp = payload.timestamp;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': env.SCANNER_USER_AGENT,
    'X-Sentinel-Event': payload.type,
    'X-Sentinel-Timestamp': timestamp,
  };
  if (cfg.secret) {
    headers['X-Sentinel-Signature'] = signWebhookBody(rawBody, cfg.secret, timestamp);
  }

  try {
    const res = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers,
      body: rawBody,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      logger.warn({ statusCode: res.status, organizationId: payload.organizationId }, 'Webhook endpoint returned non-2xx');
      return { sent: false, statusCode: res.status, reason: `HTTP_${res.status}` };
    }
    return { sent: true, statusCode: res.status };
  } catch (err) {
    logger.warn({ err: (err as Error).message, organizationId: payload.organizationId }, 'Webhook delivery failed');
    return { sent: false, reason: (err as Error).message };
  }
}
