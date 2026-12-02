/**
 * "มังกรทองคำ" (Golden Dragon) slot — display metadata only.
 *
 * The maths (weights, paylines, payouts, free spins, the multiplier ladder, the expanding wild)
 * lives in Postgres: see supabase/migrations/20261202001700_round77_slot_features.sql. Nothing
 * here decides an outcome — the numbers below are what the browser needs to draw the paytable and
 * the labels. tcg_slot_public_info() is the server copy; tcg_slot_simulate() is the RTP audit.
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
  { code: "coin", image: "/slot/coin.webp", th: "เหรียญทอง", en: "Gold coin", pays: [0.33, 0.84, 2.491], tier: "low" },
  { code: "lantern", image: "/slot/lantern.webp", th: "โคมแดง", en: "Lantern", pays: [0.33, 0.84, 2.491], tier: "low" },
  { code: "fan", image: "/slot/fan.webp", th: "พัดหยก", en: "Jade fan", pays: [0.415, 1.0, 3.321], tier: "low" },
  { code: "cracker", image: "/slot/cracker.webp", th: "ประทัด", en: "Firecracker", pays: [0.5, 1.321, 4.152], tier: "low" },
  { code: "ingot", image: "/slot/ingot.webp", th: "ทองแท่ง", en: "Gold ingot", pays: [0.67, 1.661, 4.973], tier: "mid" },
  { code: "koi", image: "/slot/koi.webp", th: "ปลาโกย", en: "Koi", pays: [1.0, 2.491, 8.285], tier: "mid" },
  { code: "pagoda", image: "/slot/pagoda.webp", th: "เจดีย์", en: "Pagoda", pays: [1.661, 4.973, 16.588], tier: "mid" },
  { code: "dragon", image: "/slot/dragon.webp", th: "มังกรเขียว", en: "Dragon", pays: [2.491, 8.285, 33.158], tier: "high" },
  { code: "emperor", image: "/slot/emperor.webp", th: "มังกรจักรพรรดิ", en: "Emperor dragon", pays: [4.973, 16.588, 82.905], tier: "high" },
  { code: "wild", image: "/slot/wild.webp", th: "ไวลด์ทอง", en: "Golden wild", pays: [3.321, 13.267, 66.335], tier: "special" },
  { code: "gong", image: "/slot/gong.webp", th: "ฆ้องโชค", en: "Fortune gong", pays: [3.321, 16.588, 82.905], tier: "special" },
];

export const SLOT_BY_CODE: Record<string, SlotSymbol> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.code, s]),
);

export const SLOT_META = {
  slug: "dragon-slot",
  game: "dragon-gold",
  nameTh: "มังกรทองคำ",
  nameEn: "Golden Dragon",
  rtp: 96.0,
  maxWinX: 5000,
  lines: 20,
  /** free-spin ladder: ×2 for spins 1–6, ×3 for 7–12, ×4 from 13 on */
  ladder: { start: 2, step: 6, cap: 4 },
  /** in free spins the middle reel turns wild when a wild lands on it */
  wildReel: 3,
  buyCostX: 35,
  minStake: 10,
  maxStake: 5000,
  stakes: [10, 50, 100, 500, 1000],
  /** UI only: the tiers a round is announced at, as a multiple of the stake */
  tiers: [
    { at: 100, th: "ชนะมหึมา", en: "EPIC WIN", accent: "#f472b6" },
    { at: 50, th: "ชนะใหญ่สุด", en: "MEGA WIN", accent: "#a78bfa" },
    { at: 20, th: "ชนะใหญ่", en: "BIG WIN", accent: "#f5c24b" },
  ],
} as const;

export function multiplierForSpin(index: number, ladder = SLOT_META.ladder) {
  return Math.min(ladder.cap, ladder.start + Math.floor(index / ladder.step));
}

export type SlotLineHit = { line: number; symbol: string; count: number; win: number };

export type SlotFreeSpin = {
  grid: string[];
  win: number;
  mult: number;
  scatter: number;
  lines: SlotLineHit[];
  wild_reels?: number[];
};

export type SlotGridResult = {
  win: number;
  scatter: number;
  lines: SlotLineHit[];
  wild_reels?: number[];
};

export type SlotSpinResult = {
  ok: true;
  game: "slot";
  slug: string;
  stake: number;
  cost: number;
  buy: boolean;
  base_grid: string[];
  base: SlotGridResult;
  free_spins: SlotFreeSpin[];
  fs_multiplier: number;
  ladder?: { start: number; step: number; cap: number };
  total_win: number;
  won: boolean;
  balance?: number;
  replayed?: boolean;
};

/** grid is reel-major: index r*3+c */
export function cellAt(grid: string[], reel: number, row: number) {
  return grid[reel * 3 + row] ?? "coin";
}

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
