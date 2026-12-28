import 'dotenv/config';
import path from 'node:path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import readline from 'node:readline';
import { passwordSchema } from '@sentinel/shared';
import { prisma } from '../db/prisma.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function readHiddenLine(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive TTY required when UPDATE_ADMIN_PASSWORD is not provided.'));
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const origWrite = process.stdout.write.bind(process.stdout);
    let muted = false;

    process.stdout.write(promptText);
    muted = true;
    process.stdout.write = ((
      chunk: string | Uint8Array,
      encoding?: BufferEncoding | ((err?: Error | null) => void),
      cb?: (err?: Error | null) => void
    ) => {
      if (muted) {
        if (typeof encoding === 'function') {
          encoding(null);
          return true;
        }
        if (cb) cb(null);
        return true;
      }
      if (typeof encoding === 'function') {
        return origWrite(chunk, encoding);
      }
      return origWrite(chunk, encoding, cb);
    }) as typeof process.stdout.write;

    rl.question('', (answer) => {
      muted = false;
      process.stdout.write = origWrite;
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });

    rl.on('SIGINT', () => {
      muted = false;
      process.stdout.write = origWrite;
      process.stdout.write('\n');
      rl.close();
      reject(new Error('Cancelled by user.'));
    });
  });
}

async function main() {
  const userId = getArg('--user-id')?.trim();
  const newEmail = getArg('--email')?.trim().toLowerCase();

  if (!userId || !newEmail) {
    console.error('Usage: tsx src/scripts/updateAdminCredentials.ts --user-id <uuid> --email <new-email>');
    process.exit(1);
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    console.error('Invalid email address format.');
    process.exit(1);
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      isActive: true,
      mfaEnabled: true,
      memberships: {
        select: {
          role: { select: { name: true } },
          organization: { select: { name: true, slug: true } },
        },
      },
    },
  });

  if (!target) {
    console.error('Target user ID not found. Aborting without changes.');
    process.exit(1);
  }

  const conflict = await prisma.user.findFirst({
    where: {
      email: { equals: newEmail, mode: 'insensitive' },
      NOT: { id: target.id },
    },
    select: { id: true },
  });

  if (conflict) {
    console.error('Email conflict: requested email is already assigned to another account. Aborting without changes.');
    process.exit(1);
  }

  let newPassword = process.env.UPDATE_ADMIN_PASSWORD ?? '';
  delete process.env.UPDATE_ADMIN_PASSWORD;

  if (!newPassword) {
    const first = await readHiddenLine('Enter new password (hidden): ');
    const second = await readHiddenLine('Confirm new password (hidden): ');
    if (first !== second) {
      console.error('Passwords do not match. Aborting without changes.');
      process.exit(1);
    }
    newPassword = first;
  }

  const pwdCheck = passwordSchema.safeParse(newPassword);
  if (!pwdCheck.success) {
    newPassword = '';
    console.error('Password does not meet security policy:', pwdCheck.error.issues.map((i) => i.message).join('; '));
    process.exit(1);
  }

  const passwordHash = await hashPassword(newPassword);

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      email: newEmail,
      passwordHash,
    },
    select: {
      id: true,
      email: true,
      passwordHash: true,
    },
  });

  const verified = await verifyPassword(updated.passwordHash, newPassword);
  newPassword = '';

  if (!verified) {
    console.error('ERROR: Post-update Argon2id password verification failed.');
    process.exit(1);
  }

  console.log(`[SENTINEL] Updated user ${updated.id} email to "${updated.email}".`);
  console.log('[SENTINEL] Password hashed with Argon2id and verified locally (value never printed or logged).');
  console.log('[SENTINEL] Name, organization, role, permissions, active status, MFA config, and all other records left unchanged.');
}

main()
  .catch((err) => {
    console.error('[SENTINEL] Credential update failed:', err instanceof Error ? err.message : 'Unknown error');
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
