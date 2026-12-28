import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { RoleName } from '@sentinel/shared';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  orgId: string;
  orgType: 'AGENCY' | 'CLIENT';
  clientId: string | null;
  role: RoleName;
  jti: string;
  typ: 'access';
}

export interface MfaChallengePayload {
  sub: string;
  typ: 'mfa_challenge';
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'typ'>): string {
  return jwt.sign({ ...payload, typ: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
  if (decoded.typ !== 'access' || !decoded.sub || !decoded.orgId || !decoded.role) {
    throw new Error('Invalid access token claims');
  }
  return decoded;
}

export function signMfaChallengeToken(userId: string): string {
  return jwt.sign({ sub: userId, typ: 'mfa_challenge' }, env.JWT_ACCESS_SECRET, {
    expiresIn: '5m',
    algorithm: 'HS256',
  });
}

export function verifyMfaChallengeToken(token: string): MfaChallengePayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as MfaChallengePayload;
  if (decoded.typ !== 'mfa_challenge' || !decoded.sub) {
    throw new Error('Invalid MFA challenge token');
  }
  return decoded;
}

export const COOKIE_NAMES = {
  ACCESS: 'sentinel_access',
  REFRESH: 'sentinel_refresh',
  CSRF: 'sentinel_csrf',
} as const;
