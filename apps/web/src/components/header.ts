import { getState, isWrongNetwork, type AppState } from "../state/store";
import { copyToClipboard, formatEth, shortAddress } from "../utils/format";
import { getDeployedChainIds, getNetworkConfig } from "../web3/config";
import { showToast } from "./toast";

export interface HeaderHandlers {
  currentRoute: string;
  onConnect: () => Promise<void>;
  onSwitchAccount: () => Promise<void>;
  onSwitchChain: (chainId: number) => Promise<boolean>;
}

function createBrandMark(): HTMLElement {
  const mark = document.createElement("span");
  mark.className = "brand-mark";
  mark.setAttribute("aria-hidden", "true");

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M11 20A7 7 0 0 1 4 13C4 7 11 3 20 3c0 9-4 17-9 17zm0 0v-7");
  svg.appendChild(path);
  mark.appendChild(svg);
  return mark;
}

export function renderHeader(state: Readonly<AppState>, handlers: HeaderHandlers): HTMLElement {
  const wrapper = document.createElement("div");

  wrapper.className = "header-wrapper";
  const header = document.createElement("header");
  header.className = "site-header";

  const inner = document.createElement("div");
  inner.className = "container header-inner";

  // Brand
  const brand = document.createElement("a");
  brand.href = "#/";
  brand.className = "brand";
  brand.appendChild(createBrandMark());
  const brandText = document.createElement("span");
  brandText.textContent = "Fundora";
  brand.appendChild(brandText);

  // Navigation
  const nav = document.createElement("nav");
  nav.className = "nav-links";
  nav.setAttribute("aria-label", "Navigasi utama");

  const navItems = [
    { href: "#/", label: "Jelajah", active: handlers.currentRoute === "/" },
    { href: "#/create", label: "Buat Kampanye", active: handlers.currentRoute === "/create" },
    { href: "#/dashboard", label: "Dashboard", active: handlers.currentRoute === "/dashboard" },
  ];

  for (const item of navItems) {
    const link = document.createElement("a");
    link.href = item.href;
    link.className = `nav-link${item.active ? " is-active" : ""}`;
    if (item.active) {
      link.setAttribute("aria-current", "page");
    }
    link.textContent = item.label;
    nav.appendChild(link);
  }

  // Right actions: chain selector/pill + balance + wallet button
  const actions = document.createElement("div");
  actions.className = "header-actions";

  const wrongNetwork = isWrongNetwork(state);
  const displayChainId = wrongNetwork ? state.walletChainId : state.activeChainId;
  const networkConfig = displayChainId === null ? null : getNetworkConfig(displayChainId);
  const readyChains = getDeployedChainIds();

  if (state.account && !wrongNetwork && readyChains.length > 1) {
    const chainSelect = document.createElement("select");
    chainSelect.className = "chain-select";
    chainSelect.setAttribute("aria-label", "Pilih jaringan Ethereum");
    for (const id of readyChains) {
      const cfg = getNetworkConfig(id);
      if (!cfg) {
        continue;
      }
      const opt = document.createElement("option");
      opt.value = String(id);
      opt.textContent = cfg.name;
      if (id === state.activeChainId) {
        opt.selected = true;
      }
      chainSelect.appendChild(opt);
    }
    chainSelect.addEventListener("change", () => {
      const nextChain = Number(chainSelect.value);
      if (nextChain !== getState().activeChainId) {
        chainSelect.disabled = true;
        void handlers.onSwitchChain(nextChain).then((switched) => {
          if (chainSelect.isConnected) {
            chainSelect.disabled = false;
            if (!switched) {
              chainSelect.value = String(getState().activeChainId);
            }
          }
        });
      }
    });
    actions.appendChild(chainSelect);
  } else {
    const chainPill = document.createElement("span");
    chainPill.className = `chain-pill${wrongNetwork ? " is-warning" : ""}`;
    const dot = document.createElement("span");
    dot.className = "chain-dot";
    const chainLabel = document.createElement("span");
    chainLabel.textContent = wrongNetwork
      ? `Jaringan ${displayChainId === null ? "belum diketahui" : `salah (#${displayChainId})`}`
      : (networkConfig?.name ?? `Chain #${displayChainId}`);
    chainPill.append(dot, chainLabel);
    actions.appendChild(chainPill);
  }

  if (state.account) {
    if (state.walletBalanceWei !== null && !wrongNetwork) {
      const balEl = document.createElement("span");
      balEl.className = "wallet-balance mono";
      balEl.title = "Saldo ETH wallet Anda pada jaringan aktif";
      balEl.textContent = `${formatEth(state.walletBalanceWei)} ETH`;
      actions.appendChild(balEl);
    }

    const walletBtn = document.createElement("button");
    walletBtn.type = "button";
    walletBtn.className = "wallet-pill mono";
    walletBtn.title = "Klik untuk menyalin alamat wallet";
    walletBtn.textContent = shortAddress(state.account);
    walletBtn.addEventListener("click", () => {
      void copyToClipboard(state.account!).then((ok) => {
        showToast({
          kind: ok ? "info" : "error",
          message: ok ? "Alamat wallet berhasil disalin." : "Gagal menyalin alamat.",
          durationMs: 2500,
        });
      });
    });
    actions.appendChild(walletBtn);

    const switchAccBtn = document.createElement("button");
    switchAccBtn.type = "button";
    switchAccBtn.className = "btn btn-secondary btn-sm";
    switchAccBtn.title = "Pilih atau ganti akun MetaMask yang terhubung";
    switchAccBtn.textContent = "Ganti Akun";
    switchAccBtn.addEventListener("click", () => {
      switchAccBtn.disabled = true;
      void handlers.onSwitchAccount().finally(() => {
        if (switchAccBtn.isConnected) {
          switchAccBtn.disabled = false;
        }
      });
    });
    actions.appendChild(switchAccBtn);
  } else if (state.hasMetaMask) {
    const connectBtn = document.createElement("button");
    connectBtn.type = "button";
    connectBtn.className = "btn btn-primary btn-sm";
    connectBtn.textContent = "Hubungkan MetaMask";
    connectBtn.addEventListener("click", () => {
      connectBtn.disabled = true;
      connectBtn.textContent = "Menghubungkan...";
      void handlers.onConnect().finally(() => {
        if (connectBtn.isConnected) {
          connectBtn.disabled = false;
          connectBtn.textContent = "Hubungkan MetaMask";
        }
      });
    });
    actions.appendChild(connectBtn);
  } else {
    const installLink = document.createElement("a");
    installLink.href = "https://metamask.io/download/";
    installLink.target = "_blank";
    installLink.rel = "noopener noreferrer";
    installLink.className = "btn btn-secondary btn-sm";
    installLink.textContent = "Pasang MetaMask ↗";
    actions.appendChild(installLink);
  }

  inner.append(brand, nav, actions);
  header.appendChild(inner);
  wrapper.appendChild(header);

  // NetworkGuard Banner (only when wallet is connected to an unsupported/undeployed network)
  if (wrongNetwork) {
    const banner = document.createElement("div");
    banner.className = "network-banner";
    banner.setAttribute("role", "alert");

    const bannerInner = document.createElement("div");
    bannerInner.className = "container network-banner-inner";

    const msg = document.createElement("div");
    msg.textContent =
      "Jaringan MetaMask Anda belum sesuai dengan kontrak Fundora yang ter-deploy. Pindah jaringan agar dapat bertransaksi.";

    const btnGroup = document.createElement("div");
    btnGroup.className = "network-banner-actions";

    const targetChains = readyChains.length > 0 ? readyChains : [11155111, 31337];
    for (const id of targetChains) {
      const cfg = getNetworkConfig(id);
      if (!cfg) {
        continue;
      }
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "btn btn-primary btn-sm";
      switchBtn.textContent = `Pindah ke ${cfg.name}`;
      switchBtn.addEventListener("click", () => {
        switchBtn.disabled = true;
        void handlers.onSwitchChain(id).finally(() => {
          if (switchBtn.isConnected) {
            switchBtn.disabled = false;
          }
        });
      });
      btnGroup.appendChild(switchBtn);
    }

    bannerInner.append(msg, btnGroup);
    banner.appendChild(bannerInner);
    wrapper.appendChild(banner);
  }

  return wrapper;
}
