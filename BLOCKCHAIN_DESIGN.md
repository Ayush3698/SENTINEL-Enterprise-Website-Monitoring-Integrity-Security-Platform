# SENTINEL — Blockchain Evidence Verification Design

## 1. Purpose & Limitations
Blockchain anchoring in SENTINEL provides **tamper-evident integrity verification** relative to an anchored SHA-256 Merkle root.

> **Important Limitation:** Integrity verification confirms that a stored evidence artifact matches the digest bundled into an anchored Merkle tree. It does **not** prove that an original website observation was free from network interference or that a cyberattack occurred.

## 2. Privacy-First Data Separation
- **Off-Chain (Private Encrypted Storage + PostgreSQL):** Full scan manifests, observed HTML fingerprints, resource inventories, headers, reports, and client identifiers.
- **On-Chain (Polygon Amoy EVM Testnet, chainId `80002`):** Strictly `bytes32 merkleRoot`, opaque `bytes32 batchRef` hash, `uint64 anchoredAt`, `address publisher`, and `uint64 sequence`. Zero raw website content, reports, credentials, or personal data ever touch the chain.

## 3. Cryptographic Pipeline
1. **Deterministic Canonicalization:** Scan manifests are serialized with lexicographically sorted keys (`canonicalizeJson` in `packages/shared/src/merkle.ts`).
2. **Evidence SHA-256 Digest:** Each artifact's plaintext bytes are hashed with SHA-256 prior to AES-256-GCM encryption at rest.
3. **Domain-Separated Merkle Tree:**
   - Leaf Hash: `SHA-256(0x00 || evidenceDigestBytes)`
   - Internal Node: `SHA-256(0x01 || leftHashBytes || rightHashBytes)`
   - Odd nodes self-pair cleanly.
   - Domain separation prevents second-preimage / leaf-vs-node confusion attacks.
4. **Smart Contract (`contracts/contracts/SentinelEvidenceRegistry.sol`):**
   - `onlyOwner` manages authorized publishers (`setPublisher`).
   - `onlyPublisher` invokes `anchorMerkleRoot(bytes32 merkleRoot, bytes32 batchRef)`.
   - Prevents duplicate Merkle roots (`DuplicateMerkleRoot`) and duplicate batch refs (`DuplicateBatchRef`).
   - Emits `MerkleRootAnchored` and exposes read-only `verifyRoot(bytes32)`.

## 4. Resilience & Honest Verification Modes
If Polygon Amoy credentials are missing, RPC is unreachable, or gas submission fails:
- Evidence files remain **safely encrypted and stored** (canonical path anchored to `apps/api/.storage/evidence` via `import.meta.url` when using local dev storage).
- The manifest & Merkle proof are **persisted locally** with honest status (`DISABLED` / `PENDING` / `FAILED`).
- `verifyEvidenceIntegrity()` reports explicit `verificationMode` (`ON_CHAIN_CONFIRMED`, `DB_RECORD_ONLY_RPC_UNCONFIGURED`, or `LOCAL_MERKLE_ONLY`) and NEVER claims live on-chain `VERIFIED` status when RPC confirmation cannot run.
- Verification UI clearly reports one of: `VERIFIED`, `HASH_MISMATCH`, `PROOF_UNAVAILABLE`, `PENDING_ANCHORING`, or `BLOCKCHAIN_UNAVAILABLE`, distinguishing unavailable storage reads from cryptographic mismatches.

## 5. Testnet Deployment (Polygon Amoy)
```bash
cd contracts
npm install
npx hardhat compile
npx hardhat test
# Set BLOCKCHAIN_RPC_URL and BLOCKCHAIN_PUBLISHER_PRIVATE_KEY in root .env (funded with Amoy test POL)
npx hardhat run scripts/deploy.ts --network polygonAmoy
```
Copy the deployed address into `BLOCKCHAIN_CONTRACT_ADDRESS` and set `BLOCKCHAIN_ENABLED=true`.
