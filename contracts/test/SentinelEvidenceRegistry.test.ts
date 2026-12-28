import { expect } from 'chai';
import { ethers } from 'hardhat';

describe('SentinelEvidenceRegistry', () => {
  it('allows authorized publisher to anchor and verify a unique Merkle root', async () => {
    const [owner, publisher, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory('SentinelEvidenceRegistry');
    const registry = await Factory.deploy(publisher.address);

    const root = ethers.keccak256(ethers.toUtf8Bytes('sentinel-merkle-root-1'));
    const batchRef = ethers.keccak256(ethers.toUtf8Bytes('BATCH-2026-001'));

    await expect(registry.connect(stranger).anchorMerkleRoot(root, batchRef)).to.be.revertedWithCustomError(
      registry,
      'Unauthorized'
    );

    const tx = await registry.connect(publisher).anchorMerkleRoot(root, batchRef);
    await expect(tx).to.emit(registry, 'MerkleRootAnchored');

    const [exists, storedBatch, anchoredAt, storedPublisher, seq] = await registry.verifyRoot(root);
    expect(exists).to.equal(true);
    expect(storedBatch).to.equal(batchRef);
    expect(anchoredAt).to.be.greaterThan(0);
    expect(storedPublisher).to.equal(publisher.address);
    expect(seq).to.equal(1n);

    // Duplicate root prevented
    await expect(
      registry.connect(publisher).anchorMerkleRoot(root, ethers.keccak256(ethers.toUtf8Bytes('BATCH-2')))
    ).to.be.revertedWithCustomError(registry, 'DuplicateMerkleRoot');

    // Duplicate batchRef prevented
    await expect(
      registry.connect(publisher).anchorMerkleRoot(ethers.keccak256(ethers.toUtf8Bytes('root-2')), batchRef)
    ).to.be.revertedWithCustomError(registry, 'DuplicateBatchRef');

    // Owner can revoke publisher
    await registry.connect(owner).setPublisher(publisher.address, false);
    await expect(
      registry.connect(publisher).anchorMerkleRoot(
        ethers.keccak256(ethers.toUtf8Bytes('root-3')),
        ethers.keccak256(ethers.toUtf8Bytes('batch-3'))
      )
    ).to.be.revertedWithCustomError(registry, 'Unauthorized');
  });
});
