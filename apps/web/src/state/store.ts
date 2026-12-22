import type { Campaign } from "../types/fundora";
import { getDefaultChainId, isChainReady } from "../web3/config";
import { fetchAllCampaigns, fetchWalletBalance } from "../web3/contract";
import { mapWeb3Error } from "../web3/errors";
import { hasMetaMaskInstalled } from "../web3/wallet";

export interface AppState {
  hasMetaMask: boolean;
  account: string | null;
  walletChainId: number | null;
  walletBalanceWei: bigint | null;
  activeChainId: number;
  campaigns: Campaign[];
  campaignsLoading: boolean;
  campaignsError: string | null;
  chainTimestamp: number;
  chainTimestampSyncedAtMs: number;
  txBusy: boolean;
}

type Listener = (state: Readonly<AppState>) => void;

const listeners = new Set<Listener>();
let refreshSeq = 0;

const state: AppState = {
  hasMetaMask: hasMetaMaskInstalled(),
  account: null,
  walletChainId: null,
  walletBalanceWei: null,
  activeChainId: getDefaultChainId(),
  campaigns: [],
  campaignsLoading: true,
  campaignsError: null,
  chainTimestamp: Math.floor(Date.now() / 1000),
  chainTimestampSyncedAtMs: Date.now(),
  txBusy: false,
};

function notify(): void {
  const snapshot = Object.freeze({ ...state });
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function getState(): Readonly<AppState> {
  return { ...state };
}

/**
 * Estimates current blockchain timestamp by advancing the last synced block timestamp
 * with local elapsed wall-clock seconds (works seamlessly with Hardhat time-travel).
 */
export function getEstimatedChainNow(s: Readonly<AppState>): number {
  const elapsedSec = Math.max(0, Math.floor((Date.now() - s.chainTimestampSyncedAtMs) / 1000));
  return s.chainTimestamp + elapsedSec;
}

/**
 * Returns true ONLY when a wallet account is connected AND its chain is unsupported/undeployed.
 * Visitors without a connected wallet remain smoothly in Read-Only mode on activeChainId.
 */
export function isWrongNetwork(s: Readonly<AppState>): boolean {
  return Boolean(s.account && !isChainReady(s.walletChainId));
}

export function subscribeState(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateWalletState(account: string | null, walletChainId: number | null): void {
  const prevChainId = state.activeChainId;
  const walletChanged = state.account !== account || state.walletChainId !== walletChainId;
  state.hasMetaMask = hasMetaMaskInstalled();
  state.account = account;
  state.walletChainId = walletChainId;

  if (walletChainId !== null && isChainReady(walletChainId)) {
    state.activeChainId = walletChainId;
  } else {
    state.activeChainId = getDefaultChainId();
  }

  // Clear cached campaigns from another chain to avoid flashing wrong-chain data
  if (state.activeChainId !== prevChainId) {
    state.campaigns = [];
    state.campaignsError = null;
  }

  if (walletChanged || !account || isWrongNetwork(state)) {
    state.walletBalanceWei = null;
  }

  notify();
}

export function setTxBusy(busy: boolean): void {
  state.txBusy = busy;
  notify();
}

export async function refreshCampaigns(): Promise<void> {
  const seq = ++refreshSeq;
  const targetChainId = state.activeChainId;
  const targetAccount = state.account;
  const shouldFetchBalance = Boolean(targetAccount && !isWrongNetwork(state));

  state.campaignsLoading = true;
  state.campaignsError = null;
  notify();

  try {
    const [{ campaigns, chainTimestamp }, balance] = await Promise.all([
      fetchAllCampaigns(targetChainId),
      shouldFetchBalance && targetAccount
        ? fetchWalletBalance(targetChainId, targetAccount).catch(() => null)
        : Promise.resolve(null),
    ]);

    // Discard stale responses if another refresh started (e.g. chain switch)
    if (seq !== refreshSeq) {
      return;
    }

    state.campaigns = campaigns;
    state.chainTimestamp = chainTimestamp;
    state.chainTimestampSyncedAtMs = Date.now();
    state.walletBalanceWei = balance;
    state.campaignsError = null;
  } catch (error: unknown) {
    if (seq !== refreshSeq) {
      return;
    }
    state.campaignsError = mapWeb3Error(error, "read");
  } finally {
    if (seq === refreshSeq) {
      state.campaignsLoading = false;
      notify();
    }
  }
}
