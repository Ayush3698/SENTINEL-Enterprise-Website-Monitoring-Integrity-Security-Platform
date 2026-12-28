import type { Request, Response, NextFunction } from 'express';
import {
  isAgencyRole,
  hasPermission,
  ROLE_PERMISSIONS,
  type PermissionKey,
  type RoleName,
} from '@sentinel/shared';
import { prisma } from '../db/prisma.js';
import { COOKIE_NAMES, verifyAccessToken } from '../lib/jwt.js';
import { Errors } from '../lib/httpError.js';

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  organizationId: string;
  organizationType: 'AGENCY' | 'CLIENT';
  clientId: string | null;
  role: RoleName;
  permissions: readonly PermissionKey[];
  mfaEnabled: boolean;
  isAgency: boolean;
  authViaCookie: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    let token: string | undefined;
    let authViaCookie = false;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.[COOKIE_NAMES.ACCESS]) {
      token = req.cookies[COOKIE_NAMES.ACCESS];
      authViaCookie = true;
    }

    if (!token) {
      return next(Errors.unauthorized());
    }

    const payload = verifyAccessToken(token);

    // Confirm user is still active and membership still exists (revokes deactivated users immediately)
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        mfaEnabled: true,
        memberships: {
          where: { organizationId: payload.orgId },
          include: {
            role: true,
            organization: { select: { id: true, type: true, isActive: true } },
          },
          take: 1,
        },
      },
    });

    if (!user || !user.isActive) {
      return next(Errors.unauthorized('Account is inactive or no longer exists'));
    }

    const membership = user.memberships[0];
    if (!membership || !membership.organization.isActive) {
      return next(Errors.unauthorized('Organization membership is inactive'));
    }

    const role = membership.role.name as RoleName;
    req.auth = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      organizationId: membership.organizationId,
      organizationType: membership.organization.type,
      clientId: membership.clientId,
      role,
      permissions: ROLE_PERMISSIONS[role] ?? [],
      mfaEnabled: user.mfaEnabled,
      isAgency: isAgencyRole(role),
      authViaCookie,
    };

    next();
  } catch {
    next(Errors.unauthorized('Invalid or expired session'));
  }
}

export function requirePermission(...permissions: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(Errors.unauthorized());
    const allowed = permissions.every((p) => hasPermission(req.auth!.role, p));
    if (!allowed) {
      return next(Errors.forbidden(`Missing required permission: ${permissions.join(', ')}`));
    }
    next();
  };
}

export function requireRoles(...roles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(Errors.unauthorized());
    if (!roles.includes(req.auth.role)) {
      return next(Errors.forbidden('Insufficient role privileges'));
    }
    next();
  };
}

/**
 * Resolves a tenant-safe Prisma `where` scope for organizationId.
 * CRITICAL SECURITY INVARIANT:
 * - Client users can NEVER override organizationId via query/body/params.
 * - Attempting to pass a foreign organizationId as a client user yields 403 Forbidden.
 * - Agency roles (PLATFORM_ADMIN / OPERATOR) may optionally filter by a requested organizationId.
 */
export function resolveScopedOrgFilter(
  req: Request,
  requestedOrgId?: string | null
): { organizationId?: string } {
  const auth = req.auth;
  if (!auth) throw Errors.unauthorized();

  if (auth.isAgency) {
    return requestedOrgId ? { organizationId: requestedOrgId } : {};
  }

  if (requestedOrgId && requestedOrgId !== auth.organizationId) {
    throw Errors.forbidden('Cross-tenant access denied');
  }

  return { organizationId: auth.organizationId };
}

export function assertCanAccessOrganization(req: Request, targetOrganizationId: string): void {
  const auth = req.auth;
  if (!auth) throw Errors.unauthorized();
  if (auth.isAgency) return;
  if (auth.organizationId !== targetOrganizationId) {
    throw Errors.forbidden('Cross-tenant access denied');
  }
}
