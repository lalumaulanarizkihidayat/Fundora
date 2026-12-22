import { MaxUint256, parseEther } from "ethers";
import { CATEGORY_OPTIONS } from "./format";
import { sanitizeImageUrl, utf8ByteLength } from "./sanitize";

export const CONTRACT_LIMITS = {
  MIN_GOAL_WEI: parseEther("0.01"),
  MIN_DONATION_WEI: parseEther("0.001"),
  MAX_ETH_WEI: MaxUint256,
  MIN_DURATION_DAYS: 1,
  MAX_DURATION_DAYS: 90,
  MIN_TITLE_BYTES: 5,
  MAX_TITLE_BYTES: 100,
  MIN_DESCRIPTION_BYTES: 20,
  MAX_DESCRIPTION_BYTES: 500,
  MAX_IMAGE_URL_BYTES: 250,
} as const;

export interface CreateCampaignInput {
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  goalEth: string;
  durationDays: string;
}

export interface ValidatedCreateCampaign {
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  goalWei: bigint;
  durationDays: bigint;
}

export interface ValidationResult<T> {
  valid: boolean;
  data?: T;
  errors: Record<string, string>;
}

const VALID_CATEGORIES = new Set<string>(CATEGORY_OPTIONS.map((c) => c.value));

/**
 * Normalizes decimal input so Indonesian comma decimals (e.g. "0,05") work seamlessly.
 */
export function normalizeDecimalInput(raw: string): string {
  return raw.trim().replace(",", ".");
}

/**
 * Computes byte length using the same URL normalization applied at submit time.
 */
export function measureNormalizedImageUrlBytes(rawUrl: string): number {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return 0;
  }
  const normalized = sanitizeImageUrl(trimmed);
  return utf8ByteLength(normalized ?? trimmed);
}

function parseEthInput(raw: string): { wei?: bigint; error?: string } {
  const normalized = normalizeDecimalInput(raw);
  if (!normalized || !/^\d+(\.\d+)?$/.test(normalized)) {
    return { error: "Masukkan nominal ETH yang valid (contoh: 0.05)." };
  }

  const [, decimals = ""] = normalized.split(".");
  if (decimals.length > 18) {
    return { error: "Nominal ETH maksimal memiliki 18 angka di belakang koma." };
  }

  try {
    const wei = parseEther(normalized);
    if (wei > CONTRACT_LIMITS.MAX_ETH_WEI) {
      return { error: "Nominal ETH melebihi kapasitas kontrak." };
    }
    return { wei };
  } catch {
    return { error: "Format nominal ETH tidak valid." };
  }
}

export function validateCreateCampaignForm(
  input: CreateCampaignInput,
): ValidationResult<ValidatedCreateCampaign> {
  const errors: Record<string, string> = {};

  const title = input.title.trim();
  const titleBytes = utf8ByteLength(title);
  if (titleBytes < CONTRACT_LIMITS.MIN_TITLE_BYTES) {
    errors.title = `Judul minimal ${CONTRACT_LIMITS.MIN_TITLE_BYTES} byte.`;
  } else if (titleBytes > CONTRACT_LIMITS.MAX_TITLE_BYTES) {
    errors.title = `Judul maksimal ${CONTRACT_LIMITS.MAX_TITLE_BYTES} byte.`;
  }

  const description = input.description.trim();
  const descBytes = utf8ByteLength(description);
  if (descBytes < CONTRACT_LIMITS.MIN_DESCRIPTION_BYTES) {
    errors.description = `Deskripsi minimal ${CONTRACT_LIMITS.MIN_DESCRIPTION_BYTES} byte.`;
  } else if (descBytes > CONTRACT_LIMITS.MAX_DESCRIPTION_BYTES) {
    errors.description = `Deskripsi maksimal ${CONTRACT_LIMITS.MAX_DESCRIPTION_BYTES} byte.`;
  }

  const category = input.category.trim();
  if (!VALID_CATEGORIES.has(category)) {
    errors.category = "Pilih kategori kampanye yang valid.";
  }

  const rawImageUrl = input.imageUrl.trim();
  let imageUrl = "";
  if (rawImageUrl.length > 0) {
    const safeUrl = sanitizeImageUrl(rawImageUrl);
    if (!safeUrl) {
      errors.imageUrl = "URL gambar harus diawali https:// atau http:// yang valid.";
    } else if (utf8ByteLength(safeUrl) > CONTRACT_LIMITS.MAX_IMAGE_URL_BYTES) {
      errors.imageUrl = `URL gambar maksimal ${CONTRACT_LIMITS.MAX_IMAGE_URL_BYTES} byte.`;
    } else {
      imageUrl = safeUrl;
    }
  }

  let goalWei = 0n;
  const parsedGoal = parseEthInput(input.goalEth);
  if (parsedGoal.error || parsedGoal.wei === undefined) {
    errors.goalEth =
      parsedGoal.error === "Masukkan nominal ETH yang valid (contoh: 0.05)."
        ? "Masukkan target dana ETH yang valid (contoh: 0.5)."
        : (parsedGoal.error ?? "Format target ETH tidak valid.");
  } else if (parsedGoal.wei < CONTRACT_LIMITS.MIN_GOAL_WEI) {
    errors.goalEth = "Target dana minimal 0.01 ETH.";
  } else {
    goalWei = parsedGoal.wei;
  }

  const rawDuration = input.durationDays.trim();
  const durationNum = Number(rawDuration);
  if (
    !rawDuration ||
    !/^\d+$/.test(rawDuration) ||
    !Number.isInteger(durationNum) ||
    durationNum < CONTRACT_LIMITS.MIN_DURATION_DAYS ||
    durationNum > CONTRACT_LIMITS.MAX_DURATION_DAYS
  ) {
    errors.durationDays = "Durasi harus bilangan bulat antara 1 hingga 90 hari.";
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    data: {
      title,
      description,
      category,
      imageUrl,
      goalWei,
      durationDays: BigInt(durationNum),
    },
  };
}

export function validateDonationAmount(rawEth: string): ValidationResult<bigint> {
  const parsed = parseEthInput(rawEth);
  if (parsed.error || parsed.wei === undefined) {
    return {
      valid: false,
      errors: { amount: parsed.error ?? "Format nominal ETH tidak valid." },
    };
  }

  if (parsed.wei < CONTRACT_LIMITS.MIN_DONATION_WEI) {
    return {
      valid: false,
      errors: { amount: "Donasi minimal 0.001 ETH." },
    };
  }

  return { valid: true, data: parsed.wei, errors: {} };
}
