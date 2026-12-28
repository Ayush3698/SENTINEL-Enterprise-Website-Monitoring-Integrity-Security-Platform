import type { Request, Response, NextFunction } from 'express';
import { COOKIE_NAMES } from '../lib/jwt.js';
import { timingSafeEqualStr } from '../lib/crypto.js';
import { Errors } from '../lib/httpError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/mfa/verify',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/accept-invite',
]);

/**
 * Double-submit cookie CSRF protection.
 * Applies to all state-changing requests authenticated via cookies.
 * Requests using explicit Bearer Authorization headers are inherently exempt from CSRF.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();
  if (EXEMPT_PATHS.has(req.path) || EXEMPT_PATHS.has(req.originalUrl.split('?')[0] ?? '')) return next();

  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  const hasAuthCookie = Boolean(req.cookies?.[COOKIE_NAMES.ACCESS] || req.cookies?.[COOKIE_NAMES.REFRESH]);
  if (hasBearer && !hasAuthCookie) return next();
  if (!hasAuthCookie) return next();

  const cookieToken = req.cookies?.[COOKIE_NAMES.CSRF];
  const headerToken = req.headers['x-csrf-token'];

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 16 ||
    !timingSafeEqualStr(cookieToken, headerToken)
  ) {
    return next(Errors.forbidden('Invalid or missing CSRF token'));
  }

  next();
}
