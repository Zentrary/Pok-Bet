/**
 * Fruit Reels — public display metadata and line geometry.
 *
 * Outcomes and payouts are decided only by Postgres (see the matching migration).
 * Reel weights are deliberately not exported here: the browser renders the grid it is
 * given, while the private weight table stays behind the server-side spin function.
 *
 * Artwork: Vircon32 (Carra), CC-BY 4.0 — see /slot/fruit/ATTRIBUTION.md.
 */

export type FruitSymbol = {
  id: "orange" | "pear" | "watermelon" | "bar" | "coconut" | "seven" | "bell" | "cherry";
  image: string;
  th: string;
  en: string;
  /** multiplier of the coin value for three on an active line */
  pay3: number;
  pay2?: number;
  pay1?: number;
  wild?: boolean;
};

export const FRUIT_SYMBOLS: FruitSymbol[] = [
  { id: "orange", image: "/slot/fruit/orange.webp", th: "ส้ม", en: "Orange", pay3: 9 },
  { id: "pear", image: "/slot/fruit/pear.webp", th: "ลูกแพร์", en: "Pear", pay3: 12 },
  { id: "watermelon", image: "/slot/fruit/watermelon.webp", th: "แตงโม", en: "Watermelon", pay3: 14 },
  { id: "bar", image: "/slot/fruit/bar.webp", th: "BAR ไวลด์", en: "BAR wild", pay3: 100, wild: true },
  { id: "coconut", image: "/slot/fruit/coconut.webp", th: "มะพร้าว", en: "Coconut", pay3: 19 },
  { id: "seven", image: "/slot/fruit/seven.webp", th: "เซเว่น", en: "Lucky seven", pay3: 48 },
  { id: "bell", image: "/slot/fruit/bell.webp", th: "ระฆัง", en: "Bell", pay3: 24 },
  { id: "cherry", image: "/slot/fruit/cherry.webp", th: "เชอร์รี", en: "Cherry", pay1: 2, pay2: 7, pay3: 28 },
];

export const FRUIT_BY_ID = Object.fromEntries(FRUIT_SYMBOLS.map((symbol) => [symbol.id, symbol])) as Record<
  FruitSymbol["id"],
  FruitSymbol
>;

/** rows are 0=top, 1=middle, 2=bottom; one row per reel, left to right. */
export const FRUIT_LINES = [
  { rows: [1, 1, 1], color: "#f5c24b", th: "กลาง", en: "Middle" },
  { rows: [0, 0, 0], color: "#22d3ee", th: "บน", en: "Top" },
  { rows: [2, 2, 2], color: "#f472b6", th: "ล่าง", en: "Bottom" },
  { rows: [0, 1, 2], color: "#a78bfa", th: "ทแยงลง", en: "Down diagonal" },
  { rows: [2, 1, 0], color: "#34d399", th: "ทแยงขึ้น", en: "Up diagonal" },
] as const;

export const FRUIT_COINS = [10, 25, 50, 100, 250, 500] as const;
export const FRUIT_MAX_LINES = 5;
/** exact expected value of the server paytable/weight set, before rounding per line */
export const FRUIT_RTP = 96.07;

export type FruitLineHit = {
  line: number;
  symbol: FruitSymbol["id"];
  count: number;
  win: number;
};

export type FruitSpinResult = {
  ok: true;
  game: "fruit-reels";
  coin: number;
  lines: number;
  cost: number;
  /** reel-major: index = reel * 3 + row */
  grid: FruitSymbol["id"][];
  hits: FruitLineHit[];
  total_win: number;
  won: boolean;
  balance?: number;
  replayed?: boolean;
};

export function fruitCell(grid: FruitSymbol["id"][], reel: number, row: number) {
  return grid[reel * 3 + row] ?? "orange";
}

/** Cells covered by the paid prefix of a winning line, used for the highlight. */
export function fruitLineCells(hit: Pick<FruitLineHit, "line" | "count">): string[] {
  const line = FRUIT_LINES[hit.line - 1];
  if (!line) return [];
  return line.rows.slice(0, hit.count).map((row, reel) => `${reel}-${row}`);
}

/** SVG polyline points for a line in a 300×210 board (cells are 100×70). */
export function fruitLinePoints(lineIndex: number): string {
  const line = FRUIT_LINES[lineIndex];
  if (!line) return "";
  return line.rows.map((row, reel) => `${reel * 100 + 50},${row * 70 + 35}`).join(" ");
}