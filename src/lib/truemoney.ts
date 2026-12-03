/**
 * Pure helpers for TrueMoney Angpao top-ups.
 *
 * Kept free of Next.js / Supabase imports so the money-parsing and voucher
 * validation rules can be unit-tested in isolation.
 */

const MAX_VOUCHER_LENGTH = 256;
const MAX_AMOUNT_BAHT = 1_000_000;

/**
 * Accept the official gift URL or the bare voucher hash.
 * Returns the normalized bearer code, or null when the input is not safe to use.
 *
 * The code is a bearer instrument: callers must never log or persist it.
 */
export function normalizeVoucher(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let value = input.trim();
  if (!value || value.length > 2048) return null;

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    if (host !== "gift.truemoney.com" && host !== "www.gift.truemoney.com") return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return validVoucherCode(url.searchParams.get("v") ?? "");
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  return validVoucherCode(value);
}

function validVoucherCode(input: string): string | null {
  const code = input.trim();
  if (!code || code.length > MAX_VOUCHER_LENGTH) return null;
  // Printable ASCII only; no whitespace, control characters, URLs or path/query
  // delimiters. The upstream library accepts a hash, not an arbitrary URL.
  if (!/^[\x21-\x7e]+$/.test(code)) return null;
  if (/^https?:\/\//i.test(code)) return null;
  if (/[\/\\?#&]/.test(code)) return null;
  return code;
}

/**
 * Canonicalize a TrueMoney decimal-baht amount to exactly two decimals.
 * Returns null for malformed, non-positive, over-precision or absurd values.
 * String parsing is intentional: money must not pass through binary floats.
 */
export function parseBahtAmount(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;

  const text = String(value).trim();
  const match = /^(0|[1-9]\d{0,6})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;

  const whole = match[1];
  const satang = (match[2] ?? "").padEnd(2, "0");
  if (whole === "0" && satang === "00") return null;
  if (whole.length > 7) return null;
  if (whole === String(MAX_AMOUNT_BAHT) && satang !== "00") return null;
  if (Number(whole) > MAX_AMOUNT_BAHT) return null;

  return `${whole}.${satang}`;
}

/** Build the self-hosted service's POST /api endpoint without allowing odd URL schemes. */
export function angpaoApiEndpoint(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/api`;
    return url.toString();
  } catch {
    return null;
  }
}

export type AngpaoProviderPayload = {
  success?: boolean;
  code?: string;
  message?: string;
  data?: {
    amount?: unknown;
    name?: unknown;
  } | null;
};

export function providerCode(payload: AngpaoProviderPayload | null): string {
  const code = payload?.code;
  return typeof code === "string" && code.trim() ? code.trim().slice(0, 80) : "CLAIM_FAILED";
}

export function providerMessage(payload: AngpaoProviderPayload | null): string {
  const message = payload?.message;
  return typeof message === "string" && message.trim()
    ? message.trim().slice(0, 500)
    : "TrueMoney ไม่สามารถรับซองนี้ได้";
}

/** A provider success is trusted only when it carries a valid positive amount. */
export function providerSuccessAmount(payload: AngpaoProviderPayload | null): string | null {
  if (!payload || payload.success !== true || payload.code !== "SUCCESS") return null;
  return parseBahtAmount(payload.data?.amount);
}

/**
 * Resolve the merchant wallet from the admin setting first, then the optional
 * deployment fallback. Empty/invalid values never reach the Angpao service.
 */
export function resolveReceiverPhone(setting: unknown, envFallback?: string): string | null {
  const fromSetting = typeof setting === "string" ? setting.trim() : "";
  const fromEnv = typeof envFallback === "string" ? envFallback.trim() : "";
  const phone = fromSetting || fromEnv;
  return /^0\d{9}$/.test(phone) ? phone : null;
}
