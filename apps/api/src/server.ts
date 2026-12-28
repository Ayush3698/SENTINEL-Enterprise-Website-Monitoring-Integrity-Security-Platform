import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './db/prisma.js';
import { createApp } from './app.js';

const app = createApp();

const server = app.listen(env.API_PORT, '127.0.0.1', () => {
  logger.info(
    { port: env.API_PORT, env: env.NODE_ENV, scannerKillSwitch: env.SCANNER_KILL_SWITCH },
    'SENTINEL API server started'
  );
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down SENTINEL API gracefully');
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
