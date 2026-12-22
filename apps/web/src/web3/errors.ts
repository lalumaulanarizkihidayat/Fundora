import { Interface } from "ethers";
import fundoraAbi from "../contracts/abi.json";

const fundoraInterface = new Interface(fundoraAbi);

const CUSTOM_ERROR_MESSAGES: Record<string, string> = {
  CampaignNotFound: "Kampanye tidak ditemukan di blockchain.",
  CampaignNotActive: "Kampanye sudah berakhir atau dibatalkan.",
  CampaignNotSuccessful:
    "Dana belum memenuhi syarat pencairan (target belum tercapai atau batas waktu belum lewat).",
  RefundNotAvailable: "Refund hanya tersedia untuk kampanye yang gagal atau dibatalkan.",
  NothingToRefund: "Tidak ada saldo donasi Anda yang dapat di-refund pada kampanye ini.",
  NotCreator: "Hanya pembuat kampanye yang dapat melakukan tindakan ini.",
  InvalidTitle: "Judul wajib diisi (maksimal 100 byte).",
  InvalidDescription: "Deskripsi wajib diisi (maksimal 500 byte).",
  InvalidCategory: "Kategori kampanye tidak valid.",
  InvalidImageUrl: "URL gambar terlalu panjang atau tidak valid.",
  GoalTooLow: "Target dana minimal adalah 0.01 ETH.",
  InvalidDuration: "Durasi kampanye harus antara 1 hingga 90 hari.",
  DonationTooLow: "Nominal donasi minimal adalah 0.001 ETH.",
  TransferFailed: "Pengiriman ETH ke alamat penerima gagal.",
  ReentrancyGuardReentrantCall: "Permintaan transaksi bersamaan ditolak demi keamanan kontrak.",
};

interface EthersErrorLike {
  code?: string | number;
  data?: unknown;
  reason?: string;
  shortMessage?: string;
  message?: string;
  info?: {
    error?: unknown;
  };
  error?: unknown;
  cause?: unknown;
}

function findRevertDataRecursive(node: unknown, depth = 0): string | null {
  if (depth > 7 || node === null || node === undefined) {
    return null;
  }
  if (typeof node === "string") {
    return /^0x[0-9a-fA-F]{8,}$/.test(node) ? node : null;
  }
  if (typeof node !== "object") {
    return null;
  }

  const record = node as Record<string, unknown>;
  for (const key of ["data", "error", "info", "cause", "originalError"]) {
    if (key in record) {
      const found = findRevertDataRecursive(record[key], depth + 1);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

function collectErrorMessages(node: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 7 || node === null || node === undefined) {
    return out;
  }
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (typeof node !== "object") {
    return out;
  }

  const record = node as Record<string, unknown>;
  for (const key of ["reason", "shortMessage", "message"]) {
    if (typeof record[key] === "string") {
      out.push(record[key]);
    }
  }
  for (const key of ["error", "info", "data", "cause", "originalError"]) {
    if (key in record && typeof record[key] === "object") {
      collectErrorMessages(record[key], depth + 1, out);
    }
  }
  return out;
}

function findNumericCodeRecursive(node: unknown, targetCode: number, depth = 0): boolean {
  if (depth > 7 || !node || typeof node !== "object") {
    return false;
  }
  const record = node as Record<string, unknown>;
  if (record.code === targetCode) {
    return true;
  }
  for (const key of ["error", "info", "data", "cause", "originalError"]) {
    if (key in record && findNumericCodeRecursive(record[key], targetCode, depth + 1)) {
      return true;
    }
  }
  return false;
}

export type ErrorContext = "tx" | "read";

/**
 * Translates ethers.js v6 / MetaMask / Solidity custom errors into user-friendly Indonesian messages.
 */
export function mapWeb3Error(error: unknown, context: ErrorContext = "tx"): string {
  const defaultFallback =
    context === "read"
      ? "Gagal memuat data dari blockchain. Pastikan node RPC aktif lalu coba lagi."
      : "Terjadi kesalahan saat memproses transaksi. Silakan coba lagi.";

  if (!error || typeof error !== "object") {
    return defaultFallback;
  }

  const err = error as EthersErrorLike;

  // MetaMask user rejection
  if (err.code === "ACTION_REJECTED" || findNumericCodeRecursive(err, 4001)) {
    return "Transaksi dibatalkan di MetaMask.";
  }

  // MetaMask pending request already open
  if (findNumericCodeRecursive(err, -32002)) {
    return "Permintaan MetaMask masih menunggu konfirmasi. Buka ekstensi MetaMask Anda terlebih dahulu.";
  }

  // Insufficient ETH balance
  if (err.code === "INSUFFICIENT_FUNDS") {
    return "Saldo ETH di wallet tidak mencukupi (termasuk biaya gas). Jika di Hardhat Local, impor akun uji Hardhat ke MetaMask.";
  }

  // Nonce / replacement errors
  if (err.code === "NONCE_EXPIRED") {
    return "Nonce MetaMask tidak sinkron dengan blockchain. Di MetaMask buka Settings → Advanced → Clear activity tab data, lalu coba lagi.";
  }
  if (err.code === "REPLACEMENT_UNDERPRICED") {
    return "Transaksi sebelumnya masih tertunda di MetaMask. Tunggu selesai atau percepat di MetaMask.";
  }
  if (err.code === "TRANSACTION_REPLACED") {
    return "Transaksi digantikan atau dibatalkan di wallet Anda.";
  }

  // Try decoding Solidity custom error selector via Fundora ABI (handles nested Hardhat/MetaMask errors)
  const revertData = findRevertDataRecursive(err);
  if (revertData) {
    try {
      const parsed = fundoraInterface.parseError(revertData);
      if (parsed && parsed.name in CUSTOM_ERROR_MESSAGES) {
        return CUSTOM_ERROR_MESSAGES[parsed.name]!;
      }
    } catch {
      // Fallback to string matching below
    }
  }

  // Fallback: match custom error name inside collected error messages
  const combinedMessage = collectErrorMessages(err).join(" ");
  const lowerMessage = combinedMessage.toLowerCase();

  for (const [errorName, indonesianMessage] of Object.entries(CUSTOM_ERROR_MESSAGES)) {
    if (combinedMessage.includes(errorName)) {
      return indonesianMessage;
    }
  }

  if (lowerMessage.includes("user rejected") || lowerMessage.includes("user denied")) {
    return "Transaksi dibatalkan di MetaMask.";
  }

  if (lowerMessage.includes("already pending")) {
    return "Permintaan MetaMask masih menunggu konfirmasi. Buka ekstensi MetaMask Anda terlebih dahulu.";
  }

  // Hardhat local node restarted while MetaMask kept old cached nonce
  if (
    lowerMessage.includes("nonce too high") ||
    lowerMessage.includes("nonce too low") ||
    lowerMessage.includes("invalid nonce") ||
    lowerMessage.includes("nonce has already been used") ||
    lowerMessage.includes("expected nonce")
  ) {
    return "Nonce MetaMask tidak sinkron dengan blockchain lokal (biasanya setelah restart Hardhat node). Di MetaMask buka Settings → Advanced → Clear activity tab data, lalu coba lagi.";
  }

  // Matches both standard "insufficient funds" and Hardhat's "Sender doesn't have enough funds to send tx"
  if (
    lowerMessage.includes("insufficient funds") ||
    lowerMessage.includes("enough funds") ||
    lowerMessage.includes("exceeds balance")
  ) {
    return "Saldo ETH di wallet tidak mencukupi (termasuk biaya gas). Jika di Hardhat Local, impor akun uji Hardhat ke MetaMask.";
  }

  // Empty bytecode / contract not deployed at configured address (e.g. restarted Hardhat node)
  if (
    err.code === "BAD_DATA" ||
    lowerMessage.includes("could not decode result data")
  ) {
    return "Kontrak Fundora belum ditemukan di jaringan ini. Pastikan smart contract sudah di-deploy.";
  }

  if (
    lowerMessage.includes("429") ||
    lowerMessage.includes("too many requests") ||
    lowerMessage.includes("rate limit")
  ) {
    return "Server RPC sedang sibuk (batas permintaan tercapai). Tunggu beberapa detik lalu coba lagi.";
  }

  if (
    err.code === "NETWORK_ERROR" ||
    err.code === "TIMEOUT" ||
    err.code === "SERVER_ERROR" ||
    combinedMessage.includes("ECONNREFUSED") ||
    combinedMessage.includes("Failed to fetch") ||
    lowerMessage.includes("err_connection_refused") ||
    lowerMessage.includes("could not detect network") ||
    lowerMessage.includes("could not fetch chain id") ||
    lowerMessage.includes("networkerror")
  ) {
    return "Tidak dapat terhubung ke node RPC Ethereum. Pastikan jaringan (atau npm run chain) aktif lalu coba lagi.";
  }

  // Pass through explicit Indonesian validation/wallet/RPC messages thrown locally
  if (
    err.message &&
    (err.message.includes("MetaMask") ||
      err.message.includes("Kontrak Fundora") ||
      err.message.includes("Jaringan ") ||
      err.message.includes("Transaksi gagal") ||
      err.message.includes("Saldo ETH") ||
      err.message.includes("Rentang blok log") ||
      err.message.includes("Blok terbaru") ||
      err.message.includes("Konfirmasi blok"))
  ) {
    return err.message;
  }

  return defaultFallback;
}
