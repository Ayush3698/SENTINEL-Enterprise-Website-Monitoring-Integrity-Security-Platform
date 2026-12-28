import { ethers } from 'hardhat';

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log('Deploying SentinelEvidenceRegistry with:', deployer.address);

  const initialPublisher = process.env.SENTINEL_INITIAL_PUBLISHER || deployer.address;
  const factory = await ethers.getContractFactory('SentinelEvidenceRegistry');
  const contract = await factory.deploy(initialPublisher);
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  console.log('SentinelEvidenceRegistry deployed at:', address);
  console.log('Network:', (await ethers.provider.getNetwork()).name);
  console.log('Add BLOCKCHAIN_CONTRACT_ADDRESS=' + address + ' to your .env file.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
