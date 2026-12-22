import rawAddresses from "../contracts/addresses.json";
import type { DeployedContractEntry } from "../types/fundora";

export interface NetworkConfig {
  chainId: number;
  hexChainId: string;
  name: string;
  rpcUrl: string;
  explorerUrl: string | null;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
}

export const SUPPORTED_NETWORKS: Record<number, NetworkConfig> = {
  31337: {
    chainId: 31337,
    hexChainId: "0x7a69",
    name: "Hardhat Local",
    rpcUrl: import.meta.env.VITE_LOCAL_RPC_URL || "http://127.0.0.1:8545",
    explorerUrl: null,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  },
  11155111: {
    chainId: 11155111,
    hexChainId: "0xaa36a7",
    name: "Sepolia Testnet",
    rpcUrl:
      import.meta.env.VITE_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
    explorerUrl: "https://sepolia.etherscan.io",
    nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
  },
};

const ADDRESS_BOOK = rawAddresses as Record<string, DeployedContractEntry | undefined>;

function isLocalRuntime(): boolean {
  if (import.meta.env.DEV) {
    return true;
  }
  if (typeof window === "undefined") {
    return false;
  }
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export function getDefaultChainId(): number {
  const rawEnv = import.meta.env.VITE_DEFAULT_CHAIN_ID?.trim();
  if (rawEnv) {
    const fromEnv = Number(rawEnv);
    if (fromEnv in SUPPORTED_NETWORKS && ADDRESS_BOOK[String(fromEnv)]?.address) {
      return fromEnv;
    }
  }

  // Prefer Sepolia in public production builds; prefer Hardhat Local during local dev
  const preferredOrder = isLocalRuntime() ? [31337, 11155111] : [11155111, 31337];
  for (const id of preferredOrder) {
    if (ADDRESS_BOOK[String(id)]?.address) {
      return id;
    }
  }
  return preferredOrder[0]!;
}

export function getNetworkConfig(chainId: number): NetworkConfig | null {
  return SUPPORTED_NETWORKS[chainId] ?? null;
}

export function getDeployedContract(chainId: number): DeployedContractEntry | null {
  const entry = ADDRESS_BOOK[String(chainId)];
  if (!entry || !entry.address) {
    return null;
  }
  return entry;
}

export function getDeployedChainIds(): number[] {
  const deployed = Object.keys(SUPPORTED_NETWORKS)
    .map(Number)
    .filter((id) => Boolean(getDeployedContract(id)));

  // In non-local production builds, hide Hardhat Local if Sepolia is already deployed
  if (!isLocalRuntime() && deployed.includes(11155111)) {
    return deployed.filter((id) => id !== 31337);
  }
  return deployed;
}

export function isChainReady(chainId: number | null): boolean {
  if (chainId === null) {
    return false;
  }
  return Boolean(getNetworkConfig(chainId) && getDeployedContract(chainId));
}

export function getExplorerTxUrl(chainId: number, txHash: string): string | null {
  const net = getNetworkConfig(chainId);
  return net?.explorerUrl ? `${net.explorerUrl}/tx/${txHash}` : null;
}

export function getExplorerAddressUrl(chainId: number, address: string): string | null {
  const net = getNetworkConfig(chainId);
  return net?.explorerUrl ? `${net.explorerUrl}/address/${address}` : null;
}
