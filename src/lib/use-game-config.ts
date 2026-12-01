"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_STAKE_CONFIG, type StakeConfig } from "@/components/stake-builder";
import { supabase } from "@/lib/supabase";

export type TierRow = { name_th: string; name_en: string; color: string | null };

/**
 * The public game config plus the tier dictionary.
 *
 * Every board needs the same two reads and the same three failure behaviours, and they had drifted
 * apart while each board carried its own copy:
 *
 *   1. A rejected read must never leave the board on skeletons — this always settles, and says so
 *      through `usingDefaults` when it had to fall back.
 *   2. Values are clamped here exactly as the server clamps them, so a hand-edited setting cannot
 *      make the board promise odds the round will not honour.
 *   3. The dictionary is fetched once and shared; `tierName`/`tierColor` fall back safely.
 */
export function useGameConfig() {
  const [config, setConfig] = useState<StakeConfig>(DEFAULT_STAKE_CONFIG);
  const [tiers, setTiers] = useState<Record<string, TierRow>>({});
  const [loading, setLoading] = useState(true);
  const [usingDefaults, setUsingDefaults] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    void Promise.all([
      supabase.rpc("tcg_games_public_config"),
      supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color"),
    ])
      .then(([cfg, tierRows]) => {
        if (!mounted.current) return;
        if (cfg.data) {
          const row = cfg.data as Partial<StakeConfig>;
          setConfig({
            ...DEFAULT_STAKE_CONFIG,
            ...row,
            // clamp the same way the database does
            card_bonus_percent: clamp(row.card_bonus_percent, 0, 50, 5),
            min_points: clamp(row.min_points, 0, 1_000_000, 10),
            daily_rounds: clamp(row.daily_rounds, 1, 10_000, 300),
            casebreak_edge_percent: clamp(row.casebreak_edge_percent, 0, 50, 12),
            crash_edge_percent: clamp(row.crash_edge_percent, 0, 50, 3),
            crash_max_multiplier: clamp(row.crash_max_multiplier, 1, 1000, 25),
            crash_max_stake: clamp(row.crash_max_stake, 1, 10_000_000, 20000),
            // CHANGED (Round 46): Card Mines knobs, clamped like the server
            mines_edge_percent: clamp(row.mines_edge_percent, 0, 20, 3),
            mines_max_stake: clamp(row.mines_max_stake, 1, 10_000_000, 10000),
            mines_max_multiplier: clamp(row.mines_max_multiplier, 1, 10_000, 250),
            tradeup_fee_percent: clamp(row.tradeup_fee_percent, 0, 90, 10),
            // CHANGED: per-tier trade-up caps from the server (item 3 overpay guard)
            tradeup_tier_caps:
              row.tradeup_tier_caps && typeof row.tradeup_tier_caps === "object"
                ? row.tradeup_tier_caps
                : {},
          });
        } else {
          setUsingDefaults(true);
        }
        const map: Record<string, TierRow> = {};
        ((tierRows.data as { code: string; name_th: string; name_en: string; color: string | null }[] | null) ?? []).forEach(
          (tier) => {
            map[tier.code] = { name_th: tier.name_th, name_en: tier.name_en, color: tier.color };
          },
        );
        setTiers(map);
      })
      .catch(() => {
        if (mounted.current) setUsingDefaults(true);
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
  }, []);

  const tierName = useCallback(
    (code: string | null | undefined, th: boolean) => {
      if (!code) return "—";
      const row = tiers[code];
      return row ? (th ? row.name_th : row.name_en) : code;
    },
    [tiers],
  );

  const tierColor = useCallback(
    (code: string | null | undefined) => (code && tiers[code]?.color) || "#8b93a7",
    [tiers],
  );

  return { config, tiers, loading, usingDefaults, tierName, tierColor };
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export type RoundRow = {
  created_at: string;
  won: boolean;
  stake_value: number;
  payout_value: number;
  detail: Record<string, unknown> | null;
};

/**
 * The player's recent rounds for one game. One shared query so every board shows the same eight
 * rounds in the same order, and so a round that fails to load cannot take the board down.
 */
export function useRoundHistory(game: "tradeup" | "casebreak" | "crash" | "exchange" | "mines", profileId: string | null) {
  const [rows, setRows] = useState<RoundRow[]>([]);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!profileId) {
      setRows([]);
      return;
    }
    setLoading(true);
    const { data } = await supabase
      .from("tcg_game_rounds")
      .select("created_at,won,stake_value,payout_value,detail")
      .eq("game", game)
      .order("created_at", { ascending: false })
      .limit(8);
    if (!mounted.current) return;
    setLoading(false);
    setRows(((data as RoundRow[] | null) ?? []).map((row) => ({
      ...row,
      stake_value: Number(row.stake_value ?? 0),
      payout_value: Number(row.payout_value ?? 0),
    })));
  }, [game, profileId]);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  return { rows, loading, reload };
}
