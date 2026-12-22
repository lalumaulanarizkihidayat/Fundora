import { createCampaignCard, createSkeletonGrid } from "../components/campaignCard";
import { getEstimatedChainNow, type AppState } from "../state/store";
import { CampaignStatus, type Campaign } from "../types/fundora";
import { CATEGORY_OPTIONS, formatEth } from "../utils/format";

type SortMode = "newest" | "most-raised" | "ending-soon";

interface HomeFilters {
  search: string;
  status: "all" | CampaignStatus;
  category: string;
  sort: SortMode;
}

const filters: HomeFilters = {
  search: "",
  status: "all",
  category: "all",
  sort: "newest",
};

const STATUS_CHIPS: readonly { value: "all" | CampaignStatus; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: CampaignStatus.Active, label: "Aktif" },
  { value: CampaignStatus.Successful, label: "Berhasil" },
  { value: CampaignStatus.Withdrawn, label: "Dicairkan" },
  { value: CampaignStatus.Failed, label: "Gagal" },
  { value: CampaignStatus.Cancelled, label: "Dibatalkan" },
];

export function renderHomePage(
  state: Readonly<AppState>,
  onReload: () => Promise<void>,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "container fade-in";

  // 1. Hero & On-Chain Statistics
  const statsUnavailable =
    (state.campaignsLoading && state.campaigns.length === 0) || Boolean(state.campaignsError);
  const totalCampaigns = state.campaigns.length;
  const activeCount = state.campaigns.filter((c) => c.status === CampaignStatus.Active).length;
  const totalRaisedWei = state.campaigns.reduce((acc, c) => acc + c.totalRaised, 0n);

  const hero = document.createElement("section");
  hero.className = "hero-card";

  const eyebrow = document.createElement("div");
  eyebrow.className = "hero-eyebrow";
  eyebrow.textContent = "Ethereum Smart Contract • All-or-Nothing + Pull Refund";

  const title = document.createElement("h1");
  title.className = "hero-title";
  title.textContent = "Galang Dana Transparan Tanpa Perantara Terpusat.";

  const subtitle = document.createElement("p");
  subtitle.className = "hero-subtitle";
  subtitle.textContent =
    "Setiap donasi tercatat permanen di blockchain Ethereum. Dana hanya cair ke pembuat kampanye jika target tercapai, atau kembali 100% ke donor secara mandiri.";

  const heroActions = document.createElement("div");
  heroActions.className = "hero-actions";

  const createCta = document.createElement("a");
  createCta.href = "#/create";
  createCta.className = "btn btn-primary btn-lg";
  createCta.textContent = "+ Mulai Galang Dana";

  const exploreCta = document.createElement("button");
  exploreCta.type = "button";
  exploreCta.className = "btn btn-secondary btn-lg";
  exploreCta.textContent = "Jelajahi Kampanye";
  exploreCta.addEventListener("click", () => {
    document.getElementById("campaigns-section")?.scrollIntoView({ behavior: "smooth" });
  });

  heroActions.append(createCta, exploreCta);

  const statsGrid = document.createElement("div");
  statsGrid.className = "stats-grid";

  const statsData = [
    { label: "Total Kampanye On-Chain", value: statsUnavailable ? "—" : String(totalCampaigns) },
    {
      label: "Total Dana Terkumpul",
      value: statsUnavailable ? "—" : `${formatEth(totalRaisedWei)} ETH`,
    },
    { label: "Kampanye Sedang Aktif", value: statsUnavailable ? "—" : String(activeCount) },
  ];

  for (const stat of statsData) {
    const statCard = document.createElement("div");
    statCard.className = "stat-card";
    const sLabel = document.createElement("div");
    sLabel.className = "stat-label";
    sLabel.textContent = stat.label;
    const sValue = document.createElement("div");
    sValue.className = "stat-value mono";
    sValue.textContent = stat.value;
    statCard.append(sLabel, sValue);
    statsGrid.appendChild(statCard);
  }

  hero.append(eyebrow, title, subtitle, heroActions, statsGrid);

  // 2. Trust Strip & 4-Step How It Works
  const trustStrip = document.createElement("div");
  trustStrip.className = "trust-strip";
  const trustText = document.createElement("span");
  const trustStrong = document.createElement("strong");
  trustStrong.textContent = "Jaminan Smart Contract: ";
  trustText.append(
    trustStrong,
    document.createTextNode(
      "Dana dikelola penuh oleh smart contract Fundora tanpa fungsi admin. Target tercapai → dicairkan creator; gagal atau dibatalkan → donor dapat klaim refund 100%.",
    ),
  );
  trustStrip.appendChild(trustText);

  const stepsGrid = document.createElement("section");
  stepsGrid.className = "steps-grid";
  stepsGrid.setAttribute("aria-label", "Cara kerja Fundora");
  const howItWorksSteps = [
    {
      num: "1",
      title: "Buat Kampanye",
      desc: "Creator menetapkan target ETH dan batas waktu (1–90 hari) secara permanen di smart contract.",
    },
    {
      num: "2",
      title: "Donasi via MetaMask",
      desc: "Donor menyumbang ETH (min. 0.001 ETH); dana dikunci di kontrak dan tercatat publik.",
    },
    {
      num: "3",
      title: "Target Tercapai",
      desc: "Setelah deadline lewat dan target terpenuhi, hanya creator yang dapat melakukan Withdraw.",
    },
    {
      num: "4",
      title: "Gagal / Dibatalkan",
      desc: "Jika target gagal atau kampanye dibatalkan, setiap donor dapat klaim Pull Refund 100%.",
    },
  ];
  for (const step of howItWorksSteps) {
    const card = document.createElement("div");
    card.className = "step-card";
    const num = document.createElement("span");
    num.className = "step-num";
    num.textContent = step.num;
    const stTitle = document.createElement("h3");
    stTitle.className = "step-title";
    stTitle.textContent = step.title;
    const stDesc = document.createElement("p");
    stDesc.className = "step-desc";
    stDesc.textContent = step.desc;
    card.append(num, stTitle, stDesc);
    stepsGrid.appendChild(card);
  }

  // 3. Section Header & Toolbar
  const section = document.createElement("section");
  section.id = "campaigns-section";

  const sectionHeader = document.createElement("div");
  sectionHeader.className = "section-header";
  const heading = document.createElement("h2");
  heading.className = "section-title";
  heading.textContent = "Daftar Kampanye";

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "btn btn-secondary btn-sm";
  refreshBtn.textContent = state.campaignsLoading ? "Memuat..." : "Muat Ulang Data";
  refreshBtn.disabled = state.campaignsLoading;
  refreshBtn.addEventListener("click", () => {
    void onReload();
  });

  sectionHeader.append(heading, refreshBtn);

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";

  const searchWrap = document.createElement("div");
  searchWrap.className = "toolbar-search";

  const searchInput = document.createElement("input");
  searchInput.id = "home-search-input";
  searchInput.type = "search";
  searchInput.className = "input";
  searchInput.placeholder = "Cari judul, deskripsi, #ID, atau creator...";
  searchInput.setAttribute("aria-label", "Cari kampanye berdasarkan judul, deskripsi, ID, atau alamat creator");
  searchInput.value = filters.search;

  const categorySelect = document.createElement("select");
  categorySelect.className = "select toolbar-select";
  categorySelect.setAttribute("aria-label", "Filter kategori");

  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = "Semua Kategori";
  categorySelect.appendChild(allOpt);
  for (const cat of CATEGORY_OPTIONS) {
    const opt = document.createElement("option");
    opt.value = cat.value;
    opt.textContent = cat.label;
    if (filters.category === cat.value) {
      opt.selected = true;
    }
    categorySelect.appendChild(opt);
  }

  const sortSelect = document.createElement("select");
  sortSelect.className = "select toolbar-select";
  sortSelect.setAttribute("aria-label", "Urutkan kampanye");
  const sortOptions: readonly { value: SortMode; label: string }[] = [
    { value: "newest", label: "Terbaru" },
    { value: "most-raised", label: "Dana Terbanyak" },
    { value: "ending-soon", label: "Segera Berakhir" },
  ];
  for (const optDef of sortOptions) {
    const opt = document.createElement("option");
    opt.value = optDef.value;
    opt.textContent = optDef.label;
    if (filters.sort === optDef.value) {
      opt.selected = true;
    }
    sortSelect.appendChild(opt);
  }

  searchWrap.append(searchInput, categorySelect, sortSelect);

  const chipsWrap = document.createElement("div");
  chipsWrap.className = "filter-chips";
  chipsWrap.setAttribute("role", "group");
  chipsWrap.setAttribute("aria-label", "Filter status kampanye");

  const resultSummary = document.createElement("div");
  resultSummary.className = "result-summary";

  const listSlot = document.createElement("div");

  const compareIdsDesc = (a: Campaign, b: Campaign): number =>
    b.id > a.id ? 1 : b.id < a.id ? -1 : 0;

  const sortCampaigns = (items: Campaign[]): Campaign[] => {
    const copy = [...items];
    if (filters.sort === "most-raised") {
      copy.sort((a, b) =>
        b.totalRaised > a.totalRaised
          ? 1
          : b.totalRaised < a.totalRaised
            ? -1
            : compareIdsDesc(a, b),
      );
      return copy;
    }
    if (filters.sort === "ending-soon") {
      copy.sort((a, b) => {
        const aActive = a.status === CampaignStatus.Active ? 0 : 1;
        const bActive = b.status === CampaignStatus.Active ? 0 : 1;
        if (aActive !== bActive) {
          return aActive - bActive;
        }
        if (aActive === 0) {
          return a.deadline < b.deadline
            ? -1
            : a.deadline > b.deadline
              ? 1
              : compareIdsDesc(a, b);
        }
        return compareIdsDesc(a, b);
      });
      return copy;
    }
    // newest (id desc)
    copy.sort(compareIdsDesc);
    return copy;
  };

  const renderFilteredList = (): void => {
    listSlot.replaceChildren();
    resultSummary.textContent = "";

    if (state.campaignsLoading && state.campaigns.length === 0) {
      listSlot.appendChild(createSkeletonGrid(6));
      return;
    }

    if (state.campaignsError) {
      const errCard = document.createElement("div");
      errCard.className = "state-card";
      const errTitle = document.createElement("h3");
      errTitle.className = "state-title";
      errTitle.textContent = "Gagal Memuat Data Blockchain";
      const errDesc = document.createElement("p");
      errDesc.className = "state-desc";
      errDesc.textContent = state.campaignsError;
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn btn-primary";
      retryBtn.textContent = "Coba Lagi";
      retryBtn.addEventListener("click", () => {
        void onReload();
      });
      errCard.append(errTitle, errDesc, retryBtn);
      listSlot.appendChild(errCard);
      return;
    }

    const keyword = filters.search.trim().toLowerCase();
    const matched = sortCampaigns(
      state.campaigns.filter((c) => {
        if (filters.status !== "all" && c.status !== filters.status) {
          return false;
        }
        if (filters.category !== "all" && c.category.toLowerCase() !== filters.category) {
          return false;
        }
        if (
          keyword &&
          !c.title.toLowerCase().includes(keyword) &&
          !c.description.toLowerCase().includes(keyword) &&
          !`#${c.id.toString()}`.includes(keyword) &&
          !c.creator.toLowerCase().includes(keyword)
        ) {
          return false;
        }
        return true;
      }),
    );

    if (state.campaigns.length > 0) {
      resultSummary.textContent = `Menampilkan ${matched.length} dari ${state.campaigns.length} kampanye`;
    }

    if (matched.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "state-card";
      const emptyTitle = document.createElement("h3");
      emptyTitle.className = "state-title";
      emptyTitle.textContent =
        state.campaigns.length === 0
          ? "Belum Ada Kampanye"
          : "Tidak Ada Kampanye yang Cocok";
      const emptyDesc = document.createElement("p");
      emptyDesc.className = "state-desc";
      emptyDesc.textContent =
        state.campaigns.length === 0
          ? "Jadilah yang pertama membuat kampanye penggalangan dana transparan di Fundora."
          : "Ubah kata kunci pencarian atau reset filter untuk melihat kampanye lainnya.";

      const actionBtn =
        state.campaigns.length === 0
          ? Object.assign(document.createElement("a"), {
              href: "#/create",
              className: "btn btn-primary",
              textContent: "Buat Kampanye Pertama",
            })
          : Object.assign(document.createElement("button"), {
              type: "button",
              className: "btn btn-secondary",
              textContent: "Reset Filter",
            });

      if (actionBtn instanceof HTMLButtonElement) {
        actionBtn.addEventListener("click", () => {
          filters.search = "";
          filters.status = "all";
          filters.category = "all";
          filters.sort = "newest";
          searchInput.value = "";
          categorySelect.value = "all";
          sortSelect.value = "newest";
          updateChipStates();
          renderFilteredList();
        });
      }

      emptyCard.append(emptyTitle, emptyDesc, actionBtn);
      listSlot.appendChild(emptyCard);
      return;
    }

    const nowSec = getEstimatedChainNow(state);
    const grid = document.createElement("div");
    grid.className = "campaign-grid";
    for (const campaign of matched) {
      grid.appendChild(createCampaignCard(campaign, nowSec));
    }
    listSlot.appendChild(grid);
  };

  const chipButtons: { value: "all" | CampaignStatus; btn: HTMLButtonElement }[] = [];

  const updateChipStates = (): void => {
    for (const entry of chipButtons) {
      const active = filters.status === entry.value;
      entry.btn.className = `chip${active ? " is-active" : ""}`;
      entry.btn.setAttribute("aria-pressed", String(active));
    }
  };

  for (const item of STATUS_CHIPS) {
    const btn = document.createElement("button");
    btn.type = "button";
    const active = filters.status === item.value;
    btn.className = `chip${active ? " is-active" : ""}`;
    btn.setAttribute("aria-pressed", String(active));
    btn.textContent = item.label;
    btn.addEventListener("click", () => {
      filters.status = item.value;
      updateChipStates();
      renderFilteredList();
    });
    chipButtons.push({ value: item.value, btn });
    chipsWrap.appendChild(btn);
  }

  searchInput.addEventListener("input", () => {
    filters.search = searchInput.value;
    renderFilteredList();
  });

  categorySelect.addEventListener("change", () => {
    filters.category = categorySelect.value;
    renderFilteredList();
  });

  sortSelect.addEventListener("change", () => {
    filters.sort = sortSelect.value as SortMode;
    renderFilteredList();
  });

  toolbar.append(searchWrap, chipsWrap);
  section.append(sectionHeader, toolbar, resultSummary, listSlot);
  container.append(hero, trustStrip, stepsGrid, section);

  renderFilteredList();
  return container;
}
