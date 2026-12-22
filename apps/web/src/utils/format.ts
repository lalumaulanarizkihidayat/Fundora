import { formatEther } from "ethers";
import { CampaignStatus, type CampaignCategory } from "../types/fundora";

export interface StatusMeta {
  label: string;
  className: string;
  progressClass: string;
}

export interface CategoryMeta {
  value: CampaignCategory;
  label: string;
  gradient: string;
}

export const CATEGORY_OPTIONS: readonly CategoryMeta[] = [
  {
    value: "education",
    label: "Pendidikan",
    gradient: "linear-gradient(135deg, #0d9488, #2563eb)",
  },
  {
    value: "health",
    label: "Kesehatan",
    gradient: "linear-gradient(135deg, #059669, #10b981)",
  },
  {
    value: "social",
    label: "Sosial",
    gradient: "linear-gradient(135deg, #0284c7, #38bdf8)",
  },
  {
    value: "technology",
    label: "Teknologi",
    gradient: "linear-gradient(135deg, #0f172a, #0d9488)",
  },
  {
    value: "environment",
    label: "Lingkungan",
    gradient: "linear-gradient(135deg, #15803d, #14b8a6)",
  },
  {
    value: "other",
    label: "Lainnya",
    gradient: "linear-gradient(135deg, #334155, #64748b)",
  },
];

const STATUS_META_MAP: Record<CampaignStatus, StatusMeta> = {
  [CampaignStatus.Active]: {
    label: "Aktif",
    className: "status-active",
    progressClass: "",
  },
  [CampaignStatus.Successful]: {
    label: "Berhasil",
    className: "status-successful",
    progressClass: "",
  },
  [CampaignStatus.Failed]: {
    label: "Gagal",
    className: "status-failed",
    progressClass: "is-failed",
  },
  [CampaignStatus.Cancelled]: {
    label: "Dibatalkan",
    className: "status-cancelled",
    progressClass: "is-cancelled",
  },
  [CampaignStatus.Withdrawn]: {
    label: "Dicairkan",
    className: "status-withdrawn",
    progressClass: "",
  },
};

export function getStatusMeta(status: CampaignStatus): StatusMeta {
  return STATUS_META_MAP[status] ?? STATUS_META_MAP[CampaignStatus.Active];
}

export function getCategoryMeta(category: string): CategoryMeta {
  const normalized = category.trim().toLowerCase();
  return (
    CATEGORY_OPTIONS.find((item) => item.value === normalized) ??
    CATEGORY_OPTIONS[CATEGORY_OPTIONS.length - 1]!
  );
}

/**
 * Formats wei (`bigint`) into a clean ETH string with up to `maxDecimals` decimals.
 */
export function formatEth(wei: bigint, maxDecimals = 4): string {
  if (wei === 0n) {
    return "0";
  }

  const isNegative = wei < 0n;
  const absWei = isNegative ? -wei : wei;
  const raw = formatEther(absWei);
  const [intPart = "0", fracPart = ""] = raw.split(".");

  if (maxDecimals <= 0) {
    return `${isNegative ? "-" : ""}${intPart}`;
  }

  const trimmedFrac = fracPart.slice(0, maxDecimals).replace(/0+$/, "");
  if (intPart === "0" && !trimmedFrac) {
    const threshold = `0.${"0".repeat(maxDecimals - 1)}1`;
    return isNegative ? `> -${threshold}` : `< ${threshold}`;
  }

  const formatted = trimmedFrac ? `${intPart}.${trimmedFrac}` : intPart;
  return isNegative ? `-${formatted}` : formatted;
}

export function shortAddress(address: string): string {
  if (address.length < 10) {
    return address;
  }
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Calculates funding progress percentage with 0.1% precision.
 * Never rounds up to 100% while raised < goal so all-or-nothing status stays accurate.
 */
export function calculateProgressPercent(raised: bigint, goal: bigint): number {
  if (goal <= 0n || raised <= 0n) {
    return 0;
  }

  const tenths = (raised * 1000n) / goal;
  if (raised < goal) {
    if (tenths === 0n) {
      return 0.1;
    }
    const capped = tenths > 999n ? 999n : tenths;
    return Number(capped) / 10;
  }

  const safeTenths = tenths > 9_999_999n ? 9_999_999n : tenths;
  return Number(safeTenths) / 10;
}

export function formatTimeLeft(deadlineSec: bigint, referenceNowSec: number): string {
  const diff = Number(deadlineSec) - referenceNowSec;
  if (!Number.isFinite(diff)) {
    return "Waktu tidak valid";
  }
  if (diff <= 0) {
    return "Waktu berakhir";
  }

  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = Math.floor(diff % 60);

  if (days > 0) {
    return hours > 0 ? `${days} hari ${hours} jam lagi` : `${days} hari lagi`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} jam ${minutes} menit lagi` : `${hours} jam lagi`;
  }
  if (minutes > 0) {
    return `${minutes} menit lagi`;
  }
  return `${Math.max(1, seconds)} detik lagi`;
}

/**
 * Returns status-aware time text so Cancelled/Withdrawn campaigns never show a live countdown.
 */
export function formatCampaignTimeLabel(
  status: CampaignStatus,
  deadlineSec: bigint,
  referenceNowSec: number,
): string {
  switch (status) {
    case CampaignStatus.Active:
      return formatTimeLeft(deadlineSec, referenceNowSec);
    case CampaignStatus.Successful:
      return "Target tercapai";
    case CampaignStatus.Withdrawn:
      return "Dana dicairkan";
    case CampaignStatus.Cancelled:
      return "Dibatalkan";
    case CampaignStatus.Failed:
      return "Waktu berakhir";
    default:
      return formatTimeLeft(deadlineSec, referenceNowSec);
  }
}

export function formatDateTime(unixSeconds: number | bigint): string {
  const ms = Number(unixSeconds) * 1000;
  if (!Number.isFinite(ms)) {
    return "Tanggal tidak valid";
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return "Tanggal tidak valid";
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
