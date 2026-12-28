import { ethers } from 'ethers';
import { prisma } from '../../db/prisma.js';
import { env } from '../../config/env.js';
import {
  buildEvidenceMerkleTree,
  sha256CanonicalJson,
  sha256Hex,
  verifyEvidenceMerkleProof,
} from '../../lib/crypto.js';
import { storageService } from '../../services/storage/storageService.js';
import { Errors } from '../../lib/httpError.js';
import { logger } from '../../config/logger.js';
import type { MerkleProofStep, VerificationResultStatus } from '@sentinel/shared';

const REGISTRY_ABI = [
  'function anchorMerkleRoot(bytes32 merkleRoot, bytes32 batchRef) external',
  'function verifyRoot(bytes32 merkleRoot) external view returns (bool exists, bytes32 batchRef, uint64 anchoredAt, address publisher, uint64 sequence)',
  'function totalAnchors() external view returns (uint64)',
  'event MerkleRootAnchored(bytes32 indexed merkleRoot, bytes32 indexed batchRef, uint64 indexed sequence, address publisher, uint64 anchoredAt)',
];

export function getBlockchainConfigStatus() {
  const configured = Boolean(
    env.BLOCKCHAIN_ENABLED &&
      env.BLOCKCHAIN_RPC_URL &&
      env.BLOCKCHAIN_CONTRACT_ADDRESS &&
      env.BLOCKCHAIN_PUBLISHER_PRIVATE_KEY
  );
  return {
    enabled: env.BLOCKCHAIN_ENABLED,
    configured,
    network: env.BLOCKCHAIN_NETWORK,
    chainId: env.BLOCKCHAIN_CHAIN_ID,
    contractAddress: env.BLOCKCHAIN_CONTRACT_ADDRESS || null,
    explorerBaseUrl: env.BLOCKCHAIN_EXPLORER_BASE_URL,
    rpcConfigured: Boolean(env.BLOCKCHAIN_RPC_URL),
    publisherConfigured: Boolean(env.BLOCKCHAIN_PUBLISHER_PRIVATE_KEY),
    note: configured
      ? `Ready to anchor Merkle roots on ${env.BLOCKCHAIN_NETWORK} (chainId ${env.BLOCKCHAIN_CHAIN_ID}).`
      : 'Blockchain anchoring is in local manifest/Merkle mode (testnet credentials not configured). Evidence storage and SHA-256/Merkle verification remain fully functional.',
  };
}

/**
 * Bundles unanchored Evidence records for an organization into a canonical EvidenceManifest,
 * builds a SHA-256 Merkle tree (domain-separated leaves & internal nodes), stores proofs,
 * and attempts to anchor the Merkle root on the approved EVM testnet when configured.
 *
 * CRITICAL GUARANTEE: Blockchain failure NEVER blocks or deletes evidence storage!
 */
export async function anchorEvidenceBatch(organizationId: string, evidenceIds?: string[]) {
  const whereClause = evidenceIds?.length
    ? { organizationId, id: { in: evidenceIds } }
    : { organizationId, merkleProofs: { none: {} } };

  const records = await prisma.evidence.findMany({
    where: whereClause,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 200,
  });

  if (records.length === 0) {
    throw Errors.badRequest('No eligible evidence records found to anchor.');
  }

  const leafDigests = records.map((r) => r.sha256Digest);
  const tree = buildEvidenceMerkleTree(leafDigests);
  const batchRef = `SNT-${Date.now()}-${sha256Hex(`${organizationId}:${tree.root}`).slice(0, 10).toUpperCase()}`;

  const canonicalPayload = {
    schemaVersion: '1.0',
    batchRef,
    organizationId,
    createdAt: new Date().toISOString(),
    evidenceCount: records.length,
    merkleRoot: tree.root,
    entries: records.map((r, idx) => ({
      index: idx,
      evidenceId: r.id,
      websiteId: r.websiteId,
      sha256Digest: r.sha256Digest,
      leafHash: tree.leaves[idx],
    })),
    privacyNotice: 'Hashes and non-sensitive identifiers only. No raw site content or personal data is anchored on-chain.',
  };

  const { hash: manifestHash } = sha256CanonicalJson(canonicalPayload);

  const manifest = await prisma.evidenceManifest.create({
    data: {
      organizationId,
      batchRef,
      canonicalPayload,
      manifestHash,
      merkleRoot: tree.root,
      evidenceCount: records.length,
      status: env.BLOCKCHAIN_ENABLED ? 'PENDING' : 'DISABLED',
    },
  });

  const anchor = await prisma.blockchainAnchor.create({
    data: {
      organizationId,
      manifestId: manifest.id,
      merkleRoot: tree.root,
      batchRef,
      network: env.BLOCKCHAIN_NETWORK,
      chainId: env.BLOCKCHAIN_CHAIN_ID,
      contractAddress: env.BLOCKCHAIN_CONTRACT_ADDRESS || null,
      status: env.BLOCKCHAIN_ENABLED ? 'PENDING' : 'DISABLED',
    },
  });

  await prisma.merkleProof.createMany({
    data: records.map((r, idx) => ({
      evidenceId: r.id,
      manifestId: manifest.id,
      anchorId: anchor.id,
      leafHash: tree.leaves[idx]!,
      leafIndex: idx,
      proofJson: tree.proofs[idx] as unknown as object,
      merkleRoot: tree.root,
    })),
  });

  const status = getBlockchainConfigStatus();
  if (!status.configured) {
    await prisma.evidence.updateMany({
      where: { id: { in: records.map((r) => r.id) } },
      data: { verificationStatus: 'PENDING_ANCHORING' },
    });
    return {
      manifest,
      anchor,
      anchoredOnChain: false,
      reason: status.note,
    };
  }

  // Attempt EVM anchoring with isolated error handling
  try {
    const provider = new ethers.JsonRpcProvider(env.BLOCKCHAIN_RPC_URL, env.BLOCKCHAIN_CHAIN_ID);
    const wallet = new ethers.Wallet(env.BLOCKCHAIN_PUBLISHER_PRIVATE_KEY, provider);
    const contract = new ethers.Contract(env.BLOCKCHAIN_CONTRACT_ADDRESS, REGISTRY_ABI, wallet);

    const rootBytes32 = `0x${tree.root}`;
    const batchRefBytes32 = ethers.keccak256(ethers.toUtf8Bytes(batchRef));

    const tx = await contract.anchorMerkleRoot(rootBytes32, batchRefBytes32);
    const receipt = await tx.wait(1);

    const updatedAnchor = await prisma.blockchainAnchor.update({
      where: { id: anchor.id },
      data: {
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber ? BigInt(receipt.blockNumber) : null,
        status: 'ANCHORED',
        anchoredAt: new Date(),
        errorMessage: null,
      },
    });
    await prisma.evidenceManifest.update({
      where: { id: manifest.id },
      data: { status: 'ANCHORED' },
    });
    await prisma.evidence.updateMany({
      where: { id: { in: records.map((r) => r.id) } },
      data: { verificationStatus: 'VERIFIED' },
    });

    return {
      manifest,
      anchor: updatedAnchor,
      anchoredOnChain: true,
    };
  } catch (err) {
    const msg = (err as Error).message;
    logger.error({ err, batchRef }, 'Blockchain anchoring failed — evidence remains safely stored');
    const failedAnchor = await prisma.blockchainAnchor.update({
      where: { id: anchor.id },
      data: { status: 'FAILED', errorMessage: msg.slice(0, 500) },
    });
    await prisma.evidenceManifest.update({
      where: { id: manifest.id },
      data: { status: 'FAILED' },
    });
    return {
      manifest,
      anchor: failedAnchor,
      anchoredOnChain: false,
      reason: `Blockchain anchoring failed (evidence remains safely stored): ${msg}`,
    };
  }
}

export async function verifyEvidenceIntegrity(evidenceId: string) {
  const evidence = await prisma.evidence.findUnique({
    where: { id: evidenceId },
    include: {
      website: { select: { id: true, name: true, domain: true } },
      merkleProofs: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { anchor: true, manifest: true },
      },
    },
  });
  if (!evidence) throw Errors.notFound('Evidence record not found');

  // Step 1: Recalculate SHA-256 directly from decrypted stored artifact
  let recalculatedDigest: string | null = null;
  let storageError: string | null = null;
  try {
    const content = await storageService.getObject(evidence.storageProvider, evidence.storageKey);
    recalculatedDigest = sha256Hex(content);
  } catch (err) {
    storageError = (err as Error).message;
  }

  const sha256Matches = recalculatedDigest !== null && recalculatedDigest === evidence.sha256Digest;
  const proofRecord = evidence.merkleProofs[0] ?? null;

  let merkleValid: boolean | null = null;
  let onChainVerified: boolean | null = null;
  let onChainError: string | null = null;
  let verificationMode: 'ON_CHAIN_CONFIRMED' | 'DB_RECORD_ONLY_RPC_UNCONFIGURED' | 'LOCAL_MERKLE_ONLY' =
    'LOCAL_MERKLE_ONLY';
  let finalStatus: VerificationResultStatus = 'PROOF_UNAVAILABLE';

  if (recalculatedDigest && !sha256Matches) {
    finalStatus = 'HASH_MISMATCH';
  } else if (!proofRecord) {
    finalStatus = storageError ? 'PROOF_UNAVAILABLE' : 'PENDING_ANCHORING';
  } else {
    const proofSteps = proofRecord.proofJson as unknown as MerkleProofStep[];
    const digestToCheck = recalculatedDigest ?? evidence.sha256Digest;
    merkleValid = verifyEvidenceMerkleProof(digestToCheck, proofSteps, proofRecord.merkleRoot);

    if (!merkleValid) {
      finalStatus = 'HASH_MISMATCH';
    } else if (!proofRecord.anchor || proofRecord.anchor.status === 'PENDING' || proofRecord.anchor.status === 'DISABLED') {
      finalStatus = 'PENDING_ANCHORING';
    } else if (proofRecord.anchor.status === 'FAILED') {
      finalStatus = 'BLOCKCHAIN_UNAVAILABLE';
      onChainError = proofRecord.anchor.errorMessage ?? 'Prior anchoring attempt failed.';
    } else if (proofRecord.anchor.status === 'ANCHORED') {
      const status = getBlockchainConfigStatus();
      if (status.configured && proofRecord.anchor.contractAddress) {
        try {
          const provider = new ethers.JsonRpcProvider(env.BLOCKCHAIN_RPC_URL, env.BLOCKCHAIN_CHAIN_ID);
          const contract = new ethers.Contract(proofRecord.anchor.contractAddress, REGISTRY_ABI, provider);
          const [exists] = await contract.verifyRoot(`0x${proofRecord.merkleRoot}`);
          onChainVerified = Boolean(exists);
          verificationMode = 'ON_CHAIN_CONFIRMED';
          finalStatus = exists ? 'VERIFIED' : 'HASH_MISMATCH';
        } catch (err) {
          onChainError = `RPC check failed: ${(err as Error).message}`;
          finalStatus = 'BLOCKCHAIN_UNAVAILABLE';
        }
      } else {
        // Honest reporting: do NOT claim live on-chain verification when RPC is unconfigured
        onChainVerified = null;
        verificationMode = 'DB_RECORD_ONLY_RPC_UNCONFIGURED';
        finalStatus = 'BLOCKCHAIN_UNAVAILABLE';
        onChainError =
          'Local SHA-256 and Merkle proof are valid, and a recorded txHash exists in PostgreSQL, but live EVM RPC confirmation is unavailable because blockchain RPC credentials are not configured.';
      }
    }
  }

  return {
    evidenceId: evidence.id,
    title: evidence.title,
    website: evidence.website,
    isDemoData: evidence.isDemoData,
    status: finalStatus,
    verificationMode,
    recordedSha256: evidence.sha256Digest,
    recalculatedSha256: recalculatedDigest,
    sha256Matches,
    storageError,
    merkleProofAvailable: Boolean(proofRecord),
    merkleValid,
    merkleRoot: proofRecord?.merkleRoot ?? null,
    leafHash: proofRecord?.leafHash ?? null,
    leafIndex: proofRecord?.leafIndex ?? null,
    proofSteps: (proofRecord?.proofJson as unknown as MerkleProofStep[]) ?? [],
    anchor: proofRecord?.anchor
      ? {
          id: proofRecord.anchor.id,
          batchRef: proofRecord.anchor.batchRef,
          network: proofRecord.anchor.network,
          chainId: proofRecord.anchor.chainId,
          contractAddress: proofRecord.anchor.contractAddress,
          txHash: proofRecord.anchor.txHash,
          blockNumber: proofRecord.anchor.blockNumber ? Number(proofRecord.anchor.blockNumber) : null,
          status: proofRecord.anchor.status,
          anchoredAt: proofRecord.anchor.anchoredAt,
          errorMessage: proofRecord.anchor.errorMessage,
          explorerUrl: proofRecord.anchor.txHash
            ? `${env.BLOCKCHAIN_EXPLORER_BASE_URL}${proofRecord.anchor.txHash}`
            : null,
        }
      : null,
    onChainVerified,
    onChainError,
    verifiedAt: new Date().toISOString(),
    disclaimer:
      'Integrity verification confirms the stored evidence digest matches the anchored Merkle root. It does not prove original scan accuracy or confirm a cyberattack.',
  };
}
