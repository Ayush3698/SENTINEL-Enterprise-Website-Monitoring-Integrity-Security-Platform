import { PrismaClient, Prisma } from '@prisma/client';
import { env } from '../config/env.js';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Executes a callback within a PostgreSQL transaction scoped with Row-Level Security
 * session variables (`sentinel.current_org_id` and `sentinel.bypass_rls`).
 *
 * This provides database-level defence in depth alongside backend RBAC & tenant guards.
 */
export async function withTenantContext<T>(
  opts: { organizationId: string | null; bypassRls?: boolean },
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (!env.ENABLE_RLS_CONTEXT) {
    return prisma.$transaction(fn);
  }
  return prisma.$transaction(async (tx) => {
    const orgId = opts.organizationId ?? '';
    const bypass = opts.bypassRls ? 'true' : 'false';
    await tx.$executeRaw`SELECT set_config('sentinel.current_org_id', ${orgId}, true), set_config('sentinel.bypass_rls', ${bypass}, true)`;
    return fn(tx);
  });
}
