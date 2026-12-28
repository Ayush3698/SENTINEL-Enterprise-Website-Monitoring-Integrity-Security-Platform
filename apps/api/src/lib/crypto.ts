import crypto from 'node:crypto';
import argon2 from 'argon2';
import { canonicalizeJson, buildMerkleTreeSync, verifyMerkleProofSync, type MerkleProofStep } from '@sentinel/shared';
import { env } from '../config/env.js';

const ENCRYPTION_KEY_BUF = Buffer.from(env.ENCRYPTION_KEY, 'hex');

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 4,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function sha256CanonicalJson(payload: unknown): { canonical: string; hash: string } {
  const canonical = canonicalizeJson(payload);
  return { canonical, hash: sha256Hex(canonical) };
}

export function hashMerklePairHex(leftHex: string, rightHex: string): string {
  const h = crypto.createHash('sha256');
  h.update(Buffer.from([0x01]));
  h.update(Buffer.from(leftHex.replace(/^0x/, ''), 'hex'));
  h.update(Buffer.from(rightHex.replace(/^0x/, ''), 'hex'));
  return h.digest('hex');
}

export function hashMerkleLeafHex(evidenceDigestHex: string): string {
  const h = crypto.createHash('sha256');
  h.update(Buffer.from([0x00]));
  h.update(Buffer.from(evidenceDigestHex.replace(/^0x/, ''), 'hex'));
  return h.digest('hex');
}

export function buildEvidenceMerkleTree(evidenceDigests: string[]) {
  const leaves = evidenceDigests.map((d) => hashMerkleLeafHex(d));
  return buildMerkleTreeSync(leaves, hashMerklePairHex);
}

export function verifyEvidenceMerkleProof(
  evidenceDigestHex: string,
  proof: MerkleProofStep[],
  expectedRoot: string
): boolean {
  const leafHash = hashMerkleLeafHex(evidenceDigestHex);
  return verifyMerkleProofSync(leafHash, proof, expectedRoot, hashMerklePairHex);
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function randomHex(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * AES-256-GCM encryption for secrets at rest (TOTP secrets, OAuth tokens, local evidence files).
 * Format: v1:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY_BUF, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(encoded: string): string {
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted payload format');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY_BUF, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function encryptBuffer(plaintext: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY_BUF, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Binary layout: [magic 4 bytes 'SNT1'][iv 12][authTag 16][ciphertext...]
  return Buffer.concat([Buffer.from('SNT1'), iv, authTag, encrypted]);
}

export function decryptBuffer(encoded: Buffer): Buffer {
  if (encoded.length < 32 || encoded.subarray(0, 4).toString('ascii') !== 'SNT1') {
    throw new Error('Invalid encrypted binary payload');
  }
  const iv = encoded.subarray(4, 16);
  const authTag = encoded.subarray(16, 32);
  const ciphertext = encoded.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY_BUF, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
