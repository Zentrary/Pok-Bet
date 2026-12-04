import type { PullCard } from "@/lib/supabase";

/** Public catalogue data only: deliberately no prices, wallet or vault identifiers. */
export type PackPoolCard = {
  id: string;
  name: string;
  local_id: string;
  rarity: string | null;
  rarity_tier: string | null;
  image_small: string | null;
  image_large: string | null;
  image_status: string | null;
  set_id: string;
};

export type PackDemoTier = {
  tier: string;
  weight: number;
  name_th: string;
  name_en: string;
  color: string;
};

export type DemoOpeningCard = {
  mode: "demo";
  reveal_id: string;
  card_id: string;
  name: string;
  tier: string;
  tier_name_th: string;
  tier_name_en: string;
  tier_color: string;
  image_small: string | null;
  image_large: string | null;
};

export type PaidOpeningCard = PullCard & { mode: "real"; reveal_id: string };
export type OpeningCard = DemoOpeningCard | PaidOpeningCard;

const RARE_PLUS = new Set(["rare", "ultra", "illustration", "secret"]);

/**
 * Display-only, local simulation. It uses the public tier weights and the actual
 * eligible pool as a preview, but has no account history/pity state and is not
 * the server's audited draw. It cannot issue vault IDs or monetary values.
 */
export function simulateDemoPulls(
  pool: PackPoolCard[],
  tiers: PackDemoTier[],
  quantity: number,
  cardsPerPack: number,
  minRarePlus = 0,
  random: () => number = Math.random,
): DemoOpeningCard[] {
  if (!pool.length) return [];

  const count = Number.isFinite(quantity) ? Math.max(1, Math.min(50, Math.floor(quantity))) : 1;
  const slots = Number.isFinite(cardsPerPack) ? Math.max(1, Math.min(100, Math.floor(cardsPerPack))) : 1;
  const rates = tiers.filter((tier) => Number.isFinite(tier.weight) && tier.weight > 0);
  const totalWeight = rates.reduce((sum, tier) => sum + tier.weight, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) throw new Error("Demo rates are unavailable");
  const tierByCode = new Map(tiers.map((tier) => [tier.tier, tier]));
  const byTier = new Map<string, PackPoolCard[]>();
  for (const card of pool) {
    const tier = card.rarity_tier || "common";
    const cards = byTier.get(tier);
    if (cards) cards.push(card);
    else byTier.set(tier, [card]);
  }
  // Match the paid draw's preference for scans that are not marked missing.
  for (const [tier, cards] of byTier) {
    const withImages = cards.filter((card) => card.image_status != null && card.image_status !== "missing");
    if (withImages.length) byTier.set(tier, withImages);
  }

  const pick = <T>(items: T[]): T => items[Math.min(items.length - 1, Math.floor(Math.max(0, random()) * items.length))];
  const rollTier = () => {
    const target = Math.max(0, Math.min(1 - Number.EPSILON, random())) * totalWeight;
    let accumulated = 0;
    for (const tier of rates) {
      accumulated += tier.weight;
      if (target < accumulated) return tier.tier;
    }
    return rates[rates.length - 1]?.tier ?? null;
  };

  const pulls: DemoOpeningCard[] = [];
  for (let packNo = 0; packNo < count; packNo += 1) {
    let rareCount = 0;
    for (let slot = 0; slot < slots; slot += 1) {
      let tier = rollTier();
      // As in the paid opening, the last slot can be forced to rare. Demo
      // intentionally never reads or advances the player's real pity history.
      if (slot === slots - 1 && rareCount < minRarePlus && rates.some((rate) => rate.tier === "rare")) tier = "rare";
      const eligible = (tier && byTier.get(tier)) || pool;
      const card = pick(eligible);
      const actualTier = card.rarity_tier || "common";
      if (RARE_PLUS.has(actualTier)) rareCount += 1;
      const meta = tierByCode.get(actualTier);
      pulls.push({
        mode: "demo",
        reveal_id: `demo-${packNo}-${slot}`,
        card_id: card.id,
        name: card.name,
        tier: actualTier,
        tier_name_th: meta?.name_th || actualTier,
        tier_name_en: meta?.name_en || actualTier,
        tier_color: meta?.color || "#8B93A7",
        image_small: card.image_small,
        image_large: card.image_large,
      });
    }
  }
  return pulls;
}
