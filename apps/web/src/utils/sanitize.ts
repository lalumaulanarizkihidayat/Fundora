const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const utf8Encoder = new TextEncoder();

/**
 * Escapes untrusted strings (e.g. on-chain campaign fields) before safe HTML interpolation.
 */
export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Validates that an external image URL uses only http(s) to block javascript:/data: XSS vectors.
 */
export function sanitizeImageUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Computes UTF-8 byte length to match Solidity's `bytes(str).length` checks.
 */
export function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}
