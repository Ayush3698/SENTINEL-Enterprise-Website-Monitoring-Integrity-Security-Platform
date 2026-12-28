/**
 * Deterministic canonical JSON serialization (RFC 8785 subset).
 * Recursively sorts object keys lexicographically so SHA-256 digests are identical
 * regardless of property insertion order.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const pairs = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${pairs.join(',')}}`;
}

export interface MerkleProofStep {
  position: 'left' | 'right';
  hash: string;
}

export interface MerkleTreeResult {
  root: string;
  leaves: string[];
  proofs: Record<number, MerkleProofStep[]>;
}

/**
 * Pure SHA-256 hash function parameter lets both Node (crypto) and Browser (Web Crypto)
 * share the exact same Merkle construction and verification logic.
 * Hashes are 64-character lowercase hex strings without "0x" prefix.
 * Domain separation: leaves are prefixed with 0x00, internal pairs with 0x01 (byte strings).
 */
export function normalizeHex(hex: string): string {
  return hex.toLowerCase().replace(/^0x/, '');
}

export function buildMerkleTreeSync(
  rawLeafHashes: string[],
  hashPairHex: (leftHex: string, rightHex: string) => string
): MerkleTreeResult {
  if (rawLeafHashes.length === 0) {
    throw new Error('Cannot build Merkle tree with zero leaves');
  }

  const leaves = rawLeafHashes.map(normalizeHex);
  const proofs: Record<number, MerkleProofStep[]> = {};
  for (let i = 0; i < leaves.length; i++) {
    proofs[i] = [];
  }

  let currentLevel = leaves.map((hash, index) => ({ hash, indices: [index] }));

  while (currentLevel.length > 1) {
    const nextLevel: { hash: string; indices: number[] }[] = [];

    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i]!;
      const right = i + 1 < currentLevel.length ? currentLevel[i + 1]! : left;

      // Record proof steps for each leaf index in left/right subtrees
      if (i + 1 < currentLevel.length) {
        for (const idx of left.indices) {
          proofs[idx]!.push({ position: 'right', hash: right.hash });
        }
        for (const idx of right.indices) {
          proofs[idx]!.push({ position: 'left', hash: left.hash });
        }
      } else {
        // Odd node duplicated (RFC 6962 / Bitcoin-style self-pairing)
        for (const idx of left.indices) {
          proofs[idx]!.push({ position: 'right', hash: left.hash });
        }
      }

      const parentHash = hashPairHex(left.hash, right.hash);
      nextLevel.push({
        hash: parentHash,
        indices: i + 1 < currentLevel.length ? [...left.indices, ...right.indices] : [...left.indices],
      });
    }

    currentLevel = nextLevel;
  }

  return {
    root: currentLevel[0]!.hash,
    leaves,
    proofs,
  };
}

export function verifyMerkleProofSync(
  leafHash: string,
  proof: MerkleProofStep[],
  expectedRoot: string,
  hashPairHex: (leftHex: string, rightHex: string) => string
): boolean {
  let computed = normalizeHex(leafHash);
  for (const step of proof) {
    const sibling = normalizeHex(step.hash);
    if (step.position === 'left') {
      computed = hashPairHex(sibling, computed);
    } else {
      computed = hashPairHex(computed, sibling);
    }
  }
  return computed === normalizeHex(expectedRoot);
}
