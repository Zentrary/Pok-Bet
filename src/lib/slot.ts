/**
 * "มังกรทองคำ" (Golden Dragon) slot — display metadata only.
 *
 * The maths lives in Postgres (see supabase/migrations/20261202001800_round78_slot_cascade.sql).
 * Nothing here decides an outcome: the browser draws the paytable, the ladder and the labels.
 *
 * Systems, matching what a modern provider cabinet ships:
 *   * 5×3, 20 fixed paylines, left-to-right
 *   * cascading reels — winners are removed, the rest drop, the grid is re-checked
 *   * multiplier ladder per chain: base ×1→×5, free spins ×2→×20 and it carries across spins
 *   * gold-framed symbols on reels 2–4 turn into wilds after they win (they stay, the win pays)
 *   * 3+ scatters → 10 free spins, +2 per extra scatter, retrigger +2 per extra scatter (cap 40)
 *   * buy the feature for 28× stake
 */
export type SlotSymbol = {
  code: string;
  image: string;
  th: string;
  en: string;
  /** multiplier of the stake for 3 / 4 / 5 on a line (scatter pays anywhere) */
  pays: [number, number, number];
  tier: "low" | "mid" | "high" | "special";
};

export const SLOT_SYMBOLS: SlotSymbol[] = [
  { code: "coin", image: "/slot/coin.webp", th: "เหรียญทอง", en: "Gold coin", pays: [0.1414, 0.3589, 1.0642], tier: "low" },
  { code: "lantern", image: "/slot/lantern.webp", th: "โคมแดง", en: "Lantern", pays: [0.1414, 0.3589, 1.0642], tier: "low" },
  { code: "fan", image: "/slot/fan.webp", th: "พัดหยก", en: "Jade fan", pays: [0.1768, 0.4264, 1.4182], tier: "low" },
  { code: "cracker", image: "/slot/cracker.webp", th: "ประทัด", en: "Firecracker", pays: [0.213, 0.5642, 1.7736], tier: "mid" },
  { code: "ingot", image: "/slot/ingot.webp", th: "ทองแท่ง", en: "Gold ingot", pays: [0.2862, 0.7093, 2.1238], tier: "mid" },
  { code: "koi", image: "/slot/koi.webp", th: "ปลาโกย", en: "Koi", pays: [0.4272, 1.0642, 3.5387], tier: "mid" },
  { code: "pagoda", image: "/slot/pagoda.webp", th: "เจดีย์", en: "Pagoda", pays: [0.7093, 2.1238, 7.0867], tier: "high" },
  { code: "dragon", image: "/slot/dragon.webp", th: "มังกรเขียว", en: "Dragon", pays: [1.0642, 3.5387, 14.1641], tier: "high" },
  { code: "emperor", image: "/slot/emperor.webp", th: "มังกรจักรพรรดิ", en: "Emperor dragon", pays: [2.1238, 7.0867, 35.412], tier: "high" },
  { code: "wild", image: "/slot/wild.webp", th: "ไวลด์ทอง", en: "Golden wild", pays: [1.4182, 5.6669, 28.3346], tier: "special" },
  { code: "gong", image: "/slot/gong.webp", th: "ฆ้องโชค", en: "Fortune gong", pays: [1.4182, 7.0867, 35.412], tier: "special" },
];

export const SLOT_BY_CODE: Record<string, SlotSymbol> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.code, s]),
);

export const SLOT_META = {
  slug: "dragon-slot",
  game: "dragon-gold",
  nameTh: "มังกรทองคำ",
  nameEn: "Golden Dragon",
  rtp: 96.7,
  /** what the certify harness actually measured, shown next to the design number */
  measured: { rtp: 95.5, spins: 45000, fsRate: 0.96, hitRate: 41.2 },
  maxWinX: 5000,
  lines: 20,
  /** gold frames on reels 2–4: 12% of symbols, a third of those carry a value */
  frameMults: [2, 3, 5, 10, 25, 50, 100],
  frameMultChance: 0.35,
  /** 15 free spins for three gongs, +2 each extra, retriggerable, 40 max */
  fs: { base: 15, perExtra: 2, cap: 40 },
  /** gold-frame chance per symbol on reels 2, 3, 4 */
  frameChance: 0.12,
  buyCostX: 20,
  /** ante bet: +26% per spin, scatter weight ×1.32 → the feature turns up about twice as often */
  anteCostX: 1.26,
  minStake: 10,
  maxStake: 5000,
  stakes: [10, 50, 100, 500, 1000],
  tiers: [
    { at: 100, th: "ชนะมหึมา", en: "EPIC WIN", accent: "#f472b6" },
    { at: 50, th: "ชนะใหญ่สุด", en: "MEGA WIN", accent: "#a78bfa" },
    { at: 20, th: "ชนะใหญ่", en: "BIG WIN", accent: "#f5c24b" },
  ],
} as const;

export type SlotLineHit = {
  line: number;
  symbol: string;
  count: number;
  win: number;
  /** the cells the line covered, e.g. `["koi*10", "wild", ...]` */
  cells?: string[];
};

export type SlotStep = {
  grid: string[];
  lines: SlotLineHit[];
  /** frame values collected up to and including this step */
  collected?: number;
};

export type SlotBaseResult = {
  steps: SlotStep[];
  win: number;
  raw_win?: number;
  collected?: number;
  scatter: number;
  cascades?: number;
  transformed?: number;
};

export type SlotFreeSpin = {
  grid: string[];
  steps: SlotStep[];
  win: number;
  raw_win?: number;
  collected?: number;
  /** the multiplier this spin was paid at — the running total of every collected frame */
  run_mult?: number;
  scatter: number;
  cascades?: number;
  transformed?: number;
};

export type SlotSpinResult = {
  ok: true;
  game: "slot";
  slug: string;
  stake: number;
  cost: number;
  buy: boolean;
  base_grid: string[];
  base: SlotBaseResult;
  free_spins: SlotFreeSpin[];
  ante?: boolean;
  total_win: number;
  won: boolean;
  balance?: number;
  replayed?: boolean;
};

/** grid is reel-major; a cell is `koi`, `koi*` (framed) or `koi*10` (framed, worth ×10) */
export function cellAt(grid: string[], reel: number, row: number) {
  return grid[reel * 3 + row] ?? "coin";
}
export const symOf = (cell: string) => cell.split("*")[0];
export const isFramed = (cell: string) => cell.includes("*");
/** the multiplier a framed symbol is carrying, or 0 */
export const frameMult = (cell: string) => {
  const part = cell.split("*")[1];
  const n = part ? Number(part) : 0;
  return Number.isFinite(n) ? n : 0;
};

/** must match public.tcg_slot_lines() in Postgres */
export const SLOT_LINES = [
  "11111", "22222", "33333", "12121", "32323", "21212", "23232", "11211", "33233", "22122",
  "12221", "21312", "12321", "31313", "13131", "21112", "23332", "12221", "32223", "21232",
];

/** Which cells a win covers, as `reel-row` keys — used for the highlight and the line trace. */
export function lineCells(hit: SlotLineHit): string[] {
  const pattern = SLOT_LINES[hit.line - 1] ?? "11111";
  const out: string[] = [];
  for (let r = 0; r < Math.min(hit.count, 5); r++) out.push(`${r}-${Number(pattern[r] ?? "1") - 1}`);
  return out;
}
