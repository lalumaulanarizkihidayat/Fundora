import { getAddress } from "ethers";
import { getNetworkConfig } from "./config";

export interface Eip1193Provider {
  isMetaMask?: boolean;
  request(args: { method: string; params?: readonly unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

function parseChainId(raw: unknown): number | null {
  if (typeof raw !== "number" && (typeof raw !== "string" ||
      !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(raw.trim()))) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function safeChecksumAddress(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) {
    return null;
  }
  try {
    return getAddress(raw);
  } catch {
    return null;
  }
}

function extractNumericErrorCode(node: unknown, depth = 0): number | undefined {
  if (depth > 4 || !node || typeof node !== "object") {
    return undefined;
  }
  const record = node as Record<string, unknown>;
  if (record.code === 4902) {
    return record.code;
  }
  for (const key of ["data", "originalError", "error", "info", "cause"]) {
    if (key in record) {
      const nested = extractNumericErrorCode(record[key], depth + 1);
      if (nested !== undefined) {
        return nested;
      }
    }
  }
  return typeof record.code === "number" ? record.code : undefined;
}

export function getEthereumProvider(): Eip1193Provider | null {
  return typeof window === "undefined" ? null : window.ethereum ?? null;
}

export function hasMetaMaskInstalled(): boolean {
  return Boolean(getEthereumProvider());
}

export async function readWalletChainId(): Promise<number | null> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    return null;
  }
  try {
    const rawChainId = await ethereum.request({ method: "eth_chainId" });
    return parseChainId(rawChainId);
  } catch {
    return null;
  }
}

export async function connectMetaMask(): Promise<{ account: string; chainId: number }> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    throw new Error("MetaMask belum terpasang di browser Anda.");
  }

  const accounts = (await ethereum.request({ method: "eth_requestAccounts" })) as unknown[];
  const account = safeChecksumAddress(accounts[0]);
  if (!account) {
    throw new Error("Tidak ada akun MetaMask yang dipilih.");
  }

  const rawChainId = await ethereum.request({ method: "eth_chainId" });
  const chainId = parseChainId(rawChainId);
  if (chainId === null) {
    throw new Error("Gagal membaca chainId jaringan dari MetaMask.");
  }

  return { account, chainId };
}

/**
 * Opens MetaMask's account selection modal (EIP-2255) so users can authorize/switch
 * to a newly imported account or switch between Creator & Donor accounts in one click.
 */
export async function switchMetaMaskAccount(): Promise<{ account: string; chainId: number }> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    throw new Error("MetaMask belum terpasang di browser Anda.");
  }

  await ethereum.request({
    method: "wallet_requestPermissions",
    params: [{ eth_accounts: {} }],
  });

  return connectMetaMask();
}

export async function readConnectedWallet(): Promise<{
  account: string | null;
  chainId: number | null;
}> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    return { account: null, chainId: null };
  }

  try {
    const [accounts, rawChainId] = await Promise.all([
      ethereum.request({ method: "eth_accounts" }) as Promise<unknown[]>,
      ethereum.request({ method: "eth_chainId" }),
    ]);

    return {
      account: safeChecksumAddress(accounts[0]),
      chainId: parseChainId(rawChainId),
    };
  } catch {
    return { account: null, chainId: null };
  }
}

export async function switchMetaMaskChain(targetChainId: number): Promise<void> {
  const ethereum = getEthereumProvider();
  if (!ethereum) {
    throw new Error("MetaMask belum terpasang.");
  }

  const config = getNetworkConfig(targetChainId);
  if (!config) {
    throw new Error(`Jaringan dengan chainId ${targetChainId} tidak didukung.`);
  }

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: config.hexChainId }],
    });
  } catch (error: unknown) {
    if (extractNumericErrorCode(error) === 4902) {
      const addParams: Record<string, unknown> = {
        chainId: config.hexChainId,
        chainName: config.name,
        rpcUrls: [config.rpcUrl],
        nativeCurrency: config.nativeCurrency,
      };
      if (config.explorerUrl) {
        addParams.blockExplorerUrls = [config.explorerUrl];
      }

      await ethereum.request({
        method: "wallet_addEthereumChain",
        params: [addParams],
      });
      if (await readWalletChainId() !== targetChainId) {
        await ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: config.hexChainId }],
        });
      }
      return;
    }

    throw error;
  }
}

export function subscribeWalletEvents(handlers: {
  onAccountsChanged: (account: string | null) => void;
  onChainChanged: (chainId: number) => void;
}): () => void {
  const ethereum = getEthereumProvider();
  if (!ethereum?.on) {
    return () => {};
  }

  const handleAccounts = (rawAccounts: unknown): void => {
    if (Array.isArray(rawAccounts)) {
      handlers.onAccountsChanged(safeChecksumAddress(rawAccounts[0]));
    } else {
      handlers.onAccountsChanged(null);
    }
  };

  const handleChain = (rawChainId: unknown): void => {
    const parsed = parseChainId(rawChainId);
    if (parsed !== null) {
      handlers.onChainChanged(parsed);
    }
  };

  ethereum.on("accountsChanged", handleAccounts);
  ethereum.on("chainChanged", handleChain);

  return () => {
    ethereum.removeListener?.("accountsChanged", handleAccounts);
    ethereum.removeListener?.("chainChanged", handleChain);
  };
}
