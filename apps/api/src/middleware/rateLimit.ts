import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

// TODO: RE-ENABLE BEFORE PRODUCTION — TEMP_LOCAL_TESTING_MODE raises local dev rate limits only when NODE_ENV !== 'production'.
const isRelaxed = env.NODE_ENV === 'test' || (env.NODE_ENV !== 'production' && env.TEMP_LOCAL_TESTING_MODE);

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isRelaxed ? 500 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Please wait 15 minutes.' },
  },
});

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isRelaxed ? 5000 : 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'API rate limit exceeded. Please slow down.' },
  },
});

export const scanTriggerRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isRelaxed ? 500 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Scan trigger rate limit exceeded.' },
  },
});
