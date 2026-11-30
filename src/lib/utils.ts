import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return "-";
  return new Intl.NumberFormat("en-US").format(n);
}

export function thb(n: number | null | undefined) {
  if (n === null || n === undefined) return "-";
  return new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(n);
}

export const TIER_ORDER = ["common", "uncommon", "rare", "ultra", "illustration", "secret"] as const;

export function uid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function sha256Hex(file: File) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timeLeft(iso: string, now: number = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "00:00";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function promptPayPayload(target: string, amount: number) {
  const sanitized = target.replace(/[^0-9]/g, "");
  let targetField = "";
  if (sanitized.length === 13) targetField = f("02", sanitized);
  else targetField = f("01", f("0066", sanitized.replace(/^0/, "")));
  const merchant = f("00", "01") + f("01", "11") + f("29", targetField) + f("5802", "TH") + f("5303", "764");
  const withAmount = merchant + f("54", amount.toFixed(2));
  const body = f("00", "01") + f("01", "12") + withAmount;
  return body + f("63", crc16(body));
}

function f(id: string, value: string) {
  return id + String(value.length).padStart(2, "0") + value;
}

function crc16(input: string) {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Locale-aware timestamp without seconds — cleaner on narrow phone rows. */
export function fmtDateTime(iso: string | Date, locale = "th-TH") {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleString(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
