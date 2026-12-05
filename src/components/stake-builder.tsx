"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Coins, Layers, Search, Sparkles, X } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { fmt } from "@/lib/utils";
import { sfx } from "@/lib/sound";

/**
 * Stake builder — the shared control for every game in this round.
 *
 * A stake is `cards + points`, valued by the server (`tcg_stake_quote`) so the number on screen is
 * the number the round will be played for. Cards carry a bonus (default +5%), which is the whole
 * reason to spend them instead of points: it is what keeps bulk vault cards moving.
 *
 * The component owns no game logic. It reports `{ vaultIds, points, stakeValue, ready }` upward and
 * the game decides what to do with it.
 */

export type StakeValue = {
  vaultIds: string[];
  points: number;
  /** card value after the bonus + points, straight from the server */
  stakeValue: number;
  /** card value before the bonus, for the "cards are worth more" hint */
  cardValueRaw: number;
  cardValue: number;
  cards: number;
  ready: boolean;
  issues: string[];
  // CHANGED: tier auto-detected from the selected cards (trade-up no longer needs a ladder click)
  tier?: string | null;
  /** the first few selected cards, so a game can animate what is actually being spent */
  preview: { id: string; name: string; image_small: string | null; image_large: string | null; value: number }[];
};

type VaultRow = {
  id: string;
  card_id: string;
  card_name: string;
  image_small: string | null;
  image_large: string | null;
  rarity_tier: string | null;
  buyback_points_snapshot: number;
};

export type StakeConfig = {
  card_bonus_percent: number;
  min_points: number;
  max_value: number;
  daily_rounds: number;
  tradeup_fee_percent: number;
  tradeup_enabled: boolean;
  /** Round 54: typical (median) value of the tier traded up to, keyed by the from-tier. */
  tradeup_tier_values?: Record<string, number>;
  /** Round 54: operator ceiling for the trade-up success chance (%). */
  tradeup_max_chance?: number;
  casebreak_enabled: boolean;
  casebreak_edge_percent: number;
  casebreak_max_cards: number;
  crash_enabled: boolean;
  crash_edge_percent: number;
  crash_max_multiplier: number;
  crash_max_stake: number;
  // CHANGED (Round 46): Card Mines knobs (points-only game; the builder itself is unused there)
  mines_enabled: boolean;
  mines_edge_percent: number;
  mines_max_stake: number;
  mines_max_multiplier: number;
  // CHANGED (Round 52): arcade pack knobs (points-only instant + stateful games)
  plinko_enabled: boolean;
  plinko_max_stake: number;
  limbo_enabled: boolean;
  limbo_edge_percent: number;
  limbo_max_stake: number;
  limbo_max_target: number;
  dice_enabled: boolean;
  dice_edge_percent: number;
  dice_max_stake: number;
  wheel_enabled: boolean;
  wheel_max_stake: number;
  keno_enabled: boolean;
  keno_max_stake: number;
  coinflip_enabled: boolean;
  coinflip_edge_percent: number;
  coinflip_max_stake: number;
  hilo_enabled: boolean;
  hilo_edge_percent: number;
  hilo_max_stake: number;
  hilo_max_multiplier: number;
  tower_enabled: boolean;
  tower_edge_percent: number;
  tower_max_stake: number;
  tower_max_multiplier: number;
  blackjack_enabled: boolean;
  blackjack_max_stake: number;
  chicken_enabled: boolean;
  chicken_edge_percent: number;
  chicken_max_stake: number;
  chicken_max_multiplier: number;
  // CHANGED (Round 64): Baccarat + lootbox knobs
  baccarat_enabled: boolean;
  baccarat_max_stake: number;
  lootbox_enabled: boolean;
  // CHANGED: arcade expansion (13 games) knobs
  fantan_enabled: boolean;
  fantan_max_stake: number;
  scratch_enabled: boolean;
  scratch_max_stake: number;
  megawheel_enabled: boolean;
  megawheel_max_stake: number;
  claw_enabled: boolean;
  claw_max_stake: number;
  penalty_enabled: boolean;
  penalty_max_stake: number;
  coinpusher_enabled: boolean;
  coinpusher_max_stake: number;
  pachinko_enabled: boolean;
  pachinko_max_stake: number;
  goldminer_enabled: boolean;
  goldminer_max_stake: number;
  spacedodge_enabled: boolean;
  spacedodge_max_stake: number;
  horseracing_enabled: boolean;
  horseracing_max_stake: number;
  rps_enabled: boolean;
  rps_max_stake: number;
  balloon_enabled: boolean;
  balloon_max_stake: number;
  treasuremap_enabled: boolean;
  treasuremap_max_stake: number;
  // CHANGED: the dragon-slot switch was removed with the slot cabinets.
  adult_confirmed?: boolean;
  // CHANGED: max buyback of the target tier, keyed by the tier you trade up FROM (item 3)
  tradeup_tier_caps?: Record<string, number>;
};

export const DEFAULT_STAKE_CONFIG: StakeConfig = {
  card_bonus_percent: 5,
  min_points: 1,
  max_value: 100000,
  daily_rounds: 300,
  tradeup_fee_percent: 10,
  tradeup_enabled: false,
  tradeup_tier_values: {},
  tradeup_max_chance: 90,
  casebreak_enabled: false,
  casebreak_edge_percent: 12,
  casebreak_max_cards: 50,
  crash_enabled: false,
  crash_edge_percent: 3,
  crash_max_multiplier: 25,
  crash_max_stake: 100000,
  mines_enabled: false,
  mines_edge_percent: 3,
  mines_max_stake: 100000,
  mines_max_multiplier: 250,
  plinko_enabled: false,
  plinko_max_stake: 100000,
  limbo_enabled: false,
  limbo_edge_percent: 3,
  limbo_max_stake: 100000,
  limbo_max_target: 10000,
  dice_enabled: false,
  dice_edge_percent: 3,
  dice_max_stake: 100000,
  wheel_enabled: false,
  wheel_max_stake: 100000,
  keno_enabled: false,
  keno_max_stake: 100000,
  coinflip_enabled: false,
  coinflip_edge_percent: 2,
  coinflip_max_stake: 100000,
  hilo_enabled: false,
  hilo_edge_percent: 3,
  hilo_max_stake: 100000,
  hilo_max_multiplier: 1000,
  tower_enabled: false,
  tower_edge_percent: 3,
  tower_max_stake: 100000,
  tower_max_multiplier: 1000,
  blackjack_enabled: false,
  blackjack_max_stake: 100000,
  chicken_enabled: false,
  chicken_edge_percent: 3,
  chicken_max_stake: 100000,
  chicken_max_multiplier: 5000,
  baccarat_enabled: false,
  baccarat_max_stake: 100000,
  lootbox_enabled: false,
  // CHANGED: arcade expansion (13 games) defaults
  fantan_enabled: false,
  fantan_max_stake: 100000,
  scratch_enabled: false,
  scratch_max_stake: 100000,
  megawheel_enabled: false,
  megawheel_max_stake: 100000,
  claw_enabled: false,
  claw_max_stake: 100000,
  penalty_enabled: false,
  penalty_max_stake: 100000,
  coinpusher_enabled: false,
  coinpusher_max_stake: 100000,
  pachinko_enabled: false,
  pachinko_max_stake: 100000,
  goldminer_enabled: false,
  goldminer_max_stake: 100000,
  spacedodge_enabled: false,
  spacedodge_max_stake: 100000,
  horseracing_enabled: false,
  horseracing_max_stake: 100000,
  rps_enabled: false,
  rps_max_stake: 100000,
  balloon_enabled: false,
  balloon_max_stake: 100000,
  treasuremap_enabled: false,
  treasuremap_max_stake: 100000,
  adult_confirmed: false,
};

const EMPTY_STAKE: StakeValue = {
  vaultIds: [],
  points: 0,
  stakeValue: 0,
  cardValueRaw: 0,
  cardValue: 0,
  cards: 0,
  ready: false,
  issues: [],
  preview: [],
};

const PAGE = 60;

export function StakeBuilder({
  userId,
  config,
  maxCards,
  value,
  onChange,
  disabled,
  label,
  hint,
  quickPoints = [100, 500, 1000, 5000],
  active = true,
  tier: tierProp,
  onTierChange,
  quickPick,
  allowMixed = false,
  refreshSignal = 0,
  cardsOnly = false,
  autoTier = false,
  selectableTiers,
}: {
  userId: string | null;
  config: StakeConfig;
  maxCards: number;
  value: StakeValue;
  onChange: (next: StakeValue) => void;
  disabled?: boolean;
  label?: [string, string];
  hint?: [string, string];
  quickPoints?: number[];
  /** the vault pane can be hidden (Crash only needs points) */
  active?: boolean;
  /** controlled tier filter, so a game can lock the selection to one tier */
  tier?: string;
  onTierChange?: (next: string) => void;
  /** show a "take the N cheapest" shortcut; used by trade-up to fill a round in one click */
  quickPick?: number;
  /** CHANGED: let the shortcut span tiers (Case Break accepts a mixed pile; trade-up does not) */
  allowMixed?: boolean;
  /** bump this after a round: the cards just spent must leave the grid */
  refreshSignal?: number;
  /** CHANGED: cards-only play — hide the points top-up entirely and force points to 0 (trade-up) */
  cardsOnly?: boolean;
  /** CHANGED: auto-detect the tier from the first picked card and lock the rest to it (trade-up) */
  autoTier?: boolean;
  /** Optional allow-list for auto-tier games; other games keep their existing picker behaviour. */
  selectableTiers?: readonly string[];
}) {
  const { lang } = useI18n();
  const th = lang === "th";
  const [rows, setRows] = useState<VaultRow[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [pointsText, setPointsText] = useState("");
  const [wallet, setWallet] = useState<number | null>(null);
  const [bonusFlash, setBonusFlash] = useState(0);
  // id → { value, meta } for every card ever selected. Without this, paging or searching the
  // vault silently dropped the value of the cards that scrolled out of the page.
  const [known, setKnown] = useState<Record<string, { value: number; name: string; image_small: string | null; image_large: string | null; tier?: string | null }>>({});
  const [tierState, setTierState] = useState("");
  const tier = tierProp ?? tierState;
  const setTier = (next: string) => {
    setTierState(next);
    onTierChange?.(next);
  };
  const [tiers, setTiers] = useState<{ code: string; name_th: string; name_en: string; color: string | null }[]>([]);
  const requestId = useRef(0);

  // serialise the selection into the URL-free state the games consume
  const selected = useMemo(() => new Set(value.vaultIds), [value.vaultIds]);
  const selectedRows = useMemo(
    () => value.preview.map((card) => ({ ...card, card_name: card.name, buyback_points_snapshot: card.value })),
    [value.preview],
  );

  // CHANGED (suggestion 5): `from` lets the picker page past the first 60 cards. from=0 replaces
  // (a fresh search/tier/round), from>0 appends the next page ("load more").
  const loadVault = useCallback(async (from = 0) => {
    if (!userId) {
      setRows([]);
      setHasMore(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    let q = supabase
      .from("tcg_v_vault")
      .select("id,card_id,card_name,image_small,image_large,rarity_tier,buyback_points_snapshot")
      .eq("user_id", userId)
      .eq("status", "in_vault");
    if (query.trim()) q = q.ilike("card_name", `%${query.replace(/[\\%_]/g, "\\$&")}%`);
    if (tier) q = q.eq("rarity_tier", tier);
    // cheapest first: the whole point of the bonus is to spend cards nobody wants
    const { data, error } = await q
      .order("buyback_points_snapshot", { ascending: true })
      .order("card_name", { ascending: true })
      .range(from, from + PAGE - 1);
    if (id !== requestId.current) return;
    setLoading(false);
    const list = error ? [] : ((data as VaultRow[] | null) ?? []);
    setHasMore(!error && list.length === PAGE);
    setRows((prev) => (from > 0 ? [...(prev ?? []), ...list] : list));
  }, [query, tier, userId]);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 220);
    return () => window.clearTimeout(t);
  }, [search]);

  // CHANGED: keep the points input in sync when the game resets the stake after a round.
  // Without this, the field kept showing the old top-up while the real stake was already 0.
  // Adjusting state during render (the React-recommended pattern) rather than in an effect,
  // so it does not trigger a cascading effect render.
  const [prevPoints, setPrevPoints] = useState(value.points);
  if (value.points !== prevPoints) {
    setPrevPoints(value.points);
    setPointsText(value.points ? String(value.points) : "");
  }

  useEffect(() => {
    const t = window.setTimeout(() => void loadVault(), 60);
    return () => window.clearTimeout(t);
  }, [loadVault, refreshSignal]);

  useEffect(() => {
    void Promise.all([
      supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color").order("sort_order", { ascending: true }),
      !cardsOnly && userId ? supabase.from("tcg_wallets").select("balance_points").eq("user_id", userId).maybeSingle() : Promise.resolve({ data: null }),
    ]).then(([tierResult, walletResult]) => {
      setTiers((tierResult.data as typeof tiers | null) ?? []);
      const balance = (walletResult.data as { balance_points: number } | null)?.balance_points;
      setWallet(balance === undefined || balance === null ? null : Number(balance));
    });
  }, [userId, bonusFlash, cardsOnly]);

  const emit = useCallback(
    (nextIds: string[], rawPoints: number, registry: typeof known = known) => {
      // CHANGED: cards-only games never spend points, whatever the caller passes.
      const nextPoints = cardsOnly ? 0 : rawPoints;
      const picked = nextIds
        .map((id) => ({ id, ...(registry[id] ?? { value: 0, name: "", image_small: null, image_large: null }) }))
        .filter((row) => row.name !== "" || row.value > 0);
      // CHANGED: Postgres treats a null rarity as common; the first selected card locks the tier.
      const detectedTier = autoTier && picked.length ? (picked[0].tier ?? "common") : picked.find((row) => row.tier)?.tier ?? null;
      const cardValueRaw = picked.reduce((sum, row) => sum + row.value, 0);
      const cardValue = Math.round(cardValueRaw * (1 + config.card_bonus_percent / 100));
      const stakeValue = cardValue + Math.max(0, nextPoints);
      const issues: string[] = [];
      if (nextIds.length === 0 && nextPoints === 0) issues.push("EMPTY_STAKE");
      if (nextPoints > 0 && nextPoints < config.min_points) issues.push("POINTS_BELOW_MIN");
      if (stakeValue > config.max_value) issues.push("STAKE_ABOVE_MAX");
      if (wallet !== null && nextPoints > wallet) issues.push("INSUFFICIENT_POINTS");
      if (nextIds.length > maxCards) issues.push("TOO_MANY_CARDS");
      if (autoTier && picked.some((row) => (row.tier ?? "common") !== detectedTier)) issues.push("MIXED_TIERS");
      if (autoTier && detectedTier && selectableTiers && !selectableTiers.includes(detectedTier)) issues.push("TOP_TIER");
      onChange({
        vaultIds: nextIds,
        points: nextPoints,
        stakeValue,
        cardValueRaw,
        cardValue,
        cards: nextIds.length,
        ready: issues.length === 0,
        issues,
        tier: detectedTier,
        preview: picked.slice(0, 8).map((row) => ({
          id: row.id,
          name: row.name,
          image_small: row.image_small,
          image_large: row.image_large,
          value: row.value,
        })),
      });
    },
    [autoTier, cardsOnly, config.card_bonus_percent, config.max_value, config.min_points, known, maxCards, onChange, selectableTiers, wallet],
  );

  // Learn the value of every card that appears, then re-price the current selection with it.
  useEffect(() => {
    if (!rows?.length) return;
    void Promise.resolve().then(() => {
      setKnown((previous) => {
        const next = { ...previous };
        rows.forEach((row) => {
          next[row.id] = {
            value: Number(row.buyback_points_snapshot || 0),
            name: row.card_name,
            image_small: row.image_small,
            image_large: row.image_large,
            // CHANGED: retain rarity when this cache refreshes so auto-tier survives paging/repricing.
            ...(autoTier ? { tier: row.rarity_tier ?? "common" } : {}),
          };
        });
        return next;
      });
    });
  }, [rows, autoTier]);

  // re-price whenever the registry grows (a card selected earlier finally has a value)
  const selectionKey = value.vaultIds.join(",");
  useEffect(() => {
    if (!selectionKey) return;
    emit(value.vaultIds, value.points);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the selection and registry size
  }, [selectionKey, Object.keys(known).length]);

  const toggle = (row: VaultRow) => {
    if (disabled) return;
    const has = selected.has(row.id);
    // CHANGED: in autoTier mode the first card picked locks the round to its tier — tapping a
    // card of another tier is refused here (the server would reject MIXED_TIERS anyway).
    const rowTier = row.rarity_tier ?? "common";
    if (!has && autoTier && ((value.tier && rowTier !== value.tier) || (selectableTiers && !selectableTiers.includes(rowTier)))) {
      sfx.error();
      return;
    }
    if (!has && value.vaultIds.length >= maxCards) {
      sfx.error();
      return;
    }
    const nextIds = has ? value.vaultIds.filter((id) => id !== row.id) : [...value.vaultIds, row.id];
    if (!has) sfx.select();
    const registry = {
      ...known,
      [row.id]: {
        value: Number(row.buyback_points_snapshot || 0),
        name: row.card_name,
        image_small: row.image_small,
        image_large: row.image_large,
        tier: autoTier ? rowTier : row.rarity_tier,
      },
    };
    setKnown(registry);
    emit(nextIds, value.points, registry);
  };

  const setPoints = (next: number) => {
    if (disabled) return;
    const clamped = Number.isFinite(next) ? Math.max(0, Math.floor(next)) : 0;
    setPointsText(clamped ? String(clamped) : "");
    emit(value.vaultIds, clamped);
  };

  /**
   * Fill the round with the cheapest cards on screen — the single most common setup ("just take
   * my five cheapest"). Cards are always taken from one tier, because a mixed selection is
   * refused by trade-up, and never past the card cap.
   */
  const quickFill = () => {
    if (disabled || !quickPick) return;
    // CHANGED: in auto-tier mode a shortcut may only add eligible cards of the existing tier.
    const pool = (rows ?? []).filter((row) => {
      if (selected.has(row.id)) return false;
      if (!autoTier) return true;
      const rowTier = row.rarity_tier ?? "common";
      return (!selectableTiers || selectableTiers.includes(rowTier)) && (!value.tier || rowTier === value.tier);
    });
    if (!pool.length) return;
    // Top up to the requirement rather than adding it again: with two cards already picked,
    // "take 5 cheapest" must give five in total, not seven.
    const slots = Math.max(0, Math.min(quickPick, maxCards) - value.vaultIds.length);
    if (slots === 0) {
      sfx.error();
      return;
    }
    // CHANGED: trade-up locks to one tier (the first row's tier decides); Case Break sets
    // allowMixed and takes the cheapest cards across all tiers to fill a pile in one click.
    const picks = allowMixed
      ? pool.slice(0, slots)
      : autoTier
        ? pool.filter((row) => (row.rarity_tier ?? "common") === (value.tier ?? pool[0].rarity_tier ?? "common")).slice(0, slots)
        : pool.filter((row) => row.rarity_tier === pool[0].rarity_tier).slice(0, Math.min(quickPick, slots));
    if (!picks.length) return;
    const registry = { ...known };
    picks.forEach((row) => {
      registry[row.id] = {
        value: Number(row.buyback_points_snapshot || 0),
        name: row.card_name,
        image_small: row.image_small,
        image_large: row.image_large,
        ...(autoTier ? { tier: row.rarity_tier ?? "common" } : {}),
      };
    });
    setKnown(registry);
    sfx.select();
    emit([...value.vaultIds, ...picks.map((row) => row.id)], value.points, registry);
  };

  const tierName = (code: string | null | undefined) => {
    if (!code) return th ? "ไม่ระบุ" : "—";
    const row = tiers.find((t) => t.code === code);
    return row ? (th ? row.name_th : row.name_en) : code;
  };

  if (!active) return null;

  const overBudget = value.stakeValue > config.max_value;

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {/* ── summary ─────────────────────────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-gradient-to-br from-violet/[0.09] via-transparent to-cyan/[0.06] p-3">
        <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-violet/20 blur-2xl" />
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/55">
              {label ? label[th ? 0 : 1] : th ? "เดิมพันรวม" : "Total stake"}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="font-display text-2xl font-extrabold leading-none tabular-nums text-white">
                {fmt(value.stakeValue)}
              </span>
              {!cardsOnly && <span className="text-[11px] font-medium text-white/55">{th ? "พอยต์" : "pts"}</span>}
            </div>
          </div>
          <div className="text-right text-[10px] leading-4">
            <div className="text-white/55">
              {th ? "การ์ด" : "cards"}{" "}
              <span className="font-semibold tabular-nums text-white/75">{value.cards}</span>
              {value.cardValue > 0 && (
                <span className="ml-1 text-emerald-300/80">
                  → {fmt(value.cardValue)}
                  <span className="ml-0.5 text-[9px] text-emerald-300/60">
                    (+{config.card_bonus_percent}%)
                  </span>
                </span>
              )}
            </div>
            {!cardsOnly && (
              <div className="text-white/55">
                {th ? "พอยต์" : "points"}{" "}
                <span className="font-semibold tabular-nums text-gold">{fmt(value.points)}</span>
              </div>
            )}
          </div>
        </div>

        {value.cardValue > 0 && (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-400/[0.07] px-2 py-1 text-[9.5px] leading-3 text-emerald-200/70">
            <Sparkles className="h-2.5 w-2.5 shrink-0" />
            {th
              ? `ใช้การ์ดได้โบนัส +${config.card_bonus_percent}% (${fmt(value.cardValueRaw)} → ${fmt(value.cardValue)})`
              : `Cards earn +${config.card_bonus_percent}% (${fmt(value.cardValueRaw)} → ${fmt(value.cardValue)})`}
          </div>
        )}

        {overBudget && (
          <div className="mt-2 flex items-center gap-1.5 text-[9.5px] text-amber-200/80">
            <X className="h-2.5 w-2.5" />
            {th ? `เกินเพดาน ${fmt(config.max_value)}` : `Over the ${fmt(config.max_value)} limit`}
          </div>
        )}
      </div>

      {/* ── points row ──────────────────────────────────────────────────── */}
      {/* CHANGED: hidden entirely in cards-only mode (trade-up plays with cards alone) */}
      {!cardsOnly && (
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/55">
            <Coins className="h-3 w-3 text-gold" /> {th ? "เติมพอยต์" : "Top up with points"}
          </span>
          {wallet !== null && (
            <span className="text-[10px] tabular-nums text-white/55">
              {th ? "มี" : "have"} {fmt(wallet)}
            </span>
          )}
        </div>
        {/* CHANGED (Round 49): BC-style amount control (field + ½/2× + preset chips)
            replaces the +100/+500/+1k/+5k add-chips; raising the amount still refreshes
            the wallet readout, as the old add-buttons did */}
        <StakeAmountInput
          compact
          value={pointsText}
          onChange={(text) => {
            const next = Number(text.replace(/[^0-9]/g, "")) || 0;
            if (next > value.points) {
              sfx.coin();
              setBonusFlash((n) => n + 1);
            }
            setPoints(next);
          }}
          disabled={disabled}
          th={th}
          accent="#f5c24b"
          min={config.min_points}
          max={wallet ?? undefined}
          presets={quickPoints}
        />
      </div>
      )}

      {/* ── vault picker ────────────────────────────────────────────────── */}
      <div className="min-h-0">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/55">
            <Layers className="h-3 w-3 text-violet-200" /> {th ? "เลือกการ์ด" : "Pick cards"}{" "}
            <span className="tabular-nums text-white/55">
              {value.cards}/{maxCards}
            </span>
          </span>
          {quickPick && (
            <button
              type="button"
              disabled={disabled || !rows?.length || value.cards >= Math.min(quickPick, maxCards)}
              onClick={quickFill}
              className="rounded-md border border-violet/35 bg-violet/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-100 transition hover:border-violet/70 hover:bg-violet/20 disabled:opacity-30"
            >
              {th ? `หยิบ ${quickPick} ใบถูกสุด` : `Take ${quickPick} cheapest`}
            </button>
          )}
          {hint && <span className="text-[9.5px] text-white/55">{hint[th ? 0 : 1]}</span>}
        </div>

        <div className="flex gap-1.5">
          <label className="relative block flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-white/55" />
            <Input
              className="h-8 pl-7 text-[11px]"
              value={search}
              disabled={disabled}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={th ? "ค้นหาการ์ด…" : "Search cards…"}
            />
          </label>
          <select
            value={tier}
            disabled={disabled}
            onChange={(e) => setTier(e.target.value)}
            aria-label={th ? "ระดับ" : "Tier"}
            className="h-8 max-w-[8.5rem] rounded-lg border border-white/12 bg-black/30 px-2 text-[11px] text-white/70 outline-none focus:border-violet/70"
          >
            <option value="">{th ? "ทุกระดับ" : "All tiers"}</option>
            {tiers.map((t) => (
              <option key={t.code} value={t.code}>
                {th ? t.name_th : t.name_en}
              </option>
            ))}
          </select>
        </div>

        {/* The list rarely fits a whole number of rows, so the bottom edge always cuts a card in
            half. A soft fade makes that read as "there is more below" instead of as a clipping bug. */}
        <div className="vault-scroll mt-1.5 max-h-[15.5rem] min-h-[6rem] overflow-y-auto overscroll-contain rounded-lg border border-white/[0.06] bg-black/20 p-1.5">
          {!userId ? (
            <p className="px-2 py-6 text-center text-[11px] text-white/55">
              {th ? "เข้าสู่ระบบเพื่อใช้การ์ดของคุณ" : "Sign in to use your cards"}
            </p>
          ) : loading && !rows?.length ? (
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : rows?.length ? (
            <div className="grid grid-cols-4 gap-1.5">
              {rows.map((row) => {
                const on = selected.has(row.id);
                const rowTier = row.rarity_tier ?? "common";
                const tierBlocked = autoTier && !on && Boolean((value.tier && rowTier !== value.tier) || (selectableTiers && !selectableTiers.includes(rowTier)));
                return (
                  <button
                    key={row.id}
                    type="button"
                    aria-pressed={on}
                    disabled={disabled || tierBlocked}
                    title={tierBlocked ? (th ? "เลือกระดับเดียวกันที่สามารถอัปได้" : "Choose an upgradable card of the same tier") : undefined}
                    onClick={() => toggle(row)}
                    className={`relative min-w-0 rounded-md border p-1 text-left transition ${autoTier ? "disabled:cursor-not-allowed disabled:opacity-40" : ""} ${
                      on
                        ? "border-violet/70 bg-violet/10 ring-1 ring-violet/40"
                        : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]"
                    }`}
                  >
                    {on && (
                      <span className="absolute right-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-violet text-white">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                    <CardImage
                      src={row.image_small}
                      fallbackSrc={row.image_large}
                      alt={row.card_name}
                      className="w-full rounded-md"
                      sizes="90px"
                    />
                    <div className="mt-1 truncate text-[9px] font-medium leading-3 text-white/75">{row.card_name}</div>
                    <div className="truncate text-[8px] leading-3 text-white/55">{tierName(row.rarity_tier)}</div>
                    <div className="text-[9px] font-bold leading-3 tabular-nums text-gold">
                      {fmt(Number(row.buyback_points_snapshot || 0))}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-2 py-6 text-center text-[11px] text-white/55">
              {query ? (th ? "ไม่พบการ์ดที่ค้นหา" : "No cards match") : th ? "ยังไม่มีการ์ดในคลัง" : "Your vault is empty"}
            </p>
          )}
          {/* CHANGED (suggestion 5): page past the first 60 cards instead of hiding the rest */}
          {hasMore && (
            <button
              type="button"
              disabled={disabled || loading}
              onClick={() => void loadVault(rows?.length ?? 0)}
              className="mt-1.5 flex h-8 w-full items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-[10px] font-semibold text-white/60 transition hover:border-violet/40 hover:text-violet-100 disabled:opacity-40"
            >
              {loading ? (th ? "กำลังโหลด…" : "Loading…") : th ? "โหลดการ์ดเพิ่ม" : "Load more cards"}
            </button>
          )}
        </div>

        {selectedRows.length > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center -space-x-1.5">
              {selectedRows.slice(0, 8).map((row) => (
                <span
                  key={row.id}
                  className="slot-pop h-7 w-6 overflow-hidden rounded border border-[#141722] bg-[#0d1118]"
                  title={row.card_name}
                >
                  <CardImage
                    src={row.image_small}
                    fallbackSrc={row.image_large}
                    alt={row.card_name}
                    className="rounded-none"
                    sizes="24px"
                  />
                </span>
              ))}
              {value.cards > 8 && <span className="ml-2 text-[10px] text-white/55">+{value.cards - 8}</span>}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => emit([], 0)}
              className="shrink-0 text-[10px] text-white/55 underline decoration-white/20 underline-offset-2 transition hover:text-white/70"
            >
              {th ? "ล้างทั้งหมด" : "Clear"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Small shared "stake is ready to play" guard used by all three boards. */
export function useStakeReady(value: StakeValue) {
  return value.ready && value.stakeValue > 0;
}

/** Shared card-shaped empty slot for the games' "what you will receive" panels. */
export function StakeHint({ children }: { children: React.ReactNode }) {
  return (
    <Card className="border-dashed bg-transparent p-3 text-[11px] leading-4 text-white/55">{children}</Card>
  );
}

export { EMPTY_STAKE };
export const stakeButtonLabel = (th: boolean) => (th ? "เริ่มรอบ" : "Play round");
export const stakeSignInLabel = (th: boolean) => (th ? "เข้าสู่ระบบ" : "Sign in");
export const StakeButton = Button;

/** Shown when the public config read failed: the board runs on baked-in defaults. */
export function ConfigWarning({ show, th }: { show: boolean; th: boolean }) {
  if (!show) return null;
  return (
    <div
      role="status"
      className="mt-4 flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-200/85"
    >
      <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" aria-hidden />
      {th
        ? "อ่านค่าตั้งต้นจากเซิร์ฟเวอร์ไม่ได้ กำลังใช้ค่ามาตรฐานชั่วคราว — ตัวเลขจริงจะยืนยันตอนเริ่มรอบ"
        : "Could not read the live settings; using defaults for now. Real numbers are confirmed when the round starts."}
    </div>
  );
}
