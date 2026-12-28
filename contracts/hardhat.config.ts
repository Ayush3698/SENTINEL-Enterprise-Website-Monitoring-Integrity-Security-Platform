import { HardhatUserConfig } from 'hardhat/config';
import '@nomicfoundation/hardhat-toolbox';
import 'dotenv/config';

const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.24',
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    polygonAmoy: {
      url: process.env.BLOCKCHAIN_RPC_URL || 'https://rpc-amoy.polygon.technology',
      chainId: 80002,
      accounts: process.env.BLOCKCHAIN_PUBLISHER_PRIVATE_KEY
        ? [process.env.BLOCKCHAIN_PUBLISHER_PRIVATE_KEY]
        : [],
    },
  },
};

export default config;
