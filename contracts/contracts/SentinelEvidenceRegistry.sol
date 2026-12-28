// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SentinelEvidenceRegistry
 * @notice Minimal tamper-evident registry anchoring SHA-256 Merkle roots for
 *         LaunchPixel SENTINEL evidence manifests on an approved EVM testnet
 *         (default target: Polygon Amoy, chainId 80002).
 *
 * Security & Privacy Properties:
 * - Stores ONLY non-sensitive Merkle roots (bytes32) and opaque batch references (bytes32).
 * - Never stores raw website content, reports, credentials, or personal data on-chain.
 * - Role-based publisher access control (owner + authorized publishers).
 * - Duplicate prevention on both Merkle root and batch reference.
 * - Anchoring proves integrity relative to the anchored digest; it does NOT prove
 *   original scan correctness or confirm a cyberattack.
 */
contract SentinelEvidenceRegistry {
    address public owner;
    mapping(address => bool) public authorizedPublishers;

    struct AnchorRecord {
        bytes32 merkleRoot;
        bytes32 batchRef;
        uint64 anchoredAt;
        address publisher;
        uint64 sequence;
        bool exists;
    }

    uint64 public totalAnchors;
    mapping(bytes32 => AnchorRecord) private anchorsByRoot;
    mapping(bytes32 => bytes32) private rootByBatchRef;

    event PublisherUpdated(address indexed publisher, bool authorized);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event MerkleRootAnchored(
        bytes32 indexed merkleRoot,
        bytes32 indexed batchRef,
        uint64 indexed sequence,
        address publisher,
        uint64 anchoredAt
    );

    error Unauthorized();
    error InvalidAddress();
    error InvalidMerkleRoot();
    error DuplicateMerkleRoot();
    error DuplicateBatchRef();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyPublisher() {
        if (!authorizedPublishers[msg.sender] && msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor(address initialPublisher) {
        owner = msg.sender;
        authorizedPublishers[msg.sender] = true;
        emit PublisherUpdated(msg.sender, true);
        if (initialPublisher != address(0) && initialPublisher != msg.sender) {
            authorizedPublishers[initialPublisher] = true;
            emit PublisherUpdated(initialPublisher, true);
        }
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert InvalidAddress();
        address prev = owner;
        owner = newOwner;
        emit OwnershipTransferred(prev, newOwner);
    }

    function setPublisher(address publisher, bool authorized) external onlyOwner {
        if (publisher == address(0)) revert InvalidAddress();
        authorizedPublishers[publisher] = authorized;
        emit PublisherUpdated(publisher, authorized);
    }

    /**
     * @notice Anchor a canonical SHA-256 Merkle root with an opaque batch reference hash.
     * @param merkleRoot 32-byte Merkle root digest.
     * @param batchRef 32-byte non-sensitive hash of the batch identifier.
     */
    function anchorMerkleRoot(bytes32 merkleRoot, bytes32 batchRef) external onlyPublisher {
        if (merkleRoot == bytes32(0)) revert InvalidMerkleRoot();
        if (anchorsByRoot[merkleRoot].exists) revert DuplicateMerkleRoot();
        if (batchRef != bytes32(0) && rootByBatchRef[batchRef] != bytes32(0)) revert DuplicateBatchRef();

        totalAnchors += 1;
        uint64 ts = uint64(block.timestamp);

        anchorsByRoot[merkleRoot] = AnchorRecord({
            merkleRoot: merkleRoot,
            batchRef: batchRef,
            anchoredAt: ts,
            publisher: msg.sender,
            sequence: totalAnchors,
            exists: true
        });

        if (batchRef != bytes32(0)) {
            rootByBatchRef[batchRef] = merkleRoot;
        }

        emit MerkleRootAnchored(merkleRoot, batchRef, totalAnchors, msg.sender, ts);
    }

    function verifyRoot(bytes32 merkleRoot)
        external
        view
        returns (
            bool exists,
            bytes32 batchRef,
            uint64 anchoredAt,
            address publisher,
            uint64 sequence
        )
    {
        AnchorRecord memory rec = anchorsByRoot[merkleRoot];
        return (rec.exists, rec.batchRef, rec.anchoredAt, rec.publisher, rec.sequence);
    }

    function getRootByBatchRef(bytes32 batchRef) external view returns (bytes32) {
        return rootByBatchRef[batchRef];
    }
}
