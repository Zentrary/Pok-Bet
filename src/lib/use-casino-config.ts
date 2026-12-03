"use client";

import { useEffect, useRef, useState } from "react";
import { FISH_SPECIES } from "@/lib/fishing";
import { supabase } from "@/lib/supabase";

/**
 * Public config for the seven casino-pack boards.
 *
 * Kept separate from useGameConfig so the older arcade games do not pay for another RPC on every
 * mount. The server clamps every value, and the browser clamps the same keys again so a hand-edited
 * setting cannot make a board promise a limit the RPC would reject.
 */
export type FishConfigEntry = {
  multiplier: number;
  chance_bp: number;
};

export type CasinoConfig = {
  min_points: number;

  roulette_enabled: boolean;
  roulette_min_stake: number;
  roulette_max_stake: number;
  roulette_straight_payout: number;
  roulette_dozen_payout: number;
  roulette_even_payout: number;

  sicbo_enabled: boolean;
  sicbo_min_stake: number;
  sicbo_max_stake: number;
  sicbo_small_big_payout: number;
  sicbo_total_4_17_payout: number;
  sicbo_total_5_16_payout: number;
  sicbo_total_6_15_payout: number;
  sicbo_total_7_14_payout: number;
  sicbo_total_8_13_payout: number;
  sicbo_total_9_12_payout: number;
  sicbo_any_triple_payout: number;
  sicbo_triple_payout: number;
  sicbo_double_payout: number;
  sicbo_combo_payout: number;
  sicbo_single_1_payout: number;
  sicbo_single_2_payout: number;
  sicbo_single_3_payout: number;

  updown_enabled: boolean;
  updown_min_stake: number;
  updown_max_stake: number;
  updown_down_payout: number;
  updown_seven_payout: number;
  updown_up_payout: number;

  pokdeng_enabled: boolean;
  pokdeng_min_stake: number;
  pokdeng_max_stake: number;
  pokdeng_win_profit_percent: number;
  pokdeng_pok_multiplier: number;
  pokdeng_pair_multiplier: number;
  pokdeng_deng_multiplier: number;
  pokdeng_straight_multiplier: number;
  pokdeng_flush_multiplier: number;
  pokdeng_pictures_multiplier: number;
  pokdeng_straight_flush_multiplier: number;
  pokdeng_trips_multiplier: number;
  pokdeng_dealer_draw_max: number;

  videopoker_enabled: boolean;
  videopoker_min_stake: number;
  videopoker_max_stake: number;
  videopoker_royal_payout: number;
  videopoker_straight_flush_payout: number;
  videopoker_quads_payout: number;
  videopoker_full_house_payout: number;
  videopoker_flush_payout: number;
  videopoker_straight_payout: number;
  videopoker_trips_payout: number;
  videopoker_two_pair_payout: number;
  videopoker_jacks_payout: number;

  bingo_enabled: boolean;
  bingo_min_stake: number;
  bingo_max_stake: number;
  bingo_max_cards: number;
  bingo_ball_limit: number;
  bingo_tier1_max_ball: number;
  bingo_tier2_max_ball: number;
  bingo_tier3_max_ball: number;
  bingo_tier4_max_ball: number;
  bingo_tier1_payout: number;
  bingo_tier2_payout: number;
  bingo_tier3_payout: number;
  bingo_tier4_payout: number;
  bingo_tier5_payout: number;

  fish_enabled: boolean;
  fish_min_stake: number;
  fish_max_stake: number;
  fish_species: Record<string, FishConfigEntry>;
};

const DEFAULT_FISH_CONFIG: Record<string, FishConfigEntry> = Object.fromEntries(
  FISH_SPECIES.map((fish) => [fish.id, { multiplier: fish.multiplier, chance_bp: fish.chanceBp }]),
);

export const DEFAULT_CASINO_CONFIG: CasinoConfig = {
  min_points: 1,

  roulette_enabled: true,
  roulette_min_stake: 10,
  roulette_max_stake: 100000,
  roulette_straight_payout: 36,
  roulette_dozen_payout: 3,
  roulette_even_payout: 2,

  sicbo_enabled: true,
  sicbo_min_stake: 10,
  sicbo_max_stake: 100000,
  sicbo_small_big_payout: 2,
  sicbo_total_4_17_payout: 61,
  sicbo_total_5_16_payout: 31,
  sicbo_total_6_15_payout: 18,
  sicbo_total_7_14_payout: 13,
  sicbo_total_8_13_payout: 9,
  sicbo_total_9_12_payout: 7,
  sicbo_any_triple_payout: 31,
  sicbo_triple_payout: 181,
  sicbo_double_payout: 11,
  sicbo_combo_payout: 6,
  sicbo_single_1_payout: 2,
  sicbo_single_2_payout: 3,
  sicbo_single_3_payout: 4,

  updown_enabled: true,
  updown_min_stake: 10,
  updown_max_stake: 100000,
  updown_down_payout: 2.3,
  updown_seven_payout: 5.7,
  updown_up_payout: 2.3,

  pokdeng_enabled: true,
  pokdeng_min_stake: 10,
  pokdeng_max_stake: 100000,
  pokdeng_win_profit_percent: 60,
  pokdeng_pok_multiplier: 2,
  pokdeng_pair_multiplier: 2,
  pokdeng_deng_multiplier: 2,
  pokdeng_straight_multiplier: 3,
  pokdeng_flush_multiplier: 3,
  pokdeng_pictures_multiplier: 3,
  pokdeng_straight_flush_multiplier: 8,
  pokdeng_trips_multiplier: 15,
  pokdeng_dealer_draw_max: 4,

  videopoker_enabled: true,
  videopoker_min_stake: 10,
  videopoker_max_stake: 100000,
  videopoker_royal_payout: 250,
  videopoker_straight_flush_payout: 50,
  videopoker_quads_payout: 25,
  videopoker_full_house_payout: 7,
  videopoker_flush_payout: 5,
  videopoker_straight_payout: 4,
  videopoker_trips_payout: 3,
  videopoker_two_pair_payout: 2,
  videopoker_jacks_payout: 1,

  bingo_enabled: true,
  bingo_min_stake: 10,
  bingo_max_stake: 100000,
  bingo_max_cards: 4,
  bingo_ball_limit: 40,
  bingo_tier1_max_ball: 20,
  bingo_tier2_max_ball: 25,
  bingo_tier3_max_ball: 30,
  bingo_tier4_max_ball: 35,
  bingo_tier1_payout: 17,
  bingo_tier2_payout: 5,
  bingo_tier3_payout: 2,
  bingo_tier4_payout: 1,
  bingo_tier5_payout: 0.5,

  fish_enabled: true,
  fish_min_stake: 10,
  fish_max_stake: 100000,
  fish_species: DEFAULT_FISH_CONFIG,
};

/** key: [min, max, fallback, integer?] — mirrors the clamps in tcg_casino_public_config(). */
const LIMITS = {
  roulette_min_stake: [1, 100000, 10, 1],
  roulette_max_stake: [1, 100000, 100000, 1],
  roulette_straight_payout: [1, 1000, 36, 1],
  roulette_dozen_payout: [1, 1000, 3, 1],
  roulette_even_payout: [1, 1000, 2, 1],

  sicbo_min_stake: [1, 100000, 10, 1],
  sicbo_max_stake: [1, 100000, 100000, 1],
  sicbo_small_big_payout: [1, 10000, 2, 1],
  sicbo_total_4_17_payout: [1, 100000, 61, 1],
  sicbo_total_5_16_payout: [1, 100000, 31, 1],
  sicbo_total_6_15_payout: [1, 100000, 18, 1],
  sicbo_total_7_14_payout: [1, 100000, 13, 1],
  sicbo_total_8_13_payout: [1, 100000, 9, 1],
  sicbo_total_9_12_payout: [1, 100000, 7, 1],
  sicbo_any_triple_payout: [1, 100000, 31, 1],
  sicbo_triple_payout: [1, 100000, 181, 1],
  sicbo_double_payout: [1, 100000, 11, 1],
  sicbo_combo_payout: [1, 100000, 6, 1],
  sicbo_single_1_payout: [1, 100000, 2, 1],
  sicbo_single_2_payout: [1, 100000, 3, 1],
  sicbo_single_3_payout: [1, 100000, 4, 1],

  updown_min_stake: [1, 100000, 10, 1],
  updown_max_stake: [1, 100000, 100000, 1],
  updown_down_payout: [1, 100, 2.3, 0],
  updown_seven_payout: [1, 100, 5.7, 0],
  updown_up_payout: [1, 100, 2.3, 0],

  pokdeng_min_stake: [1, 100000, 10, 1],
  pokdeng_max_stake: [1, 100000, 100000, 1],
  pokdeng_win_profit_percent: [0, 500, 60, 1],
  pokdeng_pok_multiplier: [0, 1000, 2, 1],
  pokdeng_pair_multiplier: [0, 1000, 2, 1],
  pokdeng_deng_multiplier: [0, 1000, 2, 1],
  pokdeng_straight_multiplier: [0, 1000, 3, 1],
  pokdeng_flush_multiplier: [0, 1000, 3, 1],
  pokdeng_pictures_multiplier: [0, 1000, 3, 1],
  pokdeng_straight_flush_multiplier: [0, 1000, 8, 1],
  pokdeng_trips_multiplier: [0, 1000, 15, 1],
  pokdeng_dealer_draw_max: [0, 9, 4, 1],

  videopoker_min_stake: [1, 100000, 10, 1],
  videopoker_max_stake: [1, 100000, 100000, 1],
  videopoker_royal_payout: [0, 100000, 250, 1],
  videopoker_straight_flush_payout: [0, 100000, 50, 1],
  videopoker_quads_payout: [0, 100000, 25, 1],
  videopoker_full_house_payout: [0, 100000, 7, 1],
  videopoker_flush_payout: [0, 100000, 5, 1],
  videopoker_straight_payout: [0, 100000, 4, 1],
  videopoker_trips_payout: [0, 100000, 3, 1],
  videopoker_two_pair_payout: [0, 100000, 2, 1],
  videopoker_jacks_payout: [0, 100000, 1, 1],

  bingo_min_stake: [1, 100000, 10, 1],
  bingo_max_stake: [1, 100000, 100000, 1],
  bingo_max_cards: [1, 4, 4, 1],
  bingo_ball_limit: [10, 40, 40, 1],
  bingo_tier1_max_ball: [1, 40, 20, 1],
  bingo_tier2_max_ball: [1, 40, 25, 1],
  bingo_tier3_max_ball: [1, 40, 30, 1],
  bingo_tier4_max_ball: [1, 40, 35, 1],
  bingo_tier1_payout: [0, 10000, 17, 0],
  bingo_tier2_payout: [0, 10000, 5, 0],
  bingo_tier3_payout: [0, 10000, 2, 0],
  bingo_tier4_payout: [0, 10000, 1, 0],
  bingo_tier5_payout: [0, 10000, 0.5, 0],

  fish_min_stake: [1, 100000, 10, 1],
  fish_max_stake: [1, 100000, 100000, 1],
  fish_sardine_multiplier: [1, 100000, 2, 1],
  fish_sardine_chance: [0.01, 100, 48, 0],
  fish_clown_multiplier: [1, 100000, 3, 1],
  fish_clown_chance: [0.01, 100, 32, 0],
  fish_puffer_multiplier: [1, 100000, 5, 1],
  fish_puffer_chance: [0.01, 100, 19.2, 0],
  fish_turtle_multiplier: [1, 100000, 8, 1],
  fish_turtle_chance: [0.01, 100, 12, 0],
  fish_ray_multiplier: [1, 100000, 12, 1],
  fish_ray_chance: [0.01, 100, 8, 0],
  fish_shark_multiplier: [1, 100000, 25, 1],
  fish_shark_chance: [0.01, 100, 3.84, 0],
  fish_whale_multiplier: [1, 100000, 50, 1],
  fish_whale_chance: [0.01, 100, 1.92, 0],
  fish_dragon_multiplier: [1, 100000, 100, 1],
  fish_dragon_chance: [0.01, 100, 0.96, 0],
} as const;

function clamp(value: unknown, min: number, max: number, fallback: number, integer: boolean) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const bounded = Math.max(min, Math.min(max, num));
  return integer ? Math.floor(bounded) : bounded;
}

function enabled(value: unknown, fallback: boolean) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  return ["1", "true", "on", "yes"].includes(String(value).toLowerCase());
}

const ENABLED_KEYS = [
  "roulette_enabled",
  "sicbo_enabled",
  "updown_enabled",
  "pokdeng_enabled",
  "videopoker_enabled",
  "bingo_enabled",
  "fish_enabled",
] as const;

export function useCasinoConfig() {
  const [config, setConfig] = useState<CasinoConfig>(DEFAULT_CASINO_CONFIG);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void Promise.all([
      supabase.rpc("tcg_casino_public_config"),
      supabase.rpc("tcg_games_public_config"),
    ])
      .then(([casino, base]) => {
        if (!mounted.current) return;
        const row = (casino.data ?? {}) as Partial<CasinoConfig>;
        const baseRow = (base.data ?? {}) as { min_points?: number };
        const next = { ...DEFAULT_CASINO_CONFIG, ...row } as CasinoConfig;
        next.min_points = clamp(baseRow.min_points, 1, 1000, 1, true);
        const writable = next as unknown as Record<string, unknown>;
        const source = row as Record<string, unknown>;
        for (const key of ENABLED_KEYS) {
          writable[key] = enabled(source[key], DEFAULT_CASINO_CONFIG[key]);
        }
        for (const [key, [min, max, fallback, integer]] of Object.entries(LIMITS)) {
          writable[key] = clamp(source[key], min, max, fallback, integer === 1);
        }
        const rawSpecies = (row.fish_species ?? {}) as Record<string, Partial<FishConfigEntry>>;
        const species: Record<string, FishConfigEntry> = {};
        for (const fish of FISH_SPECIES) {
          const fallback = DEFAULT_FISH_CONFIG[fish.id];
          species[fish.id] = {
            multiplier: clamp(rawSpecies[fish.id]?.multiplier, 1, 100000, fallback.multiplier, true),
            chance_bp: clamp(rawSpecies[fish.id]?.chance_bp, 1, 10000, fallback.chance_bp, true),
          };
        }
        next.fish_species = species;
        setConfig(next);
      })
      .catch(() => {
        // Keep the safe defaults; the RPC still enforces the real limits.
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  return { config, loading };
}
