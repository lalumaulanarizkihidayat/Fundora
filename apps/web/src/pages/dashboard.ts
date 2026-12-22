import { showConfirmModal } from "../components/modal";
import {
  getEstimatedChainNow,
  getState,
  isWrongNetwork,
  refreshCampaigns,
  type AppState,
} from "../state/store";
import { CampaignStatus } from "../types/fundora";
import {
  calculateProgressPercent,
  formatCampaignTimeLabel,
  formatEth,
  getStatusMeta,
  shortAddress,
} from "../utils/format";
import { getNetworkConfig } from "../web3/config";
import {
  fetchUserDonationsSummary,
  sendCancelCampaignTx,
  sendRefundTx,
  sendWithdrawTx,
  type UserDonationSummary,
} from "../web3/contract";
import { mapWeb3Error } from "../web3/errors";
import { runContractTransaction } from "../web3/tx";

export interface DashboardHandlers {
  onConnect: () => Promise<void>;
}

let activeTab: "created" | "donated" = "created";

export function renderDashboardPage(
  state: Readonly<AppState>,
  handlers: DashboardHandlers,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "container fade-in";

  const headRow = document.createElement("div");
  headRow.className = "section-header";
  headRow.style.marginBottom = "18px";

  const titleWrap = document.createElement("div");
  const heading = document.createElement("h1");
  heading.className = "section-title";
  heading.style.fontSize = "1.6rem";
  heading.style.marginBottom = "6px";
  heading.textContent = "Dashboard Aktivitas Saya";

  const activeNetName = getNetworkConfig(state.activeChainId)?.name ?? `Chain #${state.activeChainId}`;
  const wrongNetNote = isWrongNetwork(state)
    ? " (mode baca saja — pindah jaringan untuk bertransaksi)"
    : "";
  const sub = document.createElement("p");
  sub.style.margin = "0";
  sub.style.color = "var(--text-secondary)";
  sub.textContent = state.account
    ? `Ringkasan kampanye dan donasi untuk wallet ${shortAddress(state.account)} di jaringan ${activeNetName}${wrongNetNote}.`
    : "Pantau kampanye yang Anda buat dan donasi Anda di blockchain.";
  titleWrap.append(heading, sub);
  headRow.appendChild(titleWrap);

  if (state.account) {
    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "btn btn-secondary btn-sm";
    refreshBtn.textContent = state.campaignsLoading ? "Memuat..." : "Segarkan Data";
    refreshBtn.disabled = state.campaignsLoading;
    refreshBtn.addEventListener("click", () => {
      void refreshCampaigns();
    });
    headRow.appendChild(refreshBtn);
  }

  container.appendChild(headRow);

  if (!state.account) {
    const empty = document.createElement("div");
    empty.className = "state-card";
    const t = document.createElement("h2");
    t.className = "state-title";
    t.textContent = state.hasMetaMask
      ? "Wallet Belum Terhubung"
      : "MetaMask Belum Terpasang";
    const d = document.createElement("p");
    d.className = "state-desc";
    d.textContent =
      "Hubungkan MetaMask untuk melihat daftar kampanye buatan Anda serta status refund donasi Anda.";
    if (state.hasMetaMask) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary";
      btn.textContent = "Hubungkan MetaMask";
      btn.addEventListener("click", () => {
        void handlers.onConnect();
      });
      empty.append(t, d, btn);
    } else {
      const link = document.createElement("a");
      link.href = "https://metamask.io/download/";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "btn btn-primary";
      link.textContent = "Pasang MetaMask ↗";
      empty.append(t, d, link);
    }
    container.appendChild(empty);
    return container;
  }

  // Wait for initial campaign fetch before rendering empty states or querying user donations
  if (state.campaignsLoading && state.campaigns.length === 0) {
    const loadingCard = document.createElement("div");
    loadingCard.className = "surface-card";
    const skel = document.createElement("div");
    skel.className = "skeleton-box";
    skel.style.height = "160px";
    loadingCard.appendChild(skel);
    container.appendChild(loadingCard);
    return container;
  }

  // Handle RPC error explicitly instead of showing misleading empty lists
  if (state.campaignsError && state.campaigns.length === 0) {
    const errCard = document.createElement("div");
    errCard.className = "state-card";
    const t = document.createElement("h2");
    t.className = "state-title";
    t.textContent = "Gagal Memuat Data Blockchain";
    const d = document.createElement("p");
    d.className = "state-desc";
    d.textContent = state.campaignsError;
    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn btn-primary";
    retryBtn.textContent = "Coba Lagi";
    retryBtn.addEventListener("click", () => {
      void refreshCampaigns();
    });
    errCard.append(t, d, retryBtn);
    container.appendChild(errCard);
    return container;
  }

  const userAddress = state.account;
  const myCampaigns = state.campaigns.filter(
    (c) => c.creator.toLowerCase() === userAddress.toLowerCase(),
  );
  const withdrawableWei = myCampaigns
    .filter((c) => c.status === CampaignStatus.Successful)
    .reduce((acc, c) => acc + c.balance, 0n);

  // Summary Strip
  const summaryGrid = document.createElement("div");
  summaryGrid.className = "dashboard-summary-grid";

  const createdMetric = createDashboardMetric("Kampanye Dibuat", String(myCampaigns.length));
  const withdrawableMetric = createDashboardMetric(
    "Siap Dicairkan (Withdraw)",
    `${formatEth(withdrawableWei)} ETH`,
    true,
  );
  const refundableMetric = createDashboardMetric("Hak Refund Tersedia", "Memuat...", true);

  summaryGrid.append(createdMetric.card, withdrawableMetric.card, refundableMetric.card);
  container.appendChild(summaryGrid);

  // Tabs with proper ARIA attributes
  const tabsBar = document.createElement("div");
  tabsBar.className = "tabs-bar";
  tabsBar.setAttribute("role", "tablist");
  tabsBar.setAttribute("aria-label", "Kategori aktivitas saya");

  const createdTabBtn = document.createElement("button");
  createdTabBtn.id = "tab-created";
  createdTabBtn.type = "button";
  createdTabBtn.setAttribute("role", "tab");
  createdTabBtn.setAttribute("aria-controls", "dashboard-tabpanel");
  createdTabBtn.textContent = `Kampanye Saya (${myCampaigns.length})`;

  const donatedTabBtn = document.createElement("button");
  donatedTabBtn.id = "tab-donated";
  donatedTabBtn.type = "button";
  donatedTabBtn.setAttribute("role", "tab");
  donatedTabBtn.setAttribute("aria-controls", "dashboard-tabpanel");
  donatedTabBtn.textContent = "Donasi Saya";

  const contentSlot = document.createElement("div");
  contentSlot.id = "dashboard-tabpanel";
  contentSlot.setAttribute("role", "tabpanel");

  let donationsLoaded = false;
  let donationsList: UserDonationSummary[] = [];
  let donationsError: string | null = null;
  let logsDegraded = false;
  let donationsReqSeq = 0;

  const updateTabUi = (): void => {
    const isCreated = activeTab === "created";
    createdTabBtn.className = `tab-btn${isCreated ? " is-active" : ""}`;
    createdTabBtn.setAttribute("aria-selected", String(isCreated));
    donatedTabBtn.className = `tab-btn${!isCreated ? " is-active" : ""}`;
    donatedTabBtn.setAttribute("aria-selected", String(!isCreated));
    contentSlot.setAttribute("aria-labelledby", isCreated ? "tab-created" : "tab-donated");
  };

  const loadDonations = (): void => {
    const seq = ++donationsReqSeq;
    donationsLoaded = false;
    donationsError = null;
    refundableMetric.valueEl.textContent = "Memuat...";
    if (activeTab === "donated") {
      renderDonatedList();
    }

    void fetchUserDonationsSummary(state.activeChainId, userAddress, state.campaigns)
      .then((result) => {
        if (!container.isConnected || seq !== donationsReqSeq) {
          return;
        }
        donationsList = result.items;
        logsDegraded = result.logsDegraded;
        donationsLoaded = true;
        donatedTabBtn.textContent = `Donasi Saya (${result.items.length})`;

        const totalRefundable = result.items
          .filter(
            (e) =>
              e.refundableBalance > 0n &&
              (e.campaign.status === CampaignStatus.Failed ||
                e.campaign.status === CampaignStatus.Cancelled),
          )
          .reduce((acc, e) => acc + e.refundableBalance, 0n);
        refundableMetric.valueEl.textContent = `${formatEth(totalRefundable)} ETH`;

        if (activeTab === "donated") {
          renderDonatedList();
        }
      })
      .catch((error: unknown) => {
        if (!container.isConnected || seq !== donationsReqSeq) {
          return;
        }
        donationsError = mapWeb3Error(error, "read");
        donationsLoaded = true;
        refundableMetric.valueEl.textContent = "—";
        if (activeTab === "donated") {
          renderDonatedList();
        }
      });
  };

  const renderCreatedList = (): void => {
    contentSlot.replaceChildren();
    if (myCampaigns.length === 0) {
      const card = document.createElement("div");
      card.className = "state-card";
      const t = document.createElement("h3");
      t.className = "state-title";
      t.textContent = "Belum Ada Kampanye Buatan Anda";
      const d = document.createElement("p");
      d.className = "state-desc";
      d.textContent = "Mulai galang dana transparan pertama Anda di smart contract Fundora.";
      const link = document.createElement("a");
      link.href = "#/create";
      link.className = "btn btn-primary";
      link.textContent = "+ Buat Kampanye";
      card.append(t, d, link);
      contentSlot.appendChild(card);
      return;
    }

    const liveState = getState();
    const wrongNetwork = isWrongNetwork(liveState);
    const nowSec = getEstimatedChainNow(liveState);
    const list = document.createElement("div");
    list.className = "dashboard-list";

    for (const c of myCampaigns) {
      const item = document.createElement("div");
      item.className = "dashboard-item";

      const info = document.createElement("div");
      info.className = "dashboard-item-info";

      const head = document.createElement("div");
      head.style.display = "flex";
      head.style.alignItems = "center";
      head.style.gap = "10px";
      head.style.flexWrap = "wrap";

      const statusMeta = getStatusMeta(c.status);
      const badge = document.createElement("span");
      badge.className = `status-badge ${statusMeta.className}`;
      badge.textContent = statusMeta.label;

      const titleLink = document.createElement("a");
      titleLink.href = `#/campaign/${c.id.toString()}`;
      titleLink.style.fontWeight = "700";
      titleLink.textContent = c.title;

      head.append(badge, titleLink);

      const meta = document.createElement("div");
      meta.className = "mono";
      meta.style.fontSize = "0.84rem";
      meta.style.color = "var(--text-secondary)";
      const pct = calculateProgressPercent(c.totalRaised, c.goal);
      meta.textContent = `Terkumpul ${formatEth(c.totalRaised)} / ${formatEth(c.goal)} ETH (${pct}%) • ${formatCampaignTimeLabel(c.status, c.deadline, nowSec)}`;

      info.append(head, meta);

      const actions = document.createElement("div");
      actions.className = "dashboard-item-actions";

      const detailBtn = document.createElement("a");
      detailBtn.href = `#/campaign/${c.id.toString()}`;
      detailBtn.className = "btn btn-secondary btn-sm";
      detailBtn.textContent = "Detail";
      actions.appendChild(detailBtn);

      if (c.status === CampaignStatus.Successful) {
        const withdrawBtn = document.createElement("button");
        withdrawBtn.type = "button";
        withdrawBtn.className = "btn btn-primary btn-sm";
        withdrawBtn.dataset.txAction = "true";
        withdrawBtn.disabled = liveState.txBusy || wrongNetwork;
        withdrawBtn.textContent = `Withdraw (${formatEth(c.balance)} ETH)`;
        withdrawBtn.addEventListener("click", () => {
          void runContractTransaction({
            chainId: state.activeChainId,
            account: state.account,
            awaitingMessage: "Menunggu konfirmasi withdraw di MetaMask...",
            successMessage: "Dana berhasil dicairkan!",
            triggerBtn: withdrawBtn,
            sendTx: (account) => sendWithdrawTx(state.activeChainId, account, c.id),
            onConfirmed: () => refreshCampaigns(),
          });
        });
        actions.appendChild(withdrawBtn);
      }

      if (c.status === CampaignStatus.Active) {
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn btn-danger-outline btn-sm";
        cancelBtn.dataset.txAction = "true";
        cancelBtn.disabled = liveState.txBusy || wrongNetwork;
        cancelBtn.textContent = "Batalkan";
        cancelBtn.addEventListener("click", () => {
          if (getState().txBusy) {
            return;
          }
          const extraWarning =
            c.totalRaised >= c.goal
              ? " Target dana sebenarnya sudah tercapai, namun jika dibatalkan dana TIDAK dapat dicairkan dan seluruh donor berhak menarik refund."
              : " Seluruh donor pada kampanye ini akan berhak menarik kembali 100% donasinya.";

          void showConfirmModal({
            title: `Batalkan "${c.title}"?`,
            message: `Pembatalan bersifat permanen di blockchain.${extraWarning}`,
            confirmLabel: "Ya, Batalkan",
            cancelLabel: "Tutup",
            danger: true,
          }).then((ok) => {
            if (!ok) {
              return;
            }
            void runContractTransaction({
              chainId: state.activeChainId,
              account: state.account,
              awaitingMessage: "Menunggu konfirmasi pembatalan di MetaMask...",
              successMessage: "Kampanye berhasil dibatalkan.",
              triggerBtn: cancelBtn,
              sendTx: (account) => sendCancelCampaignTx(state.activeChainId, account, c.id),
              onConfirmed: () => refreshCampaigns(),
            });
          });
        });
        actions.appendChild(cancelBtn);
      }

      item.append(info, actions);
      list.appendChild(item);
    }

    contentSlot.appendChild(list);
  };

  const renderDonatedList = (): void => {
    contentSlot.replaceChildren();
    if (!donationsLoaded) {
      const loading = document.createElement("div");
      loading.className = "surface-card";
      loading.textContent = "Memuat riwayat donasi Anda dari blockchain...";
      contentSlot.appendChild(loading);
      return;
    }

    if (donationsError) {
      const errCard = document.createElement("div");
      errCard.className = "state-card";
      const t = document.createElement("h3");
      t.className = "state-title";
      t.textContent = "Gagal Memuat Donasi Anda";
      const d = document.createElement("p");
      d.className = "state-desc";
      d.textContent = donationsError;
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn btn-primary";
      retryBtn.textContent = "Coba Lagi";
      retryBtn.addEventListener("click", loadDonations);
      errCard.append(t, d, retryBtn);
      contentSlot.appendChild(errCard);
      return;
    }

    if (logsDegraded) {
      const note = document.createElement("div");
      note.className = "notice-box is-info";
      note.style.marginBottom = "14px";
      note.textContent =
        "Log historis RPC sedang dibatasi; menampilkan saldo donasi aktif langsung dari state smart contract (semua hak refund tetap tersedia).";
      contentSlot.appendChild(note);
    }

    if (donationsList.length === 0) {
      const card = document.createElement("div");
      card.className = "state-card";
      const t = document.createElement("h3");
      t.className = "state-title";
      t.textContent = "Belum Ada Riwayat Donasi";
      const d = document.createElement("p");
      d.className = "state-desc";
      d.textContent = "Jelajahi kampanye aktif dan dukung inisiatif yang Anda percaya.";
      const link = document.createElement("a");
      link.href = "#/";
      link.className = "btn btn-primary";
      link.textContent = "Jelajahi Kampanye";
      card.append(t, d, link);
      contentSlot.appendChild(card);
      return;
    }

    const liveState = getState();
    const wrongNetwork = isWrongNetwork(liveState);
    const list = document.createElement("div");
    list.className = "dashboard-list";

    for (const entry of donationsList) {
      const c = entry.campaign;
      const item = document.createElement("div");
      item.className = "dashboard-item";

      const info = document.createElement("div");
      info.className = "dashboard-item-info";

      const head = document.createElement("div");
      head.style.display = "flex";
      head.style.alignItems = "center";
      head.style.gap = "10px";
      head.style.flexWrap = "wrap";

      const statusMeta = getStatusMeta(c.status);
      const badge = document.createElement("span");
      badge.className = `status-badge ${statusMeta.className}`;
      badge.textContent = statusMeta.label;

      const titleLink = document.createElement("a");
      titleLink.href = `#/campaign/${c.id.toString()}`;
      titleLink.style.fontWeight = "700";
      titleLink.textContent = c.title;

      head.append(badge, titleLink);

      const meta = document.createElement("div");
      meta.className = "mono";
      meta.style.fontSize = "0.84rem";
      meta.style.color = "var(--text-secondary)";
      const refundNote =
        entry.refundableBalance === 0n &&
        (c.status === CampaignStatus.Failed || c.status === CampaignStatus.Cancelled)
          ? " • Sudah di-refund"
          : "";
      meta.textContent = `Total donasi Anda: ${formatEth(entry.totalDonatedHistorical)} ETH${refundNote}`;

      info.append(head, meta);

      const actions = document.createElement("div");
      actions.className = "dashboard-item-actions";

      const detailBtn = document.createElement("a");
      detailBtn.href = `#/campaign/${c.id.toString()}`;
      detailBtn.className = "btn btn-secondary btn-sm";
      detailBtn.textContent = "Detail";
      actions.appendChild(detailBtn);

      if (
        entry.refundableBalance > 0n &&
        (c.status === CampaignStatus.Failed || c.status === CampaignStatus.Cancelled)
      ) {
        const refundBtn = document.createElement("button");
        refundBtn.type = "button";
        refundBtn.className = "btn btn-primary btn-sm";
        refundBtn.dataset.txAction = "true";
        refundBtn.disabled = liveState.txBusy || wrongNetwork;
        refundBtn.textContent = `Klaim Refund (${formatEth(entry.refundableBalance)} ETH)`;
        refundBtn.addEventListener("click", () => {
          void runContractTransaction({
            chainId: state.activeChainId,
            account: state.account,
            awaitingMessage: "Menunggu konfirmasi refund di MetaMask...",
            successMessage: "Refund berhasil masuk ke wallet Anda!",
            triggerBtn: refundBtn,
            sendTx: (account) => sendRefundTx(state.activeChainId, account, c.id),
            onConfirmed: () => refreshCampaigns(),
          });
        });
        actions.appendChild(refundBtn);
      }

      item.append(info, actions);
      list.appendChild(item);
    }

    contentSlot.appendChild(list);
  };

  const renderCurrentTab = (): void => {
    updateTabUi();
    if (activeTab === "created") {
      renderCreatedList();
    } else {
      renderDonatedList();
    }
  };

  createdTabBtn.addEventListener("click", () => {
    activeTab = "created";
    renderCurrentTab();
  });

  donatedTabBtn.addEventListener("click", () => {
    activeTab = "donated";
    renderCurrentTab();
  });

  tabsBar.append(createdTabBtn, donatedTabBtn);
  container.append(tabsBar, contentSlot);

  loadDonations();
  renderCurrentTab();
  return container;
}

function createDashboardMetric(
  label: string,
  value: string,
  mono = false,
): { card: HTMLElement; valueEl: HTMLElement } {
  const card = document.createElement("div");
  card.className = "dashboard-summary-card";
  const labelEl = document.createElement("div");
  labelEl.className = "info-label";
  labelEl.textContent = label;
  const valueEl = document.createElement("div");
  valueEl.className = `dashboard-summary-value${mono ? " mono" : ""}`;
  valueEl.textContent = value;
  card.append(labelEl, valueEl);
  return { card, valueEl };
}
