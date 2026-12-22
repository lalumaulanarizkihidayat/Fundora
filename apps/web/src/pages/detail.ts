import { MaxUint256 } from "ethers";
import { createCampaignCover } from "../components/campaignCard";
import { showConfirmModal } from "../components/modal";
import { showToast } from "../components/toast";
import {
  getState,
  isWrongNetwork,
  refreshCampaigns,
  type AppState,
} from "../state/store";
import { CampaignStatus, type Campaign, type DonationRecord } from "../types/fundora";
import {
  calculateProgressPercent,
  copyToClipboard,
  formatCampaignTimeLabel,
  formatDateTime,
  formatEth,
  getStatusMeta,
  shortAddress,
} from "../utils/format";
import { validateDonationAmount } from "../utils/validators";
import { getExplorerAddressUrl, getExplorerTxUrl } from "../web3/config";
import {
  fetchCampaignById,
  fetchCampaignDonationHistory,
  fetchDonationOf,
  sendCancelCampaignTx,
  sendDonateTx,
  sendRefundTx,
  sendWithdrawTx,
} from "../web3/contract";
import { mapWeb3Error } from "../web3/errors";
import { runContractTransaction } from "../web3/tx";

export interface DetailPageHandlers {
  onConnect: () => Promise<void>;
}

export function renderDetailPage(
  campaignIdParam: string,
  _initialState: Readonly<AppState>,
  handlers: DetailPageHandlers,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "container fade-in";

  const topbar = document.createElement("div");
  topbar.className = "detail-topbar";

  const backLink = document.createElement("a");
  backLink.href = "#/";
  backLink.className = "back-link";
  backLink.textContent = "← Kembali ke Daftar Kampanye";

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "btn btn-secondary btn-sm";
  refreshBtn.textContent = "Segarkan Status";

  topbar.append(backLink, refreshBtn);
  container.appendChild(topbar);

  let parsedId: bigint;
  try {
    if (!/^\d+$/.test(campaignIdParam)) {
      throw new Error("Invalid id");
    }
    parsedId = BigInt(campaignIdParam);
    if (parsedId <= 0n || parsedId > MaxUint256) {
      throw new Error("Invalid id");
    }
  } catch {
    refreshBtn.hidden = true;
    container.appendChild(createNotFoundCard());
    return container;
  }

  const contentSlot = document.createElement("div");
  container.appendChild(contentSlot);

  let requestSeq = 0;

  const loadAndRender = async (): Promise<void> => {
    const seq = ++requestSeq;
    const currentState = getState();
    const targetChainId = currentState.activeChainId;
    const targetAccount = currentState.account;

    refreshBtn.disabled = true;
    refreshBtn.textContent = "Menyegarkan...";
    contentSlot.replaceChildren(createLoadingCard());

    try {
      const [{ campaign, chainTimestamp }, historyOutcome, myDonation] = await Promise.all([
        fetchCampaignById(targetChainId, parsedId),
        fetchCampaignDonationHistory(targetChainId, parsedId)
          .then((records) => ({ records, error: null as string | null }))
          .catch((err: unknown) => ({
            records: [] as DonationRecord[],
            error: mapWeb3Error(err, "read"),
          })),
        targetAccount
          ? fetchDonationOf(targetChainId, parsedId, targetAccount).catch(() => null)
          : Promise.resolve(0n),
      ]);

      // Ignore stale responses if the user navigated away or triggered a newer reload
      if (!container.isConnected || seq !== requestSeq) {
        return;
      }

      document.title = `${campaign.title} — Fundora`;

      contentSlot.replaceChildren(
        buildDetailView(
          campaign,
          chainTimestamp,
          Date.now(),
          historyOutcome.records,
          historyOutcome.error,
          myDonation,
          getState(),
          handlers,
          contentSlot,
          loadAndRender,
        ),
      );
    } catch (error: unknown) {
      if (!container.isConnected || seq !== requestSeq) {
        return;
      }
      const msg = mapWeb3Error(error, "read");
      if (msg.includes("tidak ditemukan")) {
        contentSlot.replaceChildren(createNotFoundCard());
        return;
      }

      const errCard = document.createElement("div");
      errCard.className = "state-card";
      const errTitle = document.createElement("h3");
      errTitle.className = "state-title";
      errTitle.textContent = "Gagal Memuat Detail Kampanye";
      const errDesc = document.createElement("p");
      errDesc.className = "state-desc";
      errDesc.textContent = msg;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn btn-primary";
      retry.textContent = "Muat Ulang";
      retry.addEventListener("click", () => {
        void loadAndRender();
      });
      errCard.append(errTitle, errDesc, retry);
      contentSlot.replaceChildren(errCard);
    } finally {
      if (container.isConnected && seq === requestSeq) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = "Segarkan Status";
      }
    }
  };

  refreshBtn.addEventListener("click", () => {
    void refreshCampaigns().then(() => {
      if (contentSlot.isConnected) {
        void loadAndRender();
      }
    });
  });

  void loadAndRender();
  return container;
}

function buildDetailView(
  campaign: Campaign,
  chainTimestamp: number,
  fetchedAtMs: number,
  history: DonationRecord[],
  historyError: string | null,
  myDonation: bigint | null,
  state: Readonly<AppState>,
  handlers: DetailPageHandlers,
  contentSlot: HTMLElement,
  onReloadDetail: () => Promise<void>,
): HTMLElement {
  const layout = document.createElement("div");
  layout.className = "detail-layout";

  const statusMeta = getStatusMeta(campaign.status);
  const progress = calculateProgressPercent(campaign.totalRaised, campaign.goal);
  const clampedWidth = Math.min(100, Math.max(0, progress));
  const isCreator = Boolean(
    state.account && state.account.toLowerCase() === campaign.creator.toLowerCase(),
  );
  const wrongNetwork = isWrongNetwork(state);

  const afterTxConfirmed = async (): Promise<void> => {
    await refreshCampaigns();
    // Only reload locally if refreshCampaigns did not already remount this page
    if (contentSlot.isConnected) {
      await onReloadDetail();
    }
  };

  // ================= LEFT COLUMN =================
  const leftCol = document.createElement("div");

  const mainCard = document.createElement("article");
  mainCard.className = "surface-card";

  const cover = createCampaignCover(campaign, "detail-cover");

  const title = document.createElement("h1");
  title.className = "detail-title";
  title.textContent = campaign.title;

  const description = document.createElement("p");
  description.className = "detail-description";
  description.textContent = campaign.description;

  const infoGrid = document.createElement("div");
  infoGrid.className = "info-grid";

  // Creator box
  const creatorBox = document.createElement("div");
  const creatorLabel = document.createElement("div");
  creatorLabel.className = "info-label";
  creatorLabel.textContent = "Pembuat Kampanye (Creator)";
  const creatorVal = document.createElement("div");
  creatorVal.className = "info-value mono";

  const creatorExplorer = getExplorerAddressUrl(state.activeChainId, campaign.creator);
  if (creatorExplorer) {
    const a = document.createElement("a");
    a.href = creatorExplorer;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "explorer-link";
    a.textContent = `${shortAddress(campaign.creator)} ↗`;
    creatorVal.appendChild(a);
  } else {
    const span = document.createElement("span");
    span.textContent = shortAddress(campaign.creator);
    creatorVal.appendChild(span);
  }

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "btn btn-ghost btn-sm";
  copyBtn.style.padding = "2px 6px";
  copyBtn.textContent = "Salin";
  copyBtn.addEventListener("click", () => {
    void copyToClipboard(campaign.creator).then((ok) => {
      showToast({
        kind: ok ? "info" : "error",
        message: ok ? "Alamat creator disalin." : "Gagal menyalin alamat.",
        durationMs: 2200,
      });
    });
  });
  creatorVal.appendChild(copyBtn);
  creatorBox.append(creatorLabel, creatorVal);

  const deadlineBox = createInfoCell("Batas Waktu (Deadline)", formatDateTime(campaign.deadline));
  const idBox = createInfoCell("ID Kampanye On-Chain", `#${campaign.id.toString()}`, true);
  const balanceBox = createInfoCell(
    "Saldo Ditahan Kontrak",
    `${formatEth(campaign.balance)} ETH`,
    true,
  );

  infoGrid.append(creatorBox, deadlineBox, idBox, balanceBox);
  mainCard.append(cover, title, description, infoGrid);

  // Donation History Card
  const historyCard = document.createElement("section");
  historyCard.className = "surface-card";

  const historyTitle = document.createElement("h2");
  historyTitle.className = "section-title";
  historyTitle.style.fontSize = "1.12rem";
  historyTitle.style.marginBottom = "14px";
  historyTitle.textContent = historyError
    ? "Riwayat Donasi On-Chain"
    : `Riwayat Donasi On-Chain (${history.length})`;
  historyCard.appendChild(historyTitle);

  if (historyError) {
    const errBox = document.createElement("div");
    errBox.className = "notice-box is-danger";
    const errP = document.createElement("div");
    errP.textContent = `Gagal memuat log event donasi dari RPC: ${historyError}`;
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn-secondary btn-sm";
    retryBtn.style.marginTop = "10px";
    retryBtn.textContent = "Muat Ulang Log";
    retryBtn.addEventListener("click", () => {
      void onReloadDetail();
    });
    errBox.append(errP, retryBtn);
    historyCard.appendChild(errBox);
  } else if (history.length === 0) {
    const emptyMsg = document.createElement("p");
    emptyMsg.style.margin = "0";
    emptyMsg.style.color = "var(--text-muted)";
    emptyMsg.style.fontSize = "0.9rem";
    emptyMsg.textContent = "Belum ada donasi pada kampanye ini.";
    historyCard.appendChild(emptyMsg);
  } else {
    const list = document.createElement("div");
    list.className = "donation-list";

    for (const item of history) {
      const row = document.createElement("div");
      row.className = "donation-row";

      const meta = document.createElement("div");
      meta.className = "donation-meta";

      const donorRow = document.createElement("div");
      donorRow.className = "donor-row";

      const donorAddrUrl = getExplorerAddressUrl(state.activeChainId, item.donor);
      if (donorAddrUrl) {
        const donorLink = document.createElement("a");
        donorLink.href = donorAddrUrl;
        donorLink.target = "_blank";
        donorLink.rel = "noopener noreferrer";
        donorLink.className = "mono explorer-link";
        donorLink.style.fontWeight = "600";
        donorLink.textContent = shortAddress(item.donor);
        donorRow.appendChild(donorLink);
      } else {
        const donorEl = document.createElement("span");
        donorEl.className = "mono";
        donorEl.style.fontWeight = "600";
        donorEl.textContent = shortAddress(item.donor);
        donorRow.appendChild(donorEl);
      }

      if (state.account && item.donor.toLowerCase() === state.account.toLowerCase()) {
        const selfTag = document.createElement("span");
        selfTag.className = "inline-tag is-self";
        selfTag.textContent = "Anda";
        donorRow.appendChild(selfTag);
      }
      if (item.donor.toLowerCase() === campaign.creator.toLowerCase()) {
        const creatorTag = document.createElement("span");
        creatorTag.className = "inline-tag";
        creatorTag.textContent = "Creator";
        donorRow.appendChild(creatorTag);
      }

      const timeEl = document.createElement("span");
      timeEl.className = "donation-time";
      const timeLabel = item.timestamp
        ? `${formatDateTime(item.timestamp)} • Blok #${item.blockNumber}`
        : `Blok #${item.blockNumber}`;
      timeEl.textContent = timeLabel;

      const txUrl = getExplorerTxUrl(state.activeChainId, item.txHash);
      if (txUrl) {
        const txLink = document.createElement("a");
        txLink.href = txUrl;
        txLink.target = "_blank";
        txLink.rel = "noopener noreferrer";
        txLink.className = "explorer-link";
        txLink.style.fontSize = "0.78rem";
        txLink.textContent = "Lihat Tx di Etherscan ↗";
        meta.append(donorRow, timeEl, txLink);
      } else {
        const txRow = document.createElement("div");
        txRow.className = "tx-hash-row";
        const txSpan = document.createElement("span");
        txSpan.className = "donation-time mono";
        txSpan.textContent = `Tx: ${shortAddress(item.txHash)}`;
        const copyTxBtn = document.createElement("button");
        copyTxBtn.type = "button";
        copyTxBtn.className = "btn btn-ghost btn-sm";
        copyTxBtn.style.padding = "1px 6px";
        copyTxBtn.style.fontSize = "0.74rem";
        copyTxBtn.textContent = "Salin Tx";
        copyTxBtn.addEventListener("click", () => {
          void copyToClipboard(item.txHash).then((ok) => {
            showToast({
              kind: ok ? "info" : "error",
              message: ok ? "Hash transaksi disalin." : "Gagal menyalin hash.",
              durationMs: 2000,
            });
          });
        });
        txRow.append(txSpan, copyTxBtn);
        meta.append(donorRow, timeEl, txRow);
      }

      const amountEl = document.createElement("div");
      amountEl.className = "donation-amount mono";
      amountEl.textContent = `+${formatEth(item.amount)} ETH`;

      row.append(meta, amountEl);
      list.appendChild(row);
    }

    historyCard.appendChild(list);
  }

  leftCol.append(mainCard, historyCard);

  // ================= RIGHT COLUMN (STICKY) =================
  const rightCol = document.createElement("aside");
  rightCol.className = "sticky-sidebar";

  const summaryCard = document.createElement("div");
  summaryCard.className = "surface-card";

  const topRow = document.createElement("div");
  topRow.style.display = "flex";
  topRow.style.justifyContent = "space-between";
  topRow.style.alignItems = "center";
  topRow.style.marginBottom = "10px";

  const badge = document.createElement("span");
  badge.className = `status-badge ${statusMeta.className}`;
  badge.textContent = statusMeta.label;

  const countdown = document.createElement("span");
  countdown.style.fontSize = "0.84rem";
  countdown.style.color = "var(--text-muted)";
  countdown.style.fontWeight = "600";
  countdown.textContent = formatCampaignTimeLabel(
    campaign.status,
    campaign.deadline,
    chainTimestamp,
  );

  // Live countdown ticker for Active campaigns; auto-refreshes once when deadline elapses
  if (campaign.status === CampaignStatus.Active) {
    let expiryTriggered = false;
    const remainingInitial = Number(campaign.deadline) - chainTimestamp;
    const intervalMs = remainingInitial <= 3600 ? 1000 : 15_000;

    const timerId = window.setInterval(() => {
      if (!countdown.isConnected) {
        window.clearInterval(timerId);
        return;
      }
      const elapsedSec = Math.max(0, Math.floor((Date.now() - fetchedAtMs) / 1000));
      const estimatedNow = chainTimestamp + elapsedSec;
      countdown.textContent = formatCampaignTimeLabel(
        campaign.status,
        campaign.deadline,
        estimatedNow,
      );

      if (!expiryTriggered && estimatedNow >= Number(campaign.deadline)) {
        expiryTriggered = true;
        window.clearInterval(timerId);
        // Only auto-reload on live chains (Sepolia) that mine blocks automatically;
        // Hardhat Local only advances block.timestamp when a tx or time-travel mines a block.
        if (state.activeChainId !== 31337) {
          void onReloadDetail();
        }
      }
    }, intervalMs);
  }

  topRow.append(badge, countdown);

  const amountBig = document.createElement("div");
  amountBig.className = "funding-amount mono";
  amountBig.textContent = `${formatEth(campaign.totalRaised)} ETH`;

  const subGoal = document.createElement("div");
  subGoal.className = "funding-sub";
  const overfundedSuffix = campaign.totalRaised > campaign.goal ? " • Target terlampaui!" : "";
  subGoal.textContent = `terkumpul dari target ${formatEth(campaign.goal)} ETH (${progress}%)${overfundedSuffix}`;

  const track = document.createElement("div");
  track.className = "progress-track";
  track.style.marginBottom = "16px";
  const fill = document.createElement("div");
  fill.className = `progress-fill ${statusMeta.progressClass}`.trim();
  fill.style.width = `${clampedWidth}%`;
  track.appendChild(fill);

  summaryCard.append(topRow, amountBig, subGoal, track);

  // --- Donate Form (Active only) ---
  if (campaign.status === CampaignStatus.Active) {
    const form = document.createElement("form");

    const labelRow = document.createElement("div");
    labelRow.className = "form-label-row";

    const label = document.createElement("label");
    label.className = "form-label";
    label.htmlFor = "donate-amount-input";
    label.textContent = "Nominal Donasi (ETH)";
    labelRow.appendChild(label);

    if (state.account && !wrongNetwork) {
      const balHint = document.createElement("span");
      balHint.id = "donate-wallet-balance";
      balHint.className = "form-counter mono";
      if (state.walletBalanceWei !== null) {
        balHint.textContent = `Saldo: ${formatEth(state.walletBalanceWei)} ETH`;
      } else {
        balHint.hidden = true;
      }
      labelRow.appendChild(balHint);
    }

    const input = document.createElement("input");
    input.id = "donate-amount-input";
    input.type = "text";
    input.inputMode = "decimal";
    input.className = "input mono";
    input.placeholder = "0.05";
    input.value = "0.05";
    input.addEventListener("input", () => {
      errEl.hidden = true;
    });

    const errEl = document.createElement("div");
    errEl.className = "form-error";
    errEl.hidden = true;

    const quickRow = document.createElement("div");
    quickRow.className = "quick-amounts";
    for (const preset of ["0.01", "0.05", "0.1"]) {
      const qBtn = document.createElement("button");
      qBtn.type = "button";
      qBtn.className = "quick-btn mono";
      qBtn.textContent = `${preset} ETH`;
      qBtn.addEventListener("click", () => {
        input.value = preset;
        errEl.hidden = true;
      });
      quickRow.appendChild(qBtn);
    }

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.className = "btn btn-primary btn-lg btn-full";
    submitBtn.dataset.txAction = "true";
    submitBtn.dataset.allowDisconnected = "true";
    submitBtn.disabled = state.account ? state.txBusy || wrongNetwork : false;
    submitBtn.textContent = state.account
      ? "Donasi Sekarang"
      : state.hasMetaMask
        ? "Hubungkan MetaMask untuk Donasi"
        : "Pasang MetaMask untuk Donasi ↗";

    form.append(labelRow, input, errEl, quickRow, submitBtn);

    if (isCreator) {
      const selfNote = document.createElement("div");
      selfNote.className = "notice-box is-info";
      selfNote.style.marginTop = "12px";
      selfNote.textContent =
        "Anda adalah pembuat kampanye ini. Anda tetap diperbolehkan berdonasi jika diperlukan.";
      form.appendChild(selfNote);
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const liveState = getState();
      if (!liveState.account) {
        if (!liveState.hasMetaMask) {
          window.open("https://metamask.io/download/", "_blank", "noopener,noreferrer");
          return;
        }
        void handlers.onConnect();
        return;
      }
      if (isWrongNetwork(liveState)) {
        showToast({
          kind: "error",
          message: "Pindah ke jaringan yang didukung terlebih dahulu.",
        });
        return;
      }

      const validation = validateDonationAmount(input.value);
      if (!validation.valid || validation.data === undefined) {
        errEl.textContent = validation.errors.amount ?? "Nominal tidak valid.";
        errEl.hidden = false;
        return;
      }
      errEl.hidden = true;

      const donationWei = validation.data;
      void runContractTransaction({
        chainId: state.activeChainId,
        account: state.account,
        awaitingMessage: "Menunggu konfirmasi donasi di MetaMask...",
        successMessage: "Donasi berhasil tercatat di blockchain!",
        triggerBtn: submitBtn,
        sendTx: (account) => sendDonateTx(state.activeChainId, account, campaign.id, donationWei),
        onConfirmed: afterTxConfirmed,
      });
    });

    summaryCard.appendChild(form);
  } else {
    const closedBox = document.createElement("div");
    closedBox.className = "notice-box";
    closedBox.textContent =
      campaign.status === CampaignStatus.Withdrawn
        ? "Kampanye ini telah berhasil mencapai target dan dananya sudah dicairkan kepada pembuat kampanye."
        : campaign.status === CampaignStatus.Successful
          ? "Target kampanye tercapai! Menunggu pembuat kampanye mencairkan dana."
          : "Kampanye tidak lagi menerima donasi. Donor yang berkontribusi dapat mengklaim refund 100%.";
    summaryCard.appendChild(closedBox);

    if (
      !state.account &&
      (campaign.status === CampaignStatus.Failed || campaign.status === CampaignStatus.Cancelled)
    ) {
      if (state.hasMetaMask) {
        const checkRefundBtn = document.createElement("button");
        checkRefundBtn.type = "button";
        checkRefundBtn.className = "btn btn-primary btn-full";
        checkRefundBtn.style.marginTop = "12px";
        checkRefundBtn.textContent = "Hubungkan MetaMask untuk Cek Refund";
        checkRefundBtn.addEventListener("click", () => {
          void handlers.onConnect();
        });
        summaryCard.appendChild(checkRefundBtn);
      } else {
        const installLink = document.createElement("a");
        installLink.href = "https://metamask.io/download/";
        installLink.target = "_blank";
        installLink.rel = "noopener noreferrer";
        installLink.className = "btn btn-secondary btn-full";
        installLink.style.marginTop = "12px";
        installLink.textContent = "Pasang MetaMask untuk Cek Refund ↗";
        summaryCard.appendChild(installLink);
      }
    }
  }

  // Trust notice
  const trustBox = document.createElement("div");
  trustBox.className = "notice-box is-success";
  trustBox.style.marginTop = "14px";
  trustBox.textContent =
    "Dana dikelola smart contract. Jika target tidak tercapai atau dibatalkan, Anda dapat refund mandiri.";
  summaryCard.appendChild(trustBox);

  rightCol.appendChild(summaryCard);

  // --- Donor Actions Card ---
  const userDonatedHistorically = Boolean(
    state.account &&
      history.some((rec) => rec.donor.toLowerCase() === state.account!.toLowerCase()),
  );
  const isRefundableStatus =
    campaign.status === CampaignStatus.Failed || campaign.status === CampaignStatus.Cancelled;

  if (state.account && myDonation === null) {
    const error = document.createElement("p");
    error.className = "notice-box is-danger";
    error.textContent = "Saldo donasi Anda belum dapat dibaca. Klik Segarkan Status untuk memeriksa hak refund.";
    rightCol.appendChild(error);
  } else if (state.account && myDonation !== null && myDonation > 0n) {
    const donorCard = document.createElement("div");
    donorCard.className = "surface-card";

    const dTitle = document.createElement("h3");
    dTitle.style.margin = "0 0 8px";
    dTitle.style.fontSize = "1rem";
    dTitle.textContent = "Kontribusi Anda";

    const dAmt = document.createElement("p");
    dAmt.className = "mono";
    dAmt.style.margin = "0 0 12px";
    dAmt.style.fontSize = "1.2rem";
    dAmt.style.fontWeight = "700";
    dAmt.textContent = `${formatEth(myDonation)} ETH`;

    donorCard.append(dTitle, dAmt);

    if (isRefundableStatus) {
      const refundBtn = document.createElement("button");
      refundBtn.type = "button";
      refundBtn.className = "btn btn-primary btn-full";
      refundBtn.dataset.txAction = "true";
      refundBtn.disabled = state.txBusy || wrongNetwork;
      refundBtn.textContent = `Klaim Refund (${formatEth(myDonation)} ETH)`;
      refundBtn.addEventListener("click", () => {
        void runContractTransaction({
          chainId: state.activeChainId,
          account: state.account,
          awaitingMessage: "Menunggu konfirmasi refund di MetaMask...",
          successMessage: "Refund berhasil dikirim ke wallet Anda!",
          triggerBtn: refundBtn,
          sendTx: (account) => sendRefundTx(state.activeChainId, account, campaign.id),
          onConfirmed: afterTxConfirmed,
        });
      });
      donorCard.appendChild(refundBtn);
    }

    rightCol.appendChild(donorCard);
  } else if (state.account && isRefundableStatus && userDonatedHistorically) {
    const refundedCard = document.createElement("div");
    refundedCard.className = "surface-card";
    const rTitle = document.createElement("h3");
    rTitle.style.margin = "0 0 8px";
    rTitle.style.fontSize = "1rem";
    rTitle.textContent = "Status Refund Anda";
    const rNote = document.createElement("div");
    rNote.className = "notice-box is-success";
    rNote.textContent = "Seluruh donasi Anda pada kampanye ini sudah berhasil di-refund.";
    refundedCard.append(rTitle, rNote);
    rightCol.appendChild(refundedCard);
  }

  // --- Creator Actions Card ---
  if (
    isCreator &&
    (campaign.status === CampaignStatus.Active || campaign.status === CampaignStatus.Successful)
  ) {
    const creatorCard = document.createElement("div");
    creatorCard.className = "surface-card";

    const cTitle = document.createElement("h3");
    cTitle.style.margin = "0 0 12px";
    cTitle.style.fontSize = "1rem";
    cTitle.textContent = "Aksi Pembuat Kampanye";
    creatorCard.appendChild(cTitle);

    if (campaign.status === CampaignStatus.Successful) {
      const withdrawBtn = document.createElement("button");
      withdrawBtn.type = "button";
      withdrawBtn.className = "btn btn-primary btn-full";
      withdrawBtn.dataset.txAction = "true";
      withdrawBtn.disabled = state.txBusy || wrongNetwork;
      withdrawBtn.textContent = `Cairkan Dana (${formatEth(campaign.balance)} ETH)`;
      withdrawBtn.addEventListener("click", () => {
        void runContractTransaction({
          chainId: state.activeChainId,
          account: state.account,
          awaitingMessage: "Menunggu konfirmasi pencairan dana di MetaMask...",
          successMessage: "Dana berhasil dicairkan ke wallet Anda!",
          triggerBtn: withdrawBtn,
          sendTx: (account) => sendWithdrawTx(state.activeChainId, account, campaign.id),
          onConfirmed: afterTxConfirmed,
        });
      });
      creatorCard.appendChild(withdrawBtn);
    }

    if (campaign.status === CampaignStatus.Active) {
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-danger-outline btn-full";
      cancelBtn.dataset.txAction = "true";
      cancelBtn.disabled = state.txBusy || wrongNetwork;
      cancelBtn.textContent = "Batalkan Kampanye";
      cancelBtn.addEventListener("click", () => {
        if (getState().txBusy) {
          return;
        }
        const extraWarning =
          campaign.totalRaised >= campaign.goal
            ? " Target dana sebenarnya sudah tercapai, namun jika dibatalkan dana TIDAK dapat dicairkan dan seluruh donor berhak menarik refund."
            : " Kampanye akan berhenti menerima donasi dan seluruh donor berhak melakukan refund 100%.";

        void showConfirmModal({
          title: "Batalkan Kampanye Ini?",
          message: `Tindakan ini permanen di blockchain.${extraWarning}`,
          confirmLabel: "Ya, Batalkan Kampanye",
          cancelLabel: "Kembali",
          danger: true,
        }).then((confirmed) => {
          if (!confirmed) {
            return;
          }
          void runContractTransaction({
            chainId: state.activeChainId,
            account: state.account,
            awaitingMessage: "Menunggu konfirmasi pembatalan di MetaMask...",
            successMessage: "Kampanye berhasil dibatalkan. Donor kini dapat mengklaim refund.",
            triggerBtn: cancelBtn,
            sendTx: (account) => sendCancelCampaignTx(state.activeChainId, account, campaign.id),
            onConfirmed: afterTxConfirmed,
          });
        });
      });
      creatorCard.appendChild(cancelBtn);
    }

    rightCol.appendChild(creatorCard);
  }

  layout.append(leftCol, rightCol);
  return layout;
}

function createInfoCell(label: string, value: string, mono = false): HTMLElement {
  const cell = document.createElement("div");
  const l = document.createElement("div");
  l.className = "info-label";
  l.textContent = label;
  const v = document.createElement("div");
  v.className = `info-value${mono ? " mono" : ""}`;
  v.textContent = value;
  cell.append(l, v);
  return cell;
}

function createLoadingCard(): HTMLElement {
  const card = document.createElement("div");
  card.className = "surface-card";
  const box = document.createElement("div");
  box.className = "skeleton-box";
  box.style.height = "260px";
  card.appendChild(box);
  return card;
}

function createNotFoundCard(): HTMLElement {
  const card = document.createElement("div");
  card.className = "state-card";
  const t = document.createElement("h2");
  t.className = "state-title";
  t.textContent = "Kampanye Tidak Ditemukan";
  const d = document.createElement("p");
  d.className = "state-desc";
  d.textContent =
    "ID kampanye yang Anda cari belum terdaftar di smart contract pada jaringan ini.";
  const link = document.createElement("a");
  link.href = "#/";
  link.className = "btn btn-primary";
  link.textContent = "Kembali ke Beranda";
  card.append(t, d, link);
  return card;
}
