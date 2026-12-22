import { isError, type TransactionReceipt, type ContractTransactionResponse } from "ethers";
import { showToast } from "../components/toast";
import { getState, isWrongNetwork, setTxBusy } from "../state/store";
import { getExplorerTxUrl } from "./config";
import { mapWeb3Error } from "./errors";

export interface TxActionOptions {
  chainId: number;
  awaitingMessage: string;
  successMessage: string;
  triggerBtn: HTMLButtonElement;
  account: string | null;
  sendTx: (account: string) => Promise<ContractTransactionResponse>;
  onConfirmed?: (receipt: TransactionReceipt) => Promise<void>;
}

function syncTxActionButtons(busy: boolean): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>("button[data-tx-action]");
  const wrongNet = isWrongNetwork(getState());
  for (const btn of buttons) {
    if (busy) {
      btn.disabled = true;
    } else {
      const allowWhenDisconnected = btn.dataset.allowDisconnected === "true";
      const hasAccount = Boolean(getState().account);
      btn.disabled = hasAccount ? wrongNet : !allowWhenDisconnected;
    }
  }
}

/**
 * Executes an on-chain write transaction with unified toast status, receipt verification,
 * concurrent-tx protection, and synchronized button disabling across the active view.
 */
export async function runContractTransaction(options: TxActionOptions): Promise<boolean> {
  const state = getState();
  const { triggerBtn, account } = options;
  if (state.txBusy) return false;
  if (!triggerBtn.isConnected || !account || account !== state.account ||
      options.chainId !== state.walletChainId || isWrongNetwork(state)) {
    showToast({ kind: "info", message: "Tampilan atau wallet telah berubah. Periksa kampanye dan ulangi tindakan Anda." });
    return false;
  }

  const originalLabel = triggerBtn.textContent;

  setTxBusy(true);
  syncTxActionButtons(true);
  triggerBtn.textContent = "Memproses...";

  const toast = showToast({
    kind: "pending",
    message: options.awaitingMessage,
  });

  let submittedHash: string | null = null;
  try {
    const tx = await options.sendTx(account);
    submittedHash = tx.hash;
    const txUrl = getExplorerTxUrl(options.chainId, tx.hash);
    toast.update({
      kind: "pending",
      message: "Transaksi terkirim. Menunggu konfirmasi blok...",
      linkUrl: txUrl,
    });

    const receipt = await tx.wait().catch((error: unknown) => {
      if (isError(error, "TRANSACTION_REPLACED") && error.reason === "repriced" && !error.cancelled) {
        return error.receipt;
      }
      throw error;
    });
    if (!receipt) throw new Error("Konfirmasi blok belum tersedia.");
    if (receipt.status !== 1) {
      toast.update({
        kind: "error",
        message: "Transaksi gagal di blockchain.",
        linkUrl: getExplorerTxUrl(options.chainId, receipt.hash),
      });
      return false;
    }

    toast.update({
      kind: "success",
      message: options.successMessage,
      linkUrl: getExplorerTxUrl(options.chainId, receipt.hash),
    });

    try {
      await options.onConfirmed?.(receipt);
    } catch {
      showToast({ kind: "info", message: "Transaksi sudah berhasil. Segarkan halaman untuk memperbarui data." });
    }
    return true;
  } catch (error: unknown) {
    console.error("[Fundora Tx Error]", error);
    const uncertain = submittedHash && !isError(error, "CALL_EXCEPTION") &&
      !isError(error, "TRANSACTION_REPLACED");
    toast.update({
      kind: uncertain ? "info" : "error",
      message: uncertain
        ? `Status transaksi belum diketahui. Periksa aktivitas wallet sebelum mengirim ulang. Hash ${submittedHash}`
        : mapWeb3Error(error, "tx"),
      linkUrl: submittedHash ? getExplorerTxUrl(options.chainId, submittedHash) : null,
    });
    return false;
  } finally {
    setTxBusy(false);
    syncTxActionButtons(false);
    if (triggerBtn.isConnected) {
      triggerBtn.textContent = originalLabel;
    }
  }
}
