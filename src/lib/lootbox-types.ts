/**
 * The loot-box rows, shared by the player board and the back-office editor.
 *
 * These live outside the game component so the admin pages do not pull the whole
 * case-opening board (and its animation code) into their bundle just for a type.
 * `@/components/games/lootbox-game` re-exports them, so existing imports keep working.
 */
export type LootBox = {
  id: string;
  slug: string;
  name: string;
  /** Round 76: bilingual display names — the UI never translates a box name itself. */
  name_th?: string | null;
  name_en?: string | null;
  image_url: string;
  description: string;
  price_points: number;
  is_active: boolean;
  sort_order: number;
};

export type LootItem = {
  id: string;
  box_id: string;
  name: string;
  image_url: string;
  rarity: string;
  weight: number;
  value_points: number;
  sort_order: number;
};

/** Live economics of a box, derived from its items' weights. */
export type LootStats = {
  count: number;
  totalWeight: number;
  ev: number;
  rtp: number;
};

export function lootStats(items: Pick<LootItem, "weight" | "value_points">[], price: number): LootStats {
  const totalWeight = items.reduce((sum, item) => sum + Math.max(0, Number(item.weight) || 0), 0);
  const ev = totalWeight > 0
    ? items.reduce((sum, item) => sum + Math.max(0, Number(item.weight) || 0) * Math.max(0, Number(item.value_points) || 0), 0) / totalWeight
    : 0;
  const pricePoints = Math.max(0, Number(price) || 0);
  return {
    count: items.length,
    totalWeight,
    ev,
    rtp: pricePoints > 0 ? (ev / pricePoints) * 100 : 0,
  };
}
