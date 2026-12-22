import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";

import { renderHeader } from "./components/header";
import { showToast } from "./components/toast";
import { renderCreatePage } from "./pages/create";
import { renderDashboardPage } from "./pages/dashboard";
import { renderDetailPage } from "./pages/detail";
import { renderHomePage } from "./pages/home";
import {
  getState,
  refreshCampaigns,
  subscribeState,
  updateWalletState,
} from "./state/store";
import { formatEth, shortAddress } from "./utils/format";
import {
  getDeployedContract,
  getExplorerAddressUrl,
  getNetworkConfig,
} from "./web3/config";
import { mapWeb3Error } from "./web3/errors";
import {
  connectMetaMask,
  hasMetaMaskInstalled,
  readConnectedWallet,
  subscribeWalletEvents,
  switchMetaMaskAccount,
  switchMetaMaskChain,
} from "./web3/wallet";

interface ParsedRoute {
  name: "home" | "detail" | "create" | "dashboard" | "not-found";
  navKey: string;
  param?: string;
}

function parseHashRoute(): ParsedRoute {
  const rawHash = window.location.hash || "#/";
  const cleaned = rawHash.replace(/^#/, "") || "/";
  const normalized = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;

  if (normalized === "/" || normalized === "") {
    return { name: "home", navKey: "/" };
  }
  if (normalized === "/create") {
    return { name: "create", navKey: "/create" };
  }
  if (normalized === "/dashboard") {
    return { name: "dashboard", navKey: "/dashboard" };
  }

  const detailMatch = /^\/campaign\/([^/]+)$/.exec(normalized);
  if (detailMatch?.[1]) {
    return { name: "detail", navKey: "/", param: detailMatch[1] };
  }

  return { name: "not-found", navKey: "" };
}

function navigateTo(hash: string): void {
  if (window.location.hash === hash) {
    renderApp();
    return;
  }
  window.location.hash = hash;
}

async function handleConnectWallet(): Promise<void> {
  try {
    const { account, chainId } = await connectMetaMask();
    updateWalletState(account, chainId);
    showToast({
      kind: "success",
      message: `Wallet terhubung: ${shortAddress(account)}`,
      durationMs: 3000,
    });
    await refreshCampaigns();
  } catch (error: unknown) {
    showToast({
      kind: "error",
      message: mapWeb3Error(error),
    });
  }
}

async function handleSwitchAccount(): Promise<void> {
  try {
    const { account, chainId } = await switchMetaMaskAccount();
    updateWalletState(account, chainId);
    showToast({
      kind: "success",
      message: `Akun aktif diganti ke: ${shortAddress(account)}`,
      durationMs: 3000,
    });
    await refreshCampaigns();
  } catch (error: unknown) {
    const msg = mapWeb3Error(error);
    showToast({
      kind: "error",
      message:
        msg === "Transaksi dibatalkan di MetaMask."
          ? "Pemilihan akun dibatalkan di MetaMask."
          : msg,
    });
  }
}

async function handleSwitchChain(targetChainId: number): Promise<boolean> {
  try {
    await switchMetaMaskChain(targetChainId);
    const wallet = await readConnectedWallet();
    updateWalletState(wallet.account, wallet.chainId);
    await refreshCampaigns();
    return wallet.chainId === targetChainId;
  } catch (error: unknown) {
    showToast({
      kind: "error",
      message: mapWeb3Error(error),
    });
    return false;
  }
}

function renderFooter(): HTMLElement {
  const state = getState();
  const footer = document.createElement("footer");
  footer.className = "site-footer";

  const inner = document.createElement("div");
  inner.className = "container footer-inner";

  const left = document.createElement("div");
  left.textContent = "Fundora • Crowdfunding Terdesentralisasi di Ethereum (All-or-Nothing)";

  const right = document.createElement("div");
  right.className = "mono";
  const deployed = getDeployedContract(state.activeChainId);
  const net = getNetworkConfig(state.activeChainId);

  if (deployed) {
    const explorerUrl = getExplorerAddressUrl(state.activeChainId, deployed.address);
    const prefix = document.createTextNode(`Kontrak (${net?.name ?? state.activeChainId}): `);
    right.appendChild(prefix);
    if (explorerUrl) {
      const a = document.createElement("a");
      a.href = explorerUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "explorer-link";
      a.textContent = `${shortAddress(deployed.address)} ↗`;
      right.appendChild(a);
    } else {
      right.appendChild(document.createTextNode(shortAddress(deployed.address)));
    }
  } else {
    right.textContent = "Kontrak belum ter-deploy pada jaringan aktif";
  }

  inner.append(left, right);
  footer.appendChild(inner);
  return footer;
}

function renderNotFoundPage(): HTMLElement {
  const container = document.createElement("div");
  container.className = "container fade-in";
  const card = document.createElement("div");
  card.className = "state-card";
  const title = document.createElement("h1");
  title.className = "state-title";
  title.textContent = "Halaman Tidak Ditemukan (404)";
  const desc = document.createElement("p");
  desc.className = "state-desc";
  desc.textContent = "Tautan yang Anda buka tidak tersedia di Fundora.";
  const link = document.createElement("a");
  link.href = "#/";
  link.className = "btn btn-primary";
  link.textContent = "Kembali ke Beranda";
  card.append(title, desc, link);
  container.appendChild(card);
  return container;
}

let lastRouteKey = "";

function renderApp(): void {
  const root = document.getElementById("app");
  if (!root) {
    return;
  }

  const state = getState();
  const route = parseHashRoute();

  switch (route.name) {
    case "home":
      document.title = "Fundora — Platform Crowdfunding Terdesentralisasi";
      break;
    case "detail":
      document.title = `Kampanye #${route.param ?? ""} — Fundora`;
      break;
    case "create":
      document.title = "Buat Kampanye — Fundora";
      break;
    case "dashboard":
      document.title = "Dashboard Aktivitas Saya — Fundora";
      break;
    default:
      document.title = "Halaman Tidak Ditemukan — Fundora";
      break;
  }

  const shell = document.createElement("div");
  shell.className = "app-shell";

  const header = renderHeader(state, {
    currentRoute: route.navKey,
    onConnect: handleConnectWallet,
    onSwitchAccount: handleSwitchAccount,
    onSwitchChain: handleSwitchChain,
  });
  header.id = "app-header-slot";

  const main = document.createElement("main");
  main.className = "app-main";

  switch (route.name) {
    case "home":
      main.appendChild(renderHomePage(state, refreshCampaigns));
      break;
    case "detail":
      main.appendChild(
        renderDetailPage(route.param ?? "", state, {
          onConnect: handleConnectWallet,
        }),
      );
      break;
    case "create":
      main.appendChild(
        renderCreatePage(state, {
          onConnect: handleConnectWallet,
          onNavigate: navigateTo,
        }),
      );
      break;
    case "dashboard":
      main.appendChild(
        renderDashboardPage(state, {
          onConnect: handleConnectWallet,
        }),
      );
      break;
    default:
      main.appendChild(renderNotFoundPage());
      break;
  }

  // Preserve search input focus & caret if a background refresh re-renders Home while typing
  const activeEl = document.activeElement;
  const activeSearch =
    activeEl instanceof HTMLInputElement && activeEl.id === "home-search-input"
      ? { start: activeEl.selectionStart, end: activeEl.selectionEnd }
      : null;

  shell.append(header, main, renderFooter());
  root.replaceChildren(shell);

  if (activeSearch && route.name === "home") {
    const nextSearch = document.getElementById("home-search-input");
    if (nextSearch instanceof HTMLInputElement) {
      nextSearch.focus();
      if (activeSearch.start !== null && activeSearch.end !== null) {
        nextSearch.setSelectionRange(activeSearch.start, activeSearch.end);
      }
    }
  }

  const routeSignature = `${route.name}:${route.param ?? ""}`;
  if (routeSignature !== lastRouteKey) {
    lastRouteKey = routeSignature;
    window.scrollTo(0, 0);
  }
}

async function init(): Promise<void> {
  let prevRenderKey = "";

  const renderState = (nextState: ReturnType<typeof getState>): void => {
    const route = parseHashRoute();
    // Avoid resetting form inputs on /create during background campaign reloads
    const renderKey =
      (route.name === "create" || route.name === "detail")
        ? JSON.stringify({
            route: route.name,
            param: route.param,
            account: nextState.account,
            walletChainId: nextState.walletChainId,
            activeChainId: nextState.activeChainId,
          })
        : JSON.stringify({
            route: route.name,
            param: route.param,
            account: nextState.account,
            walletChainId: nextState.walletChainId,
            walletBalanceWei: nextState.walletBalanceWei?.toString() ?? null,
            activeChainId: nextState.activeChainId,
            campaignsLoading: nextState.campaignsLoading,
            campaignsError: nextState.campaignsError,
            campaignsCount: nextState.campaigns.length,
            chainTimestamp: nextState.chainTimestamp,
            campaignsDigest: nextState.campaigns
              .map((c) => `${c.id}:${c.totalRaised}:${c.balance}:${c.status}`)
              .join("|"),
          });

    if (renderKey !== prevRenderKey) {
      prevRenderKey = renderKey;
      renderApp();
    } else if (route.name === "create" || route.name === "detail") {
      // Refresh header & live balance hint without wiping form inputs
      const existingHeader = document.getElementById("app-header-slot");
      if (existingHeader) {
        const freshHeader = renderHeader(nextState, {
          currentRoute: route.navKey,
          onConnect: handleConnectWallet,
          onSwitchAccount: handleSwitchAccount,
          onSwitchChain: handleSwitchChain,
        });
        freshHeader.id = "app-header-slot";
        existingHeader.replaceWith(freshHeader);
      }

      const donateBalHint = document.getElementById("donate-wallet-balance");
      if (donateBalHint && nextState.walletBalanceWei !== null) {
        donateBalHint.textContent = `Saldo: ${formatEth(nextState.walletBalanceWei)} ETH`;
        donateBalHint.hidden = false;
      }
    }
  };
  subscribeState(renderState);

  window.addEventListener("hashchange", () => {
    prevRenderKey = "";
    renderState(getState());
  });

  let walletRead = 0;
  const syncWallet = async (forceRefresh = true): Promise<void> => {
    const seq = ++walletRead;
    const prev = getState();
    const wallet = await readConnectedWallet();
    if (seq !== walletRead) return;
    const changed = wallet.account !== prev.account || wallet.chainId !== prev.walletChainId;
    updateWalletState(wallet.account, wallet.chainId);
    if (forceRefresh || changed) {
      await refreshCampaigns();
    }
  };

  subscribeWalletEvents({
    onAccountsChanged: () => { void syncWallet(true); },
    onChainChanged: () => { void syncWallet(true); },
  });

  // Public browsing starts immediately even if an injected wallet is locked or slow;
  // avoid redundant second fetch if wallet state is unchanged (e.g. not connected).
  void refreshCampaigns();
  if (hasMetaMaskInstalled()) {
    await syncWallet(false);
  }
}

void init();
