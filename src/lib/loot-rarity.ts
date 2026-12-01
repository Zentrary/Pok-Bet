/**
 * Lootbox rarity dictionary (Round 64) — shared by the case-opening board and
 * the admin box editor, so a rarity the admin types paints the same colour on
 * both sides. Unknown codes fall back to the common grey; admins can invent new
 * tiers freely, they just will not get a bespoke colour until one is added here.
 */
export type RarityInfo = { label: [string, string]; color: string };

export const RARITIES: Record<string, RarityInfo> = {
  common: { label: ["ทั่วไป", "Common"], color: "#9aa3b2" },
  rare: { label: ["หายาก", "Rare"], color: "#4cc2ff" },
  epic: { label: ["อีปิก", "Epic"], color: "#b18cff" },
  legendary: { label: ["ตำนาน", "Legendary"], color: "#ff7ac8" },
  mythic: { label: ["มิธิก", "Mythic"], color: "#f5c24b" },
  secret: { label: ["ลับสุดยอด", "Secret"], color: "#ff5d5d" },
};

export const RARITY_ORDER = ["common", "rare", "epic", "legendary", "mythic", "secret"];

export function rarityInfo(code: string | null | undefined): RarityInfo {
  return RARITIES[(code ?? "common").toLowerCase()] ?? RARITIES.common;
}

/** Rarer than mythic/secret or worth 3×+ the box price counts as a "big" drop. */
export function isBigDrop(rarity: string, value: number, price: number) {
  const code = (rarity ?? "").toLowerCase();
  return code === "mythic" || code === "secret" || (price > 0 && value >= price * 3);
}
