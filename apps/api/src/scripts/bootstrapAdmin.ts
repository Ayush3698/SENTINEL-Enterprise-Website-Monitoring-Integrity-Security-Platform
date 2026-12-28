import 'dotenv/config';
import path from 'node:path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { PERMISSIONS, ROLE_PERMISSIONS, ROLES, passwordSchema, type RoleName } from '@sentinel/shared';
import { prisma } from '../db/prisma.js';
import { hashPassword } from '../lib/crypto.js';

const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  PLATFORM_ADMIN: 'LaunchPixel Platform Administrator with full portfolio, policy, and tenant governance.',
  OPERATOR: 'LaunchPixel Operator / Analyst responsible for monitoring review, incident handling, and reporting.',
  CLIENT_ADMIN: 'Client Administrator restricted strictly to their own organization.',
  CLIENT_VIEWER: 'Read-only Client Viewer restricted to assigned tenant health, alerts, and approved reports.',
};

/**
 * Secure CLI-only first-run bootstrap for creating the initial real Agency
 * Organization and Platform Administrator account.
 *
 * Required environment variables:
 *   BOOTSTRAP_ORG_NAME        e.g. "LaunchPixel"
 *   BOOTSTRAP_ORG_SLUG        e.g. "launchpixel"
 *   BOOTSTRAP_ADMIN_NAME      e.g. "Your Full Name"
 *   BOOTSTRAP_ADMIN_EMAIL     e.g. "admin@yourdomain.com"
 *   BOOTSTRAP_ADMIN_PASSWORD  Strong password (12+ chars, upper, lower, digit, symbol)
 *
 * NEVER hardcode passwords in source control.
 */
async function main() {
  const orgName = process.env.BOOTSTRAP_ORG_NAME?.trim();
  const orgSlug = (process.env.BOOTSTRAP_ORG_SLUG || orgName?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || '').trim();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';

  if (!orgName || !orgSlug || !fullName || !email || !password) {
    console.error(
      'Missing required environment variables: BOOTSTRAP_ORG_NAME, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD'
    );
    process.exit(1);
  }

  const pwdCheck = passwordSchema.safeParse(password);
  if (!pwdCheck.success) {
    console.error('Password does not meet security policy:', pwdCheck.error.issues.map((i) => i.message).join('; '));
    process.exit(1);
  }

  // Ensure RBAC reference tables exist (safe idempotent upsert)
  const permissionMap = new Map<string, string>();
  for (const key of Object.values(PERMISSIONS)) {
    const p = await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: `Permission: ${key}` },
    });
    permissionMap.set(key, p.id);
  }
  const roleMap = new Map<RoleName, string>();
  for (const roleName of Object.values(ROLES)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: { description: ROLE_DESCRIPTIONS[roleName] },
      create: { name: roleName, description: ROLE_DESCRIPTIONS[roleName] },
    });
    roleMap.set(roleName, role.id);
    for (const permKey of ROLE_PERMISSIONS[roleName]) {
      const permId = permissionMap.get(permKey);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: {},
        create: { roleId: role.id, permissionId: permId },
      });
    }
  }

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0 && !process.argv.includes('--allow-additional')) {
    console.error('Refusing to bootstrap: users already exist in database. Pass --allow-additional only if intentional.');
    process.exit(1);
  }

  const org = await prisma.organization.upsert({
    where: { slug: orgSlug },
    update: {},
    create: {
      name: orgName,
      slug: orgSlug,
      type: 'AGENCY',
      contactEmail: email,
      isDemoData: false,
    },
  });

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      email,
      fullName,
      passwordHash,
      isActive: true,
    },
  });

  await prisma.membership.create({
    data: {
      userId: user.id,
      organizationId: org.id,
      roleId: roleMap.get(ROLES.PLATFORM_ADMIN)!,
      isPrimary: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      organizationId: org.id,
      actorId: user.id,
      actorEmail: user.email,
      action: 'SYSTEM_ADMIN_BOOTSTRAPPED',
      entityType: 'User',
      entityId: user.id,
      metadata: { orgSlug: org.slug },
    },
  });

  console.log(`[SENTINEL bootstrap] Created agency organization "${org.name}" and PLATFORM_ADMIN "${user.email}".`);
  console.log('[SENTINEL bootstrap] Next step: sign in and immediately enable TOTP MFA under Settings.');
}

main()
  .catch((err) => {
    console.error('[SENTINEL bootstrap] Failed:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
