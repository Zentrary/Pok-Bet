/**
 * Fish-shooting arcade — one paid shot per tap, server-authoritative catch.
 *
 * Every species has a fixed multiplier and catch chance. The expected return of
 * every shot is 96% (multiplier x chance), so choosing a rare fish is a
 * volatility choice, not an edge. The browser only renders the aquarium and
 * sends the tapped species; PostgreSQL rolls the catch and settles the wallet.
 */

export type FishRarity = "common" | "uncommon" | "rare" | "epic" | "legendary";

export type FishSpecies = {
  id: string;
  nameTh: string;
  nameEn: string;
  rarity: FishRarity;
  /** Total return on a catch, including the shot stake. */
  multiplier: number;
  /** Catch probability in basis points (10000 = 100%). */
  chanceBp: number;
  /** Relative cosmetic spawn frequency; does not affect any shot's EV. */
  weight: number;
  /** Logical body length in the 960x540 aquarium. */
  size: number;
  /** Logical pixels per second. */
  speed: number;
  color: string;
  accent: string;
};

export const FISH_RTP = 0.96;
export const FISH_MAX_STAKE = 100000;
export const FISH_SPECIES: FishSpecies[] = [
  { id: "sardine", nameTh: "ปลาซาร์ดีน", nameEn: "Sardine", rarity: "common", multiplier: 2, chanceBp: 4800, weight: 28, size: 58, speed: 92, color: "#9be7ff", accent: "#38bdf8" },
  { id: "clown", nameTh: "ปลาการ์ตูน", nameEn: "Clownfish", rarity: "common", multiplier: 3, chanceBp: 3200, weight: 24, size: 64, speed: 78, color: "#fb923c", accent: "#fff7ed" },
  { id: "puffer", nameTh: "ปลาปักเป้า", nameEn: "Pufferfish", rarity: "uncommon", multiplier: 5, chanceBp: 1920, weight: 18, size: 72, speed: 54, color: "#facc15", accent: "#a16207" },
  { id: "turtle", nameTh: "เต่าทะเล", nameEn: "Sea turtle", rarity: "uncommon", multiplier: 8, chanceBp: 1200, weight: 12, size: 88, speed: 44, color: "#34d399", accent: "#166534" },
  { id: "ray", nameTh: "ปลากระเบน", nameEn: "Stingray", rarity: "rare", multiplier: 12, chanceBp: 800, weight: 8, size: 104, speed: 62, color: "#c084fc", accent: "#6b21a8" },
  { id: "shark", nameTh: "ฉลาม", nameEn: "Shark", rarity: "rare", multiplier: 25, chanceBp: 384, weight: 5, size: 138, speed: 86, color: "#94a3b8", accent: "#e2e8f0" },
  { id: "whale", nameTh: "วาฬทอง", nameEn: "Golden whale", rarity: "epic", multiplier: 50, chanceBp: 192, weight: 3, size: 178, speed: 42, color: "#fbbf24", accent: "#fff3bf" },
  { id: "dragon", nameTh: "พญามังกรน้ำ", nameEn: "Sea dragon", rarity: "legendary", multiplier: 100, chanceBp: 96, weight: 2, size: 196, speed: 52, color: "#2dd4bf", accent: "#fb7185" },
];

export const FISH_BY_ID = Object.fromEntries(FISH_SPECIES.map((fish) => [fish.id, fish])) as Record<string, FishSpecies>;

export function fishName(fish: FishSpecies, th: boolean) {
  return th ? fish.nameTh : fish.nameEn;
}

export function fishRarityLabel(rarity: FishRarity, th: boolean) {
  const labels: Record<FishRarity, [string, string]> = {
    common: ["ธรรมดา", "Common"],
    uncommon: ["พิเศษ", "Uncommon"],
    rare: ["หายาก", "Rare"],
    epic: ["มหากาฬ", "Epic"],
    legendary: ["ในตำนาน", "Legendary"],
  };
  return th ? labels[rarity][0] : labels[rarity][1];
}

export type FishRoll = {
  species: FishSpecies;
  roll: number;
  hit: boolean;
  multiplier: number;
  payout: number;
};

/**
 * Resolve one shot with the same 1..10000 inclusive convention as
 * public.tcg_rand_int(10000) and `roll <= chance_bp` in the RPC.
 */
export function resolveFishShot(species: FishSpecies, stake: number, rng: () => number = Math.random): FishRoll {
  const roll = Math.floor(rng() * 10000) + 1;
  const hit = roll <= species.chanceBp;
  return {
    species,
    roll,
    hit,
    multiplier: hit ? species.multiplier : 0,
    payout: hit ? stake * species.multiplier : 0,
  };
}

/** Weighted cosmetic fish choice for the animated aquarium. */
export function pickFishSpecies(rng: () => number = Math.random) {
  const total = FISH_SPECIES.reduce((sum, fish) => sum + fish.weight, 0);
  let ticket = rng() * total;
  for (const fish of FISH_SPECIES) {
    ticket -= fish.weight;
    if (ticket < 0) return fish;
  }
  return FISH_SPECIES[0];
}

export function expectedReturn(fish: FishSpecies) {
  return (fish.multiplier * fish.chanceBp) / 10000;
}