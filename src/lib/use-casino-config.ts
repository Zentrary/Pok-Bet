"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

/**
 * Public config for the seven casino-pack boards.
 *
 * Kept separate from useGameConfig so the older arcade games do not pay for another RPC on every
 * mount. The server clamps every value, and the browser clamps the same keys again so a hand-edited
 * setting cannot make a board promise a limit the RPC would reject.
 */
export type CasinoConfig = {
  min_points: number;
  roulette_enabled: boolean;
  roulette_max_stake: number;
  sicbo_enabled: boolean;
  sicbo_max_stake: number;
  updown_enabled: boolean;
  updown_max_stake: number;
  pokdeng_enabled: boolean;
  pokdeng_max_stake: number;
  videopoker_enabled: boolean;
  videopoker_max_stake: number;
  bingo_enabled: boolean;
  bingo_max_stake: number;
  fish_enabled: boolean;
  fish_max_stake: number;
};

export const DEFAULT_CASINO_CONFIG: CasinoConfig = {
  min_points: 1,
  roulette_enabled: true,
  roulette_max_stake: 100000,
  sicbo_enabled: true,
  sicbo_max_stake: 100000,
  updown_enabled: true,
  updown_max_stake: 100000,
  pokdeng_enabled: true,
  pokdeng_max_stake: 100000,
  videopoker_enabled: true,
  videopoker_max_stake: 100000,
  bingo_enabled: true,
  bingo_max_stake: 100000,
  fish_enabled: true,
  fish_max_stake: 100000,
};

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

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
        setConfig({
          ...DEFAULT_CASINO_CONFIG,
          ...row,
          min_points: clamp(baseRow.min_points, 1, 1000, 1),
          roulette_max_stake: clamp(row.roulette_max_stake, 1, 100000, 100000),
          sicbo_max_stake: clamp(row.sicbo_max_stake, 1, 100000, 100000),
          updown_max_stake: clamp(row.updown_max_stake, 1, 100000, 100000),
          pokdeng_max_stake: clamp(row.pokdeng_max_stake, 1, 100000, 100000),
          videopoker_max_stake: clamp(row.videopoker_max_stake, 1, 100000, 100000),
          bingo_max_stake: clamp(row.bingo_max_stake, 1, 100000, 100000),
          fish_max_stake: clamp(row.fish_max_stake, 1, 100000, 100000),
        });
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