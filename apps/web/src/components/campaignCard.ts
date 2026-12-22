import type { Campaign } from "../types/fundora";
import {
  calculateProgressPercent,
  formatCampaignTimeLabel,
  formatEth,
  getCategoryMeta,
  getStatusMeta,
  shortAddress,
} from "../utils/format";
import { sanitizeImageUrl } from "../utils/sanitize";

function createCategorySvg(category: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "campaign-cover-icon");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(ns, "path");
  switch (category.toLowerCase()) {
    case "education":
      path.setAttribute("d", "M22 10L12 5 2 10l10 5 10-5zM6 12v5c3 2 9 2 12 0v-5");
      break;
    case "health":
      path.setAttribute("d", "M12 21s-7-4.5-9-9.5C1.5 7.5 4.5 4 8 4c2 0 3.2 1 4 2.2C12.8 5 14 4 16 4c3.5 0 6.5 3.5 5 7.5-2 5-9 9.5-9 9.5z");
      break;
    case "environment":
      path.setAttribute("d", "M11 20A7 7 0 0 1 4 13C4 7 11 3 20 3c0 9-4 17-9 17zm0 0v-7");
      break;
    case "technology":
      path.setAttribute("d", "M9 3h6v4H9zM4 11h16v6H4zM8 21h8M12 17v4");
      break;
    case "social":
      path.setAttribute("d", "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87");
      break;
    default:
      path.setAttribute("d", "M12 2l3 7h7l-5.5 4.2 2 6.8L12 16l-6.5 4 2-6.8L2 9h7z");
      break;
  }

  svg.appendChild(path);
  return svg;
}

export function createCampaignCover(
  campaign: Pick<Campaign, "category" | "imageUrl" | "title" | "status">,
  extraClass = "",
): HTMLElement {
  const categoryMeta = getCategoryMeta(campaign.category);
  const statusMeta = getStatusMeta(campaign.status);

  const cover = document.createElement("div");
  cover.className = `campaign-cover ${extraClass}`.trim();
  cover.style.background = categoryMeta.gradient;

  const placeholder = document.createElement("div");
  placeholder.className = "campaign-cover-placeholder";
  placeholder.appendChild(createCategorySvg(campaign.category));
  const label = document.createElement("span");
  label.style.fontSize = "0.82rem";
  label.style.fontWeight = "600";
  label.textContent = categoryMeta.label;
  placeholder.appendChild(label);

  const safeUrl = sanitizeImageUrl(campaign.imageUrl);
  if (safeUrl) {
    const img = document.createElement("img");
    img.src = safeUrl;
    img.alt = campaign.title;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      img.remove();
      cover.prepend(placeholder);
    });
    cover.appendChild(img);
  } else {
    cover.appendChild(placeholder);
  }

  const badges = document.createElement("div");
  badges.className = "campaign-cover-badges";

  const catBadge = document.createElement("span");
  catBadge.className = "category-badge";
  catBadge.textContent = categoryMeta.label;

  const statBadge = document.createElement("span");
  statBadge.className = `status-badge ${statusMeta.className}`;
  statBadge.textContent = statusMeta.label;

  badges.append(catBadge, statBadge);
  cover.appendChild(badges);

  return cover;
}

export function createCampaignCard(
  campaign: Campaign,
  chainTimestamp: number,
  clickable = true,
): HTMLElement {
  const card = clickable ? document.createElement("a") : document.createElement("article");
  card.className = "campaign-card fade-in";
  if (clickable && card instanceof HTMLAnchorElement) {
    card.href = `#/campaign/${campaign.id.toString()}`;
  }

  const statusMeta = getStatusMeta(campaign.status);
  const progress = calculateProgressPercent(campaign.totalRaised, campaign.goal);
  const clampedWidth = Math.min(100, Math.max(0, progress));

  const cover = createCampaignCover(campaign);

  const body = document.createElement("div");
  body.className = "campaign-body";

  const title = document.createElement("h3");
  title.className = "campaign-title";
  title.textContent = campaign.title;

  const desc = document.createElement("p");
  desc.className = "campaign-desc";
  desc.textContent = campaign.description;

  const progressTrack = document.createElement("div");
  progressTrack.className = "progress-track";
  const progressFill = document.createElement("div");
  progressFill.className = `progress-fill ${statusMeta.progressClass}`.trim();
  progressFill.style.width = `${clampedWidth}%`;
  progressTrack.appendChild(progressFill);

  const metrics = document.createElement("div");
  metrics.className = "campaign-metrics";

  const raised = document.createElement("span");
  raised.className = "campaign-raised mono";
  raised.textContent = `${formatEth(campaign.totalRaised)} ETH`;

  const pct = document.createElement("span");
  pct.className = "mono";
  pct.style.color = "var(--text-muted)";
  pct.style.fontWeight = "600";
  pct.textContent = `${progress}%`;

  metrics.append(raised, pct);

  const metaRow = document.createElement("div");
  metaRow.className = "campaign-meta-row";

  const goalText = document.createElement("span");
  goalText.className = "mono";
  goalText.textContent = `Target ${formatEth(campaign.goal)} ETH`;

  const timeText = document.createElement("span");
  timeText.textContent = formatCampaignTimeLabel(
    campaign.status,
    campaign.deadline,
    chainTimestamp,
  );

  metaRow.append(goalText, timeText);

  const creatorLine = document.createElement("div");
  creatorLine.style.fontSize = "0.76rem";
  creatorLine.style.color = "var(--text-muted)";
  creatorLine.textContent = `Creator: ${shortAddress(campaign.creator)}`;

  body.append(title, desc, progressTrack, metrics, metaRow, creatorLine);
  card.append(cover, body);

  return card;
}

export function createSkeletonGrid(count = 6): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "campaign-grid";

  for (let i = 0; i < count; i++) {
    const card = document.createElement("div");
    card.className = "campaign-card";

    const cover = document.createElement("div");
    cover.className = "skeleton-box";
    cover.style.aspectRatio = "16 / 9";
    cover.style.borderRadius = "0";

    const body = document.createElement("div");
    body.className = "campaign-body";

    const line1 = document.createElement("div");
    line1.className = "skeleton-box";
    line1.style.height = "20px";
    line1.style.width = "82%";

    const line2 = document.createElement("div");
    line2.className = "skeleton-box";
    line2.style.height = "14px";
    line2.style.width = "100%";

    const line3 = document.createElement("div");
    line3.className = "skeleton-box";
    line3.style.height = "8px";
    line3.style.width = "100%";
    line3.style.marginTop = "8px";

    const line4 = document.createElement("div");
    line4.className = "skeleton-box";
    line4.style.height = "16px";
    line4.style.width = "55%";

    body.append(line1, line2, line3, line4);
    card.append(cover, body);
    grid.appendChild(card);
  }

  return grid;
}
