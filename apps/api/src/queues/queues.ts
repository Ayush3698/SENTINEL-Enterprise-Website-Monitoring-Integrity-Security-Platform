import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../db/prisma.js';
import { runAvailabilityCheck } from '../modules/monitoring/monitoring.engine.js';
import { runIntegrityScan } from '../modules/scans/scanner.engine.js';
import { runTechnicalSeoCheck } from '../modules/seo/seo.engine.js';
import { anchorEvidenceBatch } from '../modules/blockchain/blockchain.service.js';

export const QUEUE_NAMES = {
  AVAILABILITY: 'sentinel-availability',
  INTEGRITY: 'sentinel-integrity',
  SEO: 'sentinel-seo',
  EVIDENCE_ANCHOR: 'sentinel-evidence-anchor',
  REPORTS: 'sentinel-reports',
  INTEGRATIONS: 'sentinel-integrations',
} as const;

let connection: IORedis | null = null;

export function getRedisConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    connection.on('error', (err) => {
      logger.warn({ err: err.message }, 'Redis connection warning');
    });
  }
  return connection;
}

const queueCache = new Map<string, Queue>();

export function getQueue(name: string): Queue {
  let q = queueCache.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
    queueCache.set(name, q);
  }
  return q;
}

/**
 * Schedules repeatable monitoring jobs strictly for VERIFIED, scope-approved websites.
 * Uses deterministic jobIds to prevent duplicate repeatable jobs across restarts.
 */
export async function syncRecurringMonitoringJobs() {
  const verifiedWebsites = await prisma.website.findMany({
    where: {
      isDeleted: false,
      verificationStatus: 'VERIFIED',
      scopeApproved: true,
      monitoringEnabled: true,
    },
    include: { monitoringConfig: true },
  });

  const availQueue = getQueue(QUEUE_NAMES.AVAILABILITY);
  const integrityQueue = getQueue(QUEUE_NAMES.INTEGRITY);

  const activeIds = new Set(verifiedWebsites.map((s) => s.id));

  for (const site of verifiedWebsites) {
    const intervalMs = Math.max((site.monitoringConfig?.checkIntervalSec ?? 300) * 1000, 60_000);
    await availQueue.upsertJobScheduler(
      `avail-site-${site.id}`,
      { every: intervalMs },
      { name: 'availability-check', data: { websiteId: site.id, organizationId: site.organizationId } }
    );

    const integrityMs = Math.max((site.monitoringConfig?.integrityIntervalHours ?? 24) * 3600_000, 3600_000);
    await integrityQueue.upsertJobScheduler(
      `integrity-site-${site.id}`,
      { every: integrityMs },
      { name: 'integrity-scan', data: { websiteId: site.id, organizationId: site.organizationId } }
    );
  }

  // Reconcile stale schedulers for websites that were disabled, revoked, or deleted
  let removedCount = 0;
  for (const [q, prefix] of [
    [availQueue, 'avail-site-'],
    [integrityQueue, 'integrity-site-'],
  ] as const) {
    const existing = await q.getJobSchedulers();
    for (const sched of existing) {
      if (sched.key.startsWith(prefix)) {
        const siteId = sched.key.slice(prefix.length);
        if (!activeIds.has(siteId)) {
          await q.removeJobScheduler(sched.key);
          removedCount += 1;
        }
      }
    }
  }

  logger.info(
    { scheduledCount: verifiedWebsites.length, removedStaleSchedulers: removedCount },
    'Synchronized recurring monitoring schedules'
  );
}

async function trackJob(job: Job, status: string, errorMessage?: string) {
  try {
    await prisma.backgroundJob.upsert({
      where: { queueName_jobId: { queueName: job.queueName, jobId: String(job.id ?? job.name) } },
      update: {
        status,
        attempts: job.attemptsMade,
        errorMessage: errorMessage ?? null,
        completedAt: status === 'COMPLETED' || status === 'FAILED' ? new Date() : undefined,
      },
      create: {
        queueName: job.queueName,
        jobId: String(job.id ?? job.name),
        jobType: job.name,
        organizationId: (job.data?.organizationId as string | undefined) ?? null,
        websiteId: (job.data?.websiteId as string | undefined) ?? null,
        status,
        attempts: job.attemptsMade,
        payload: job.data ?? undefined,
        startedAt: new Date(),
      },
    });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Failed to persist BackgroundJob telemetry');
  }
}

export function startWorkers() {
  const conn = getRedisConnection();

  const workers = [
    new Worker(
      QUEUE_NAMES.AVAILABILITY,
      async (job) => {
        await trackJob(job, 'RUNNING');
        if (env.SCANNER_KILL_SWITCH) return { skipped: 'kill_switch' };
        const res = await runAvailabilityCheck(job.data.websiteId);
        await trackJob(job, 'COMPLETED');
        return { scanId: res.id };
      },
      { connection: conn, concurrency: env.SCANNER_CONCURRENCY }
    ),
    new Worker(
      QUEUE_NAMES.INTEGRITY,
      async (job) => {
        await trackJob(job, 'RUNNING');
        if (env.SCANNER_KILL_SWITCH) return { skipped: 'kill_switch' };
        const res = await runIntegrityScan(job.data.websiteId, { isBaseline: job.data.isBaseline });
        await trackJob(job, 'COMPLETED');
        return { scanId: res.scan.id };
      },
      { connection: conn, concurrency: Math.max(1, Math.floor(env.SCANNER_CONCURRENCY / 2)) }
    ),
    new Worker(
      QUEUE_NAMES.SEO,
      async (job) => {
        await trackJob(job, 'RUNNING');
        const res = await runTechnicalSeoCheck(job.data.websiteId);
        await trackJob(job, 'COMPLETED');
        return { snapshotId: res.id };
      },
      { connection: conn, concurrency: 2 }
    ),
    new Worker(
      QUEUE_NAMES.EVIDENCE_ANCHOR,
      async (job) => {
        await trackJob(job, 'RUNNING');
        const res = await anchorEvidenceBatch(job.data.organizationId, job.data.evidenceIds);
        await trackJob(job, 'COMPLETED');
        return { anchorId: res.anchor.id, status: res.anchor.status };
      },
      { connection: conn, concurrency: 1 }
    ),
  ];

  for (const w of workers) {
    w.on('failed', (job, err) => {
      logger.error({ queue: w.name, jobId: job?.id, err: err.message }, 'Background worker job failed');
      if (job) void trackJob(job, 'FAILED', err.message);
    });
  }

  return workers;
}
