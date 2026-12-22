import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "dotenv/config";

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL?.trim() || "";
const RAW_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY?.trim() || "";
const DEPLOYER_PRIVATE_KEY = RAW_PRIVATE_KEY
  ? RAW_PRIVATE_KEY.startsWith("0x")
    ? RAW_PRIVATE_KEY
    : `0x${RAW_PRIVATE_KEY}`
  : "";
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY?.trim() || "";
const REPORT_GAS = process.env.REPORT_GAS === "true";

const networks: HardhatUserConfig["networks"] = {
  hardhat: {
    chainId: 31337,
  },
  localhost: {
    url: process.env.LOCAL_RPC_URL || "http://127.0.0.1:8545",
    chainId: 31337,
  },
};

if (SEPOLIA_RPC_URL) {
  networks.sepolia = {
    url: SEPOLIA_RPC_URL,
    chainId: 11155111,
    accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
  };
}

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks,
  gasReporter: {
    enabled: REPORT_GAS,
    currency: "USD",
  },
  etherscan: {
    apiKey: ETHERSCAN_API_KEY,
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};

export default config;
