import { parseEther } from "ethers";
import { createCampaignCover } from "../components/campaignCard";
import { showToast } from "../components/toast";
import {
  getEstimatedChainNow,
  getState,
  isWrongNetwork,
  refreshCampaigns,
  type AppState,
} from "../state/store";
import { CampaignStatus } from "../types/fundora";
import {
  CATEGORY_OPTIONS,
  formatCampaignTimeLabel,
  formatDateTime,
  formatEth,
  shortAddress,
} from "../utils/format";
import { sanitizeImageUrl, utf8ByteLength } from "../utils/sanitize";
import {
  CONTRACT_LIMITS,
  measureNormalizedImageUrlBytes,
  normalizeDecimalInput,
  validateCreateCampaignForm,
} from "../utils/validators";
import { createdCampaignId, sendCreateCampaignTx } from "../web3/contract";
import { runContractTransaction } from "../web3/tx";

export interface CreatePageHandlers {
  onConnect: () => Promise<void>;
  onNavigate: (hash: string) => void;
}

export function renderCreatePage(
  state: Readonly<AppState>,
  handlers: CreatePageHandlers,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "container fade-in";

  const heading = document.createElement("h1");
  heading.className = "section-title";
  heading.style.fontSize = "1.6rem";
  heading.style.marginBottom = "6px";
  heading.textContent = "Buat Kampanye Baru";

  const sub = document.createElement("p");
  sub.style.margin = "0 0 22px";
  sub.style.color = "var(--text-secondary)";
  sub.textContent =
    "Seluruh parameter kampanye (target dana dan durasi) bersifat permanen di smart contract setelah dipublikasikan.";

  container.append(heading, sub);

  if (!state.account) {
    const connectCard = document.createElement("div");
    connectCard.className = "state-card";
    const t = document.createElement("h2");
    t.className = "state-title";
    t.textContent = state.hasMetaMask
      ? "Hubungkan MetaMask Terlebih Dahulu"
      : "Pasang MetaMask Terlebih Dahulu";
    const d = document.createElement("p");
    d.className = "state-desc";
    d.textContent =
      "Pembuatan kampanye membutuhkan tanda tangan transaksi dari wallet Ethereum Anda.";
    if (state.hasMetaMask) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary";
      btn.textContent = "Hubungkan MetaMask";
      btn.addEventListener("click", () => {
        void handlers.onConnect();
      });
      connectCard.append(t, d, btn);
    } else {
      const link = document.createElement("a");
      link.href = "https://metamask.io/download/";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "btn btn-primary";
      link.textContent = "Pasang MetaMask ↗";
      connectCard.append(t, d, link);
    }
    container.appendChild(connectCard);
    return container;
  }

  const wrongNetwork = isWrongNetwork(state);

  const layout = document.createElement("div");
  layout.className = "create-layout";

  // ================= FORM CARD =================
  const formCard = document.createElement("form");
  formCard.className = "surface-card";
  formCard.noValidate = true;

  // Title
  const titleGroup = createFieldGroup(
    "Judul Kampanye",
    "field-title",
    `0/${CONTRACT_LIMITS.MAX_TITLE_BYTES} byte`,
  );
  const titleInput = document.createElement("input");
  titleInput.id = "field-title";
  titleInput.type = "text";
  titleInput.className = "input";
  titleInput.placeholder = "Contoh: Beasiswa Bootcamp Blockchain Mahasiswa";
  titleInput.maxLength = 100;
  titleGroup.group.insertBefore(titleInput, titleGroup.errorEl);

  // Category
  const catGroup = createFieldGroup("Kategori", "field-category");
  const catSelect = document.createElement("select");
  catSelect.id = "field-category";
  catSelect.className = "select";
  for (const cat of CATEGORY_OPTIONS) {
    const opt = document.createElement("option");
    opt.value = cat.value;
    opt.textContent = cat.label;
    catSelect.appendChild(opt);
  }
  catGroup.group.insertBefore(catSelect, catGroup.errorEl);

  // Description
  const descGroup = createFieldGroup(
    "Deskripsi Singkat (On-Chain)",
    "field-description",
    `0/${CONTRACT_LIMITS.MAX_DESCRIPTION_BYTES} byte`,
  );
  const descInput = document.createElement("textarea");
  descInput.id = "field-description";
  descInput.className = "textarea";
  descInput.placeholder =
    "Jelaskan tujuan penggalangan dana, rencana pemanfaatan, dan penerima manfaat secara ringkas (minimal 20 byte)...";
  descGroup.group.insertBefore(descInput, descGroup.errorEl);

  // Image URL (optional)
  const imgGroup = createFieldGroup(
    "URL Gambar Cover (Opsional)",
    "field-image-url",
    `0/${CONTRACT_LIMITS.MAX_IMAGE_URL_BYTES} byte`,
  );
  const imgInput = document.createElement("input");
  imgInput.id = "field-image-url";
  imgInput.type = "url";
  imgInput.className = "input";
  imgInput.placeholder = "https://... (kosongkan untuk cover gradien otomatis)";
  const imgHelp = document.createElement("div");
  imgHelp.className = "form-help";
  imgHelp.textContent =
    "Kosongkan bila tidak memakai gambar eksternal; tampilan tetap rapi dengan cover kategori.";
  imgGroup.group.insertBefore(imgInput, imgGroup.errorEl);
  imgGroup.group.insertBefore(imgHelp, imgGroup.errorEl);

  // Goal & Duration Row
  const row = document.createElement("div");
  row.className = "form-row";

  const goalGroup = createFieldGroup("Target Dana (ETH)", "field-goal");
  const goalInput = document.createElement("input");
  goalInput.id = "field-goal";
  goalInput.type = "text";
  goalInput.inputMode = "decimal";
  goalInput.className = "input mono";
  goalInput.placeholder = "0.5";
  goalInput.value = "0.5";
  const goalHelp = document.createElement("div");
  goalHelp.className = "form-help";
  goalHelp.textContent = "Minimal 0.01 ETH.";
  goalGroup.group.insertBefore(goalInput, goalGroup.errorEl);
  goalGroup.group.insertBefore(goalHelp, goalGroup.errorEl);

  const durGroup = createFieldGroup("Durasi (Hari)", "field-duration");
  const durInput = document.createElement("input");
  durInput.id = "field-duration";
  durInput.type = "number";
  durInput.min = "1";
  durInput.max = "90";
  durInput.step = "1";
  durInput.className = "input mono";
  durInput.value = "14";
  const durHelp = document.createElement("div");
  durHelp.className = "form-help";
  durHelp.textContent = "Rentang 1 sampai 90 hari.";
  durGroup.group.insertBefore(durInput, durGroup.errorEl);
  durGroup.group.insertBefore(durHelp, durGroup.errorEl);

  row.append(goalGroup.group, durGroup.group);

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "btn btn-primary btn-lg btn-full";
  submitBtn.dataset.txAction = "true";
  submitBtn.disabled = state.txBusy || wrongNetwork;
  submitBtn.textContent = "Publikasikan Kampanye ke Blockchain";

  formCard.append(
    titleGroup.group,
    catGroup.group,
    descGroup.group,
    imgGroup.group,
    row,
    submitBtn,
  );

  // ================= LIVE PREVIEW (INCREMENTAL DOM — NO IMAGE FLICKER) =================
  const previewWrap = document.createElement("aside");
  previewWrap.className = "sticky-sidebar";

  const previewHeading = document.createElement("div");
  previewHeading.style.fontSize = "0.85rem";
  previewHeading.style.fontWeight = "700";
  previewHeading.style.color = "var(--text-muted)";
  previewHeading.style.textTransform = "uppercase";
  previewHeading.style.letterSpacing = "0.04em";
  previewHeading.textContent = "Pratinjau Kartu Kampanye";

  const previewCard = document.createElement("article");
  previewCard.className = "campaign-card";

  const previewCoverSlot = document.createElement("div");

  const previewBody = document.createElement("div");
  previewBody.className = "campaign-body";

  const previewTitleEl = document.createElement("h3");
  previewTitleEl.className = "campaign-title";

  const previewDescEl = document.createElement("p");
  previewDescEl.className = "campaign-desc";

  const previewTrack = document.createElement("div");
  previewTrack.className = "progress-track";
  const previewFill = document.createElement("div");
  previewFill.className = "progress-fill";
  previewFill.style.width = "0%";
  previewTrack.appendChild(previewFill);

  const previewMetrics = document.createElement("div");
  previewMetrics.className = "campaign-metrics";
  const previewRaised = document.createElement("span");
  previewRaised.className = "campaign-raised mono";
  previewRaised.textContent = "0 ETH";
  const previewPct = document.createElement("span");
  previewPct.className = "mono";
  previewPct.style.color = "var(--text-muted)";
  previewPct.style.fontWeight = "600";
  previewPct.textContent = "0%";
  previewMetrics.append(previewRaised, previewPct);

  const previewMetaRow = document.createElement("div");
  previewMetaRow.className = "campaign-meta-row";
  const previewGoalEl = document.createElement("span");
  previewGoalEl.className = "mono";
  const previewTimeEl = document.createElement("span");
  previewMetaRow.append(previewGoalEl, previewTimeEl);

  const previewCreatorEl = document.createElement("div");
  previewCreatorEl.style.fontSize = "0.76rem";
  previewCreatorEl.style.color = "var(--text-muted)";
  previewCreatorEl.textContent = `Creator: ${shortAddress(state.account)}`;

  previewBody.append(
    previewTitleEl,
    previewDescEl,
    previewTrack,
    previewMetrics,
    previewMetaRow,
    previewCreatorEl,
  );
  previewCard.append(previewCoverSlot, previewBody);

  let lastCoverKey = "";
  let imgDebounceTimer: number | undefined;

  const updateCoverIfNeeded = (): void => {
    const safeUrl = sanitizeImageUrl(imgInput.value) ?? "";
    const nextCoverKey = `${catSelect.value}|${safeUrl}`;
    if (nextCoverKey === lastCoverKey) {
      return;
    }
    lastCoverKey = nextCoverKey;
    previewCoverSlot.replaceChildren(
      createCampaignCover({
        category: catSelect.value,
        imageUrl: safeUrl,
        title: titleInput.value.trim() || "Pratinjau Kampanye",
        status: CampaignStatus.Active,
      }),
    );
  };

  const updatePreviewTextAndCounters = (): void => {
    const titleTrimmed = titleInput.value.trim();
    const descTrimmed = descInput.value.trim();
    const titleBytes = utf8ByteLength(titleTrimmed);
    const descBytes = utf8ByteLength(descTrimmed);
    const imgBytes = measureNormalizedImageUrlBytes(imgInput.value);

    if (titleGroup.counterEl) {
      titleGroup.counterEl.textContent = `${titleBytes}/${CONTRACT_LIMITS.MAX_TITLE_BYTES} byte`;
      titleGroup.counterEl.classList.toggle("is-over", titleBytes > CONTRACT_LIMITS.MAX_TITLE_BYTES);
    }
    if (descGroup.counterEl) {
      descGroup.counterEl.textContent = `${descBytes}/${CONTRACT_LIMITS.MAX_DESCRIPTION_BYTES} byte`;
      descGroup.counterEl.classList.toggle(
        "is-over",
        descBytes > CONTRACT_LIMITS.MAX_DESCRIPTION_BYTES,
      );
    }
    if (imgGroup.counterEl) {
      imgGroup.counterEl.textContent = `${imgBytes}/${CONTRACT_LIMITS.MAX_IMAGE_URL_BYTES} byte`;
      imgGroup.counterEl.classList.toggle(
        "is-over",
        imgBytes > CONTRACT_LIMITS.MAX_IMAGE_URL_BYTES,
      );
    }

    let previewGoal = parseEther("0.5");
    try {
      const normalizedGoal = normalizeDecimalInput(goalInput.value);
      if (/^\d+(\.\d+)?$/.test(normalizedGoal)) {
        const [, dec = ""] = normalizedGoal.split(".");
        if (dec.length <= 18) {
          const parsed = parseEther(normalizedGoal);
          if (parsed > 0n && parsed <= CONTRACT_LIMITS.MAX_ETH_WEI) {
            previewGoal = parsed;
          }
        }
      }
    } catch {
      // Keep default preview goal
    }

    const days = Math.min(90, Math.max(1, Number.parseInt(durInput.value || "14", 10) || 14));
    const nowSec = getEstimatedChainNow(getState());
    const estimatedDeadline = BigInt(nowSec + days * 86400);

    durHelp.textContent = `Rentang 1–90 hari • Perkiraan berakhir: ${formatDateTime(estimatedDeadline)}`;
    previewTitleEl.textContent = titleTrimmed || "Judul Kampanye Anda Akan Tampil Di Sini";
    previewDescEl.textContent =
      descTrimmed || "Ringkasan tujuan dan manfaat kampanye Anda akan tampil di kartu jelajah.";
    previewGoalEl.textContent = `Target ${formatEth(previewGoal)} ETH`;
    previewTimeEl.textContent = formatCampaignTimeLabel(
      CampaignStatus.Active,
      estimatedDeadline,
      nowSec,
    );
  };

  const errorFields: Record<string, HTMLElement> = {
    title: titleGroup.errorEl,
    category: catGroup.errorEl,
    description: descGroup.errorEl,
    imageUrl: imgGroup.errorEl,
    goalEth: goalGroup.errorEl,
    durationDays: durGroup.errorEl,
  };

  const validateForm = () => validateCreateCampaignForm({
    title: titleInput.value,
    description: descInput.value,
    category: catSelect.value,
    imageUrl: imgInput.value,
    goalEth: goalInput.value,
    durationDays: durInput.value,
  });

  const fieldEntries: [HTMLElement, string][] = [
    [titleInput, "title"],
    [catSelect, "category"],
    [descInput, "description"],
    [imgInput, "imageUrl"],
    [goalInput, "goalEth"],
    [durInput, "durationDays"],
  ];

  const touchedFields = new Set<string>();
  let submitAttempted = false;

  const syncFieldValidation = (field: HTMLElement, key: string, forceShow: boolean): void => {
    const error = errorFields[key]!;
    const message = validateForm().errors[key];
    const shouldShow = Boolean(
      message &&
        (forceShow ||
          submitAttempted ||
          touchedFields.has(key) ||
          message.includes("maksimal") ||
          message.includes("melebihi")),
    );
    error.textContent = shouldShow ? (message ?? "") : "";
    error.hidden = !shouldShow;
    field.setAttribute("aria-invalid", String(shouldShow));
  };

  for (const [field, key] of fieldEntries) {
    const error = errorFields[key]!;
    error.id = `${field.id}-error`;
    field.setAttribute("aria-describedby", error.id);
    const onFieldChange = (): void => {
      syncFieldValidation(field, key, false);
      updatePreviewTextAndCounters();
      if (field === catSelect) {
        updateCoverIfNeeded();
      } else if (field === imgInput) {
        if (imgDebounceTimer !== undefined) {
          window.clearTimeout(imgDebounceTimer);
        }
        imgDebounceTimer = window.setTimeout(() => {
          if (previewCoverSlot.isConnected) {
            updateCoverIfNeeded();
          }
        }, 300);
      }
    };
    field.addEventListener("input", onFieldChange);
    field.addEventListener("change", () => {
      touchedFields.add(key);
      onFieldChange();
    });
    field.addEventListener("blur", () => {
      touchedFields.add(key);
      syncFieldValidation(field, key, true);
    });
  }

  formCard.addEventListener("submit", (event) => {
    event.preventDefault();
    submitAttempted = true;
    const liveState = getState();
    if (isWrongNetwork(liveState)) {
      showToast({
        kind: "error",
        message: "Pindah ke jaringan yang didukung terlebih dahulu.",
      });
      return;
    }

    const validation = validateForm();
    for (const [field, key] of fieldEntries) {
      touchedFields.add(key);
      syncFieldValidation(field, key, true);
    }
    if (!validation.valid || !validation.data) {
      formCard.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    const payload = validation.data;
    void runContractTransaction({
      account: state.account,
      chainId: state.activeChainId,
      awaitingMessage: "Menunggu konfirmasi pembuatan kampanye di MetaMask...",
      successMessage: "Kampanye berhasil dipublikasikan di blockchain!",
      triggerBtn: submitBtn,
      sendTx: (account) => sendCreateCampaignTx(state.activeChainId, account, payload),
      onConfirmed: async (receipt) => {
        const campaignId = createdCampaignId(receipt, state.activeChainId);
        await refreshCampaigns();
        if (container.isConnected && getState().activeChainId === state.activeChainId) {
          handlers.onNavigate(campaignId === null ? "#/" : `#/campaign/${campaignId}`);
        }
      },
    });
  });

  previewWrap.append(previewHeading, previewCard);
  layout.append(formCard, previewWrap);
  container.appendChild(layout);

  updateCoverIfNeeded();
  updatePreviewTextAndCounters();
  return container;
}

function createFieldGroup(
  labelText: string,
  inputId: string,
  initialCounter?: string,
): {
  group: HTMLElement;
  counterEl: HTMLElement | null;
  errorEl: HTMLElement;
} {
  const group = document.createElement("div");
  group.className = "form-group";

  const labelRow = document.createElement("div");
  labelRow.className = "form-label-row";

  const label = document.createElement("label");
  label.className = "form-label";
  label.htmlFor = inputId;
  label.textContent = labelText;
  labelRow.appendChild(label);

  let counterEl: HTMLElement | null = null;
  if (initialCounter !== undefined) {
    counterEl = document.createElement("span");
    counterEl.className = "form-counter mono";
    counterEl.textContent = initialCounter;
    labelRow.appendChild(counterEl);
  }

  const errorEl = document.createElement("div");
  errorEl.className = "form-error";
  errorEl.hidden = true;

  group.append(labelRow, errorEl);
  return { group, counterEl, errorEl };
}
