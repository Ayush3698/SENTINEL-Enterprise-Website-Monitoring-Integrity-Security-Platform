import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { corsOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './db/prisma.js';
import { csrfProtection } from './middleware/csrf.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { AppError } from './lib/httpError.js';

import authRoutes from './modules/auth/auth.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import organizationsRoutes from './modules/organizations/organizations.routes.js';
import clientsRoutes from './modules/clients/clients.routes.js';
import websitesRoutes from './modules/websites/websites.routes.js';
import monitoringRoutes from './modules/monitoring/monitoring.routes.js';
import findingsRoutes from './modules/findings/findings.routes.js';
import incidentsRoutes from './modules/incidents/incidents.routes.js';
import evidenceRoutes from './modules/evidence/evidence.routes.js';
import blockchainRoutes from './modules/blockchain/blockchain.routes.js';
import {
  analyticsRouter,
  performanceRouter,
  searchConsoleRouter,
  seoRouter,
} from './modules/insights/insights.routes.js';
import reportsRoutes from './modules/reports/reports.routes.js';
import notificationsRoutes from './modules/notifications/notifications.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import settingsRoutes from './modules/settings/settings.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';

export function createApp() {
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || corsOrigins.includes(origin)) {
          cb(null, true);
        } else {
          cb(new AppError(403, 'CORS_DENIED', 'Origin not allowed by CORS policy'));
        }
      },
      credentials: true,
      exposedHeaders: [
        'X-Sentinel-SHA256',
        'X-Sentinel-SHA256-Recorded',
        'X-Sentinel-SHA256-Computed',
        'X-Sentinel-Integrity-Match',
      ],
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  // Health & readiness probes (public, non-sensitive)
  app.get('/api/health', async (_req, res) => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    res.status(dbOk ? 200 : 503).json({
      success: dbOk,
      data: {
        service: 'sentinel-api',
        status: dbOk ? 'ok' : 'degraded',
        database: dbOk ? 'connected' : 'unavailable',
        scannerKillSwitch: env.SCANNER_KILL_SWITCH,
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api', apiRateLimiter);
  app.use('/api', csrfProtection);

  // Domain API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/organizations', organizationsRoutes);
  app.use('/api/clients', clientsRoutes);
  app.use('/api/websites', websitesRoutes);
  app.use('/api/domains', websitesRoutes);
  app.use('/api/verification', websitesRoutes);
  app.use('/api/monitoring', monitoringRoutes);
  app.use('/api/scans', monitoringRoutes);
  app.use('/api/findings', findingsRoutes);
  app.use('/api/incidents', incidentsRoutes);
  app.use('/api/evidence', evidenceRoutes);
  app.use('/api/blockchain', blockchainRoutes);
  app.use('/api/performance', performanceRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/search-console', searchConsoleRouter);
  app.use('/api/seo', seoRouter);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/settings', settingsRoutes);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API endpoint not found' },
    });
  });

  app.use(errorHandler);
  return app;
}
