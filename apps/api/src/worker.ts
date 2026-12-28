import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './db/prisma.js';
import { startWorkers, syncRecurringMonitoringJobs } from './queues/queues.js';

async function main() {
  logger.info(
    { probeRegion: env.SCANNER_PROBE_REGION, killSwitch: env.SCANNER_KILL_SWITCH },
    'Starting SENTINEL BullMQ worker & scheduler'
  );
  const workers = startWorkers();
  await syncRecurringMonitoringJobs().catch((err) => {
    logger.warn({ err: err.message }, 'Initial recurring sync failed (will retry)');
  });

  // Periodically re-sync verified websites every 5 minutes (no duplicate job IDs!)
  const syncTimer = setInterval(() => {
    syncRecurringMonitoringJobs().catch((err) => {
      logger.warn({ err: err.message }, 'Recurring monitoring sync warning');
    });
  }, 5 * 60_000);

  const shutdown = async () => {
    clearInterval(syncTimer);
    await Promise.all(workers.map((w) => w.close()));
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((err) => {
  logger.error({ err }, 'Fatal worker error');
  process.exit(1);
});
