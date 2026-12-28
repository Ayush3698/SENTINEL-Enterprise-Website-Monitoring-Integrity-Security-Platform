import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildMerkleTreeSync,
  canonicalizeJson,
  verifyMerkleProofSync,
  hasPermission,
  PERMISSIONS,
  ROLES,
} from './index.js';

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hashPairHex(leftHex: string, rightHex: string): string {
  const h = crypto.createHash('sha256');
  h.update(Buffer.from([0x01]));
  h.update(Buffer.from(leftHex, 'hex'));
  h.update(Buffer.from(rightHex, 'hex'));
  return h.digest('hex');
}

describe('canonicalizeJson', () => {
  it('produces identical output regardless of key order', () => {
    const a = { z: 1, a: { d: 2, b: [3, { y: 1, x: 2 }] } };
    const b = { a: { b: [3, { x: 2, y: 1 }], d: 2 }, z: 1, omitted: undefined };
    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
  });
});

describe('Merkle tree construction and verification', () => {
  it('builds valid proofs for single, even, and odd leaf counts', () => {
    for (const count of [1, 2, 3, 4, 5, 7]) {
      const leaves = Array.from({ length: count }, (_, i) => sha256Hex(`evidence-${i}`));
      const tree = buildMerkleTreeSync(leaves, hashPairHex);
      expect(tree.root).toMatch(/^[a-f0-9]{64}$/);
      for (let i = 0; i < count; i++) {
        expect(verifyMerkleProofSync(leaves[i]!, tree.proofs[i]!, tree.root, hashPairHex)).toBe(true);
        const tampered = sha256Hex(`tampered-${i}`);
        expect(verifyMerkleProofSync(tampered, tree.proofs[i]!, tree.root, hashPairHex)).toBe(false);
      }
    }
  });
});

describe('RBAC permissions matrix', () => {
  it('restricts client viewer from mutating incidents or reading all audit logs', () => {
    expect(hasPermission(ROLES.CLIENT_VIEWER, PERMISSIONS.INCIDENTS_MANAGE)).toBe(false);
    expect(hasPermission(ROLES.CLIENT_VIEWER, PERMISSIONS.AUDIT_READ_ALL)).toBe(false);
    expect(hasPermission(ROLES.CLIENT_VIEWER, PERMISSIONS.WEBSITES_READ)).toBe(true);
    expect(hasPermission(ROLES.PLATFORM_ADMIN, PERMISSIONS.SCANNER_KILL_SWITCH)).toBe(true);
  });
});
