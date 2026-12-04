"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ShieldQuestion,
  Layers,
  LockKeyhole,
  Search,
  History,
  Sparkles,
  RotateCcw,
  ShieldCheck,
  Target,
  X,
  Zap,
} from "lucide-react";
import { CardImage } from "@/components/card-image";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { UpgradeDial, upgradeResultMessage, type DialOutcome } from "@/components/upgrade-dial";
import { ResultSummary } from "@/components/result-banner";
import { sfx } from "@/lib/sound";
import { PriceFilterBar, type PriceRange, type PriceSort } from "@/components/price-filter-bar";
import { FilterDrawer } from "@/components/filter-drawer";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Input, Select, Skeleton, useBodyScrollLock } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";

const INVENTORY_SORTS: { value: PriceSort; label: [string, string] }[] = [
  { value: "price-desc", label: ["ราคามาก → น้อย", "Price: high → low"] },
  { value: "price-asc", label: ["ราคาน้อย → มาก", "Price: low → high"] },
  { value: "name-asc", label: ["ชื่อ ก → ฮ", "Name A → Z"] },
  { value: "newest", label: ["เพิ่งได้มา", "Newest first"] },
];
const TARGET_SORTS: { value: PriceSort; label: [string, string] }[] = [
  { value: "price-asc", label: ["ราคาน้อย → มาก", "Price: low → high"] },
  { value: "price-desc", label: ["ราคามาก → น้อย", "Price: high → low"] },
  { value: "name-asc", label: ["ชื่อ ก → ฮ", "Name A → Z"] },
];

const PAGE_SIZE = 8; // 4 per row x 2 rows: smaller tiles, denser board
/** How long the landed needle stays on screen before the board zeroes itself. */
const ROUND_CLEAR_MS = 2200;
/** Mirror of the dial animation length, used by the watchdog below. */
const SPIN_MS = 4200;
const MAX_INPUT_CARDS = 10;

type VaultCard = {
  id: string;
  card_id: string;
  card_name: string;
  image_small: string | null;
  image_large: string | null;
  set_id: string;
  rarity_tier: string | null;
  tier_name_th: string | null;
  tier_name_en: string | null;
  tier_color: string | null;
  buyback_points_snapshot: number;
};

type TargetCard = {
  id: string;
  name: string;
  set_id: string;
  rarity_tier: string | null;
  image_small: string | null;
  image_large: string | null;
  buyback_points: number;
};

type TierOption = { code: string; name_th: string; name_en: string; color: string | null };
type SetOption = { id: string; name: string; series_id: string | null };
type UpgradeConfig = {
  enabled: boolean;
  maxChance: number;
  difficultyPercent: number;
  /** Hard floor: even a 1-point stake keeps this much of a chance. */
  minChance: number;
  adultConfirmed: boolean;
};
type UpgradeResponse = {
  ok: boolean;
  success: boolean;
  chance: number;
  submitted_value: number;
  target_value: number;
  multiplier?: number;
  consumed_count: number;
  reward_vault_id: string | null;
};

/**
 * Odds for a stake, identical to the SQL (`tcg_upgrade_cards`):
 *   chance = clamp(floor(submitted / target × difficulty), min_chance, cap)
 * Everything the player sees is derived here, so the board can never promise odds the server
 * will not honour — including the floor and the cap.
 */
function upgradeOdds(submitted: number, target: number, cap: number, difficulty: number, minChance: number) {
  if (submitted <= 0 || target <= submitted) return { chance: 0, multiplier: 0 };
  const chance = Math.max(minChance, Math.min(cap, Math.floor((submitted / target) * difficulty)));
  return { chance, multiplier: target / submitted };
}

/**
 * Highest win multiplier that still keeps the house edge. With a floor of `minChance`, any
 * target above `difficulty ÷ minChance` × stake would pay more than `difficulty%` on average —
 * i.e. the player would be profitable, so the server rejects it and the grid disables it.
 */
function maxWinMultiplier(difficulty: number, minChance: number) {
  return difficulty / Math.max(1, minChance);
}

/** Stake tiers a card-upgrade site would offer (x1.5 … x16 stairs). */
// CHANGED: the stake/multiplier ladder was removed by owner request — the target card is picked
// directly from the grid (or auto-chosen), so no multiplier shortcut constant is needed.
type UpgradeResult = { attempt: UpgradeResponse; target: TargetCard };
type HistoryItem = {
  created_at: string;
  success: boolean;
  chance: number;
  roll: number;
  submitted_value: number;
  target_value: number;
  reward_name: string | null;
  reward_image: string | null;
};
type History = {
  me: {
    attempts: number;
    wins: number;
    chance_sum: number;
    submitted_sum: number;
    won_sum: number;
    best_multiplier: number;
  } | null;
  items: HistoryItem[];
};

const DEFAULT_CONFIG: UpgradeConfig = {
  enabled: false,
  maxChance: 50,
  difficultyPercent: 82,
  minChance: 5,
  adultConfirmed: false,
};

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function CardUpgradeGame() {
  const { t, lang } = useI18n();
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const th = lang === "th";
  // CHANGED (Round 50): demo mode — the stake is a pretend point value fed through the
  // exact same odds/target machinery; no vault cards are ever touched.
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const demoSpend = demoWallet.spend;
  const demoGain = demoWallet.gain;
  const demoBalance = demoWallet.balance;
  const [demoStakeText, setDemoStakeText] = useState("");
  const demoStake = Math.max(0, Math.floor(Number(demoStakeText) || 0));
  const [demoItems, setDemoItems] = useState<HistoryItem[]>([]);
  // A demo round's history line (and any winnings) stays hidden until the needle
  // lands — recording it at tap time spoiled the spin (fixed with the real mode,
  // which already waited for settleAttempt).
  const pendingDemoSettle = useRef<{ item: HistoryItem; gain: number } | null>(null);
  const AGE_GATE_KEY = useMemo(() => (profile ? `tcg_age_gate_v1_${profile.id}` : null), [profile]);

  const [config, setConfig] = useState<UpgradeConfig>(DEFAULT_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [tiers, setTiers] = useState<TierOption[]>([]);
  const [sets, setSets] = useState<SetOption[]>([]);
  const [selectedInputs, setSelectedInputs] = useState<VaultCard[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<TargetCard | null>(null);
  // The attempt is only announced once the needle has come to rest.
  const [pending, setPending] = useState<UpgradeResult | null>(null);
  const [dialOutcome, setDialOutcome] = useState<DialOutcome>(null);
  // Reset nonce: bumping it parks the needle without clearing the result panel.
  const [dialReset, setDialReset] = useState(0);
  // True between "needle landed" and "board zeroed"; drives the auto-clear timer.
  const [roundSettled, setRoundSettled] = useState(false);
  // Fast play: after the first confirmed round this browser stops asking, like every
  // production card-upgrade site. The confirm is opt-out, never opt-in-hidden.
  const [fastPlay, setFastPlay] = useState(false);
  const [history, setHistory] = useState<History | null>(null);
  const shownHistory: History | null = demo ? { me: null, items: demoItems } : history;
  const [busy, setBusy] = useState(false);
  // Age gate: asked once per browser once an adult age is on the profile; the profile
  // age itself is the authority, so a stored gate answer keeps the popup away.
  const [ageGate, setAgeGate] = useState<{ ready: boolean; confirmed: boolean }>({ ready: false, confirmed: false });
  const operationKey = useRef<string | null>(null);

  const [inventory, setInventory] = useState<VaultCard[]>([]);
  const [inventoryQuery, setInventoryQuery] = useState("");
  const [inventorySearch, setInventorySearch] = useState("");
  const [inventoryTier, setInventoryTier] = useState("");
  const [inventorySet, setInventorySet] = useState("");
  const [inventoryRange, setInventoryRange] = useState<PriceRange>({ min: "", max: "" });
  const [inventoryRangeQuery, setInventoryRangeQuery] = useState<PriceRange>({ min: "", max: "" });
  const [inventorySort, setInventorySort] = useState<PriceSort>("price-desc");

  const [inventoryPage, setInventoryPage] = useState(0);
  const [inventoryHasMore, setInventoryHasMore] = useState(false);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const inventoryRequest = useRef(0);

  const [targets, setTargets] = useState<TargetCard[]>([]);
  const [targetQuery, setTargetQuery] = useState("");
  const [targetSearch, setTargetSearch] = useState("");
  const [targetTier, setTargetTier] = useState("");
  const [targetSet, setTargetSet] = useState("");
  const [targetRange, setTargetRange] = useState<PriceRange>({ min: "", max: "" });
  const [targetRangeQuery, setTargetRangeQuery] = useState<PriceRange>({ min: "", max: "" });
  const [targetSort, setTargetSort] = useState<PriceSort>("price-asc");

  const [targetPage, setTargetPage] = useState(0);
  const [targetHasMore, setTargetHasMore] = useState(false);
  const [targetLoading, setTargetLoading] = useState(false);
  const targetRequest = useRef(0);
  // The multiplier the player asked for: null = "whatever is closest above my value".
  // `autoTarget` caches the card that multiplier resolved to, so the label and the selection
  // cannot disagree while a new page is loading.
  // CHANGED: autoTier removed with the ladder; the auto-picker now always aims at the cheapest
  // card above the stake, and the player overrides it by clicking a target card.
  const [autoTarget, setAutoTarget] = useState<TargetCard | null>(null);
  const [autoMiss, setAutoMiss] = useState(false);
  const autoKey = useRef("");
  // true while the current target came from the automatic picker
  const autoChosen = useRef(true);

  const submittedValue = useMemo(
    () =>
      demo
        ? demoStake
        : selectedInputs.reduce((sum, card) => sum + Number(card.buyback_points_snapshot || 0), 0),
    [demo, demoStake, selectedInputs],
  );
  const safeMaxChance = Math.max(1, Math.min(70, Math.floor(config.maxChance || 50)));
  const safeDifficulty = Math.max(25, Math.min(200, Math.floor(config.difficultyPercent || 82)));
  const safeMinChance = Math.max(1, Math.min(safeMaxChance, Math.floor(config.minChance || 5)));
  const maxWin = maxWinMultiplier(safeDifficulty, safeMinChance);
  const odds = useMemo(
    () =>
      upgradeOdds(
        submittedValue,
        selectedTarget?.buyback_points ?? 0,
        safeMaxChance,
        safeDifficulty,
        safeMinChance,
      ),
    [safeDifficulty, safeMaxChance, safeMinChance, selectedTarget, submittedValue],
  );
  const estimatedChance = odds.chance;
  // CHANGED: tierTargets (the multiplier ladder data) removed with the ladder UI.
  // ── automatic target finding ────────────────────────────────────────────
  // A page of 8 cards is useless when the one you want is 40 pages away, and the grid used to
  // refuse every card worth less than the stake without saying so. This asks the database for
  // the cards that actually qualify and jumps straight to the best one:
  //   want = null            → the cheapest card worth more than the stake
  //   want = tier × stake    → the card closest to that price, inside the house edge
  const applyPick = useCallback((pick: TargetCard) => {
    setAutoMiss(false);
    autoChosen.current = true;
    setAutoTarget(pick);
    setSelectedTarget(pick);
    setPending(null);
    operationKey.current = null;
    // Centre the grid on the chosen price instead of leaving it on a far-off page. Expressed in
    // money rather than "page N of the old query", so it survives the filter reload.
    const around = Math.max(1, Math.floor(pick.buyback_points * 0.85));
    setTargetRange((previous) =>
      Number(previous.min) === around ? previous : { ...previous, min: String(around) },
    );
  }, []);

  const findTarget = useCallback(
    async (want: number | null) => {
      if (submittedValue <= 0) return;
      const ceiling = Math.max(submittedValue + 1, Math.floor(submittedValue * maxWin));
      const base = supabase
        .from("tcg_cards")
        .select("id,name,set_id,rarity_tier,image_small,image_large,buyback_points");

      // "Cheapest card worth more than my stake" is one row, no scan needed.
      if (want === null) {
        const { data } = await base
          .gt("buyback_points", submittedValue)
          .order("buyback_points", { ascending: true })
          .limit(1);
        const pick = ((data as TargetCard[] | null) ?? [])[0];
        if (!pick) {
          setAutoMiss(true);
          return;
        }
        applyPick({ ...pick, buyback_points: Number(pick.buyback_points ?? 0) });
        return;
      }

      // "Closest to x-multiplier" needs a band around the wanted price. Asking for the cheap end
      // of the whole allowed window would always return the cheapest card, not the closest one,
      // so the band is tried narrow first and widened only if it holds nothing.
      const target = Math.min(ceiling, Math.max(submittedValue + 1, Math.round(want)));
      const bands: [number, number][] = [
        [target * 0.8, target * 1.2],
        [target * 0.5, target * 1.6],
        [submittedValue + 1, ceiling],
      ];
      for (const [lo, hi] of bands) {
        const { data } = await base
          .gte("buyback_points", Math.max(submittedValue + 1, Math.floor(lo)))
          .lte("buyback_points", Math.min(ceiling, Math.ceil(hi)))
          .order("buyback_points", { ascending: true })
          .limit(300);
        const rows = ((data as TargetCard[] | null) ?? []).map((card) => ({
          ...card,
          buyback_points: Number(card.buyback_points ?? 0),
        }));
        if (!rows.length) continue;
        const pick = rows.reduce((best, card) =>
          Math.abs(card.buyback_points - target) < Math.abs(best.buyback_points - target) ? card : best,
        );
        applyPick(pick);
        return;
      }
      setAutoMiss(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyPick is stable in behaviour
    [submittedValue, maxWin],
  );

  // ── the automatic pick runs by itself ──────────────────────────────────
  // First card worth more than the stake is chosen with no click, and when the stake or the
  // requested multiplier changes it is re-run. It never fights a card the player picked by hand.
  useEffect(() => {
    if (submittedValue <= 0 || configLoading || !config.enabled) return;
    const key = `${submittedValue}:auto`;
    if (autoKey.current === key && autoChosen.current) return;
    // CHANGED: a new stake hands the board back to the auto-picker (cheapest card above stake);
    // a card the player clicked while the stake stayed put is never overwritten.
    autoKey.current = key;
    autoChosen.current = true;
    void findTarget(null);
  }, [submittedValue, configLoading, config.enabled, findTarget]);

  const targetTooHigh = Boolean(
    selectedTarget && submittedValue > 0 && selectedTarget.buyback_points > submittedValue * maxWin,
  );
  const targetIsEligible = Boolean(
    selectedTarget && selectedTarget.buyback_points > submittedValue && submittedValue > 0 && !targetTooHigh,
  );
  // The profile age is the first signal; a recorded confirmation (tcg_confirm_adult) is the fallback.
  const isAdult = Boolean(profile && (Number(profile.age) >= 18 || config.adultConfirmed));

  // Resolve the stored answer once per account. An age of 18+ on the profile needs no
  // question at all: the gate opens already confirmed and never appears.
  useEffect(() => {
    if (!AGE_GATE_KEY || !profile) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(AGE_GATE_KEY);
      } catch {
        stored = null;
      }
      setAgeGate({ ready: true, confirmed: config.adultConfirmed || stored === "yes" });
    });
    return () => {
      cancelled = true;
    };
  }, [AGE_GATE_KEY, config.adultConfirmed, profile]);

  // Answering "yes" is stored on the profile too, so the question never comes back —
  // not on another device and not after clearing browser storage.
  const rememberAge = (value: "yes" | "no") => {
    if (AGE_GATE_KEY) {
      try {
        window.localStorage.setItem(AGE_GATE_KEY, value);
      } catch {
        /* storage can be blocked; the profile column is the durable record */
      }
    }
    setAgeGate({ ready: true, confirmed: value === "yes" });
    if (value === "no") return;
    void supabase.rpc("tcg_confirm_adult").then(({ error }) => {
      if (!error) setConfig((previous) => ({ ...previous, adultConfirmed: true }));
    });
  };

  // The gate shows on entry and again if a player dismisses it without answering "yes".
  const showAgeGate = !demo && Boolean(profile && config.enabled && ageGate.ready && !ageGate.confirmed);
  // CHANGED: lock only when the age dialog is actually rendered, not during loading.
  useBodyScrollLock(showAgeGate && !authLoading && !configLoading);

  const canPlay = demo
    ? Boolean(
        config.enabled &&
          !configLoading &&
          !busy &&
          !pending &&
          demoStake > 0 &&
          demoStake <= demoBalance &&
          selectedTarget &&
          targetIsEligible,
      )
    : Boolean(
        profile &&
          isAdult &&
          ageGate.confirmed &&
          config.enabled &&
          !configLoading &&
          !busy &&
          selectedInputs.length > 0 &&
          selectedTarget &&
          targetIsEligible,
      );

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const [configResult, tierResult, setResult] = await Promise.all([
        supabase.rpc("tcg_upgrade_public_config"),
        supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color").order("sort_order", { ascending: true }),
        supabase.from("tcg_sets").select("id,name,series_id").order("name", { ascending: true }),
      ]);
      if (!mounted) return;

      if (configResult.error || !configResult.data) {
        // The optional config read failing must not take the whole game down: the server clamps
        // every value anyway, so fall back to the documented defaults and keep playing.
        setConfig({ ...DEFAULT_CONFIG, enabled: true });
      } else {
        const row = configResult.data as {
          enabled?: boolean;
          max_chance?: number;
          difficulty_percent?: number;
          min_chance?: number;
          adult_confirmed?: boolean;
        };
        const cap = Number(row.max_chance);
        const difficulty = Number(row.difficulty_percent);
        const minChance = Number(row.min_chance);
        setConfig({
          enabled: row.enabled === true,
          maxChance: Number.isFinite(cap) ? Math.max(1, Math.min(70, Math.floor(cap))) : 50,
          difficultyPercent: Number.isFinite(difficulty) ? Math.max(25, Math.min(200, Math.floor(difficulty))) : 82,
          minChance: Number.isFinite(minChance) ? Math.max(1, Math.min(20, Math.floor(minChance))) : 5,
          adultConfirmed: row.adult_confirmed === true,
        });
      }
      setTiers((tierResult.data as TierOption[] | null) ?? []);
      setSets((setResult.data as SetOption[] | null) ?? []);
    };
    // A rejected read used to leave the board on skeletons for ever (nothing ever set
    // configLoading back to false), which read as "the cards are locked and nothing works".
    void load()
      .catch(() => {
        setConfig({ ...DEFAULT_CONFIG, enabled: true });
      })
      .finally(() => {
        if (mounted) setConfigLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const loadInventory = useCallback(
    async (page = 0) => {
      if (!profile) {
        setInventory([]);
        setInventoryHasMore(false);
        setInventoryLoading(false);
        return;
      }
      const requestId = page === 0 ? ++inventoryRequest.current : inventoryRequest.current;
      setInventoryLoading(true);
      let query = supabase
        .from("tcg_v_vault")
        .select("id,card_id,card_name,image_small,image_large,set_id,rarity_tier,tier_name_th,tier_name_en,tier_color,buyback_points_snapshot")
        .eq("user_id", profile.id)
        .eq("status", "in_vault");
      if (inventoryQuery.trim()) query = query.ilike("card_name", `%${escapeLike(inventoryQuery.trim())}%`);
      if (inventoryTier) query = query.eq("rarity_tier", inventoryTier);
      if (inventorySet) query = query.eq("set_id", inventorySet);
      if (inventoryRangeQuery.min) query = query.gte("buyback_points_snapshot", Number(inventoryRangeQuery.min));
      if (inventoryRangeQuery.max) query = query.lte("buyback_points_snapshot", Number(inventoryRangeQuery.max));
      // Highest value first by default: the cards worth upgrading are at the top.
      query = inventorySort === "price-asc"
        ? query.order("buyback_points_snapshot", { ascending: true })
        : inventorySort === "name-asc"
          ? query.order("card_name", { ascending: true })
          : inventorySort === "newest"
            ? query.order("acquired_at", { ascending: false })
            : query.order("buyback_points_snapshot", { ascending: false });
      const { data, error } = await query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (requestId !== inventoryRequest.current) return;
      setInventoryLoading(false);
      if (error) {
        if (page === 0) setInventory([]);
        push(th ? "โหลดคลังการ์ดไม่สำเร็จ" : "Could not load your vault cards", "error");
        return;
      }
      const rows = (data as VaultCard[] | null) ?? [];
      setInventory(rows);
      setInventoryPage(page);
      setInventoryHasMore(rows.length === PAGE_SIZE);
    },
    [inventoryQuery, inventoryRangeQuery, inventorySet, inventorySort, inventoryTier, profile, push, th],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadInventory(0), 220);
    return () => {
      window.clearTimeout(timer);
      inventoryRequest.current += 1;
    };
  }, [loadInventory]);

  useEffect(() => {
    const timer = window.setTimeout(() => setInventoryQuery(inventorySearch.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [inventorySearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setInventoryRangeQuery(inventoryRange), 300);
    return () => window.clearTimeout(timer);
  }, [inventoryRange]);

  const loadTargets = useCallback(
    async (page = 0) => {
      const requestId = page === 0 ? ++targetRequest.current : targetRequest.current;
      setTargetLoading(true);
      let query = supabase
        .from("tcg_cards")
        .select("id,name,set_id,rarity_tier,image_small,image_large,buyback_points")
        .gt("buyback_points", submittedValue);
      if (targetQuery.trim()) query = query.ilike("name", `%${escapeLike(targetQuery.trim())}%`);
      if (targetTier) query = query.eq("rarity_tier", targetTier);
      if (targetSet) query = query.eq("set_id", targetSet);
      if (targetRangeQuery.min) query = query.gte("buyback_points", Number(targetRangeQuery.min));
      if (targetRangeQuery.max) query = query.lte("buyback_points", Number(targetRangeQuery.max));
      query = targetSort === "price-desc"
        ? query.order("buyback_points", { ascending: false })
        : targetSort === "name-asc"
          ? query.order("name", { ascending: true })
          : query.order("buyback_points", { ascending: true }).order("name", { ascending: true });
      const { data, error } = await query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (requestId !== targetRequest.current) return;
      setTargetLoading(false);
      if (error) {
        if (page === 0) setTargets([]);
        push(th ? "โหลดการ์ดเป้าหมายไม่สำเร็จ" : "Could not load target cards", "error");
        return;
      }
      const rows = ((data as TargetCard[] | null) ?? []).map((card) => ({
        ...card,
        buyback_points: Number(card.buyback_points ?? 0),
      }));
      setTargets(rows);
      setTargetPage(page);
      setTargetHasMore(rows.length === PAGE_SIZE);
    },
    [push, submittedValue, targetQuery, targetRangeQuery, targetSet, targetSort, targetTier, th],
  );

  useEffect(() => {
    // New filters mean a new result set; page 2 of the previous query must never linger.
    targetRequest.current += 1;
    const timer = window.setTimeout(() => void loadTargets(0), 180);
    return () => {
      window.clearTimeout(timer);
      targetRequest.current += 1;
    };
  }, [loadTargets]);

  useEffect(() => {
    const timer = window.setTimeout(() => setTargetQuery(targetSearch.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [targetSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setTargetRangeQuery(targetRange), 300);
    return () => window.clearTimeout(timer);
  }, [targetRange]);

  const tierName = useCallback(
    (code: string | null | undefined) => {
      if (!code) return th ? "ไม่ระบุระดับ" : "Unranked";
      const tier = tiers.find((row) => row.code === code);
      if (!tier) return code;
      return th ? tier.name_th : tier.name_en;
    },
    [th, tiers],
  );

  const setName = useCallback(
    (id: string) => sets.find((row) => row.id === id)?.name ?? id,
    [sets],
  );

  const toggleInput = (card: VaultCard) => {
    // Selecting cards is the next round's setup — it must not cancel the round that is
    // currently resolving on the dial (that used to swallow the result entirely).
    if (busy || pending) return;
    operationKey.current = null;
    setSelectedInputs((previous) => {
      if (previous.some((item) => item.id === card.id)) return previous.filter((item) => item.id !== card.id);
      if (previous.length >= MAX_INPUT_CARDS) {
        push(t("games.upgrade.limit"), "info");
        return previous;
      }
      return [...previous, card];
    });
  };

  const loadHistory = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase.rpc("tcg_upgrade_history", { p_limit: 8 });
    setHistory((data as History | null) ?? null);
  }, [profile]);

  useEffect(() => {
    void Promise.resolve().then(loadHistory);
  }, [loadHistory]);

  /** Put the whole board back to zero: needle, chance readout, cards and target. */
  const resetBoard = useCallback(() => {
    setPending(null);
    setDialOutcome(null);
    setDialReset((n) => n + 1);
  }, []);

  // Keep the landed position on screen for a moment, then zero the board automatically.
  // This is scheduled from the landing (not from the spin start), so a slow spin can never be
  // cut short by the cleanup timer.
  useEffect(() => {
    if (!roundSettled) return;
    const id = window.setTimeout(() => {
      setRoundSettled(false);
      resetBoard();
    }, ROUND_CLEAR_MS);
    return () => window.clearTimeout(id);
  }, [resetBoard, roundSettled]);

  const flushDemoSettle = useCallback(() => {
    const held = pendingDemoSettle.current;
    if (!held) return;
    pendingDemoSettle.current = null;
    if (held.gain > 0) demoGain(held.gain);
    setDemoItems((items) => [held.item, ...items].slice(0, 8));
  }, [demoGain]);

  // Watchdog: if the inner <canvas>/rAF loop ever fails to finish (tab backgrounded, browser
  // throttling), clear the round anyway so the board can never lock itself.
  useEffect(() => {
    if (!pending) return;
    const id = window.setTimeout(() => {
      setRoundSettled(false);
      resetBoard();
      if (demo) flushDemoSettle();
      else {
        void loadHistory();
        void refresh();
      }
    }, SPIN_MS + 2500);
    return () => window.clearTimeout(id);
  }, [demo, flushDemoSettle, loadHistory, pending, refresh, resetBoard]);

  const attemptUpgrade = async () => {
    sfx.bet();
    // CHANGED (Round 50): demo attempt — same chance formula, rolled locally; the stake
    // leaves the pretend wallet and a win credits the target's value back to it.
    if (demo) {
      if (!selectedTarget || !targetIsEligible || demoStake <= 0 || busy || pending) return;
      const target = selectedTarget;
      const chance = estimatedChance;
      demoSpend(demoStake);
      const roll = 1 + Math.floor(Math.random() * 100);
      const success = roll <= chance;
      const attempt: UpgradeResponse = {
        ok: true,
        success,
        chance,
        submitted_value: demoStake,
        target_value: target.buyback_points,
        multiplier: target.buyback_points / Math.max(1, demoStake),
        consumed_count: 0,
        reward_vault_id: null,
      };
      pendingDemoSettle.current = {
        gain: success ? target.buyback_points : 0,
        item: {
          created_at: new Date().toISOString(),
          success,
          chance,
          roll,
          submitted_value: demoStake,
          target_value: target.buyback_points,
          reward_name: success ? target.name : null,
          reward_image: success ? target.image_small : null,
        },
      };
      setRoundSettled(false);
      setPending({ attempt, target });
      setDialOutcome({
        success,
        chance,
        multiplier: target.buyback_points / Math.max(1, demoStake),
        id: Date.now(),
      });
      return;
    }
    if (!profile || !selectedTarget || !targetIsEligible || selectedInputs.length === 0) return;
    if (busy || pending) return; // one attempt at a time: busy covers the RPC, pending the spin
    if (!isAdult) {
      push(t("games.upgrade.ageRequired"), "error");
      return;
    }
    if (!ageGate.confirmed) {
      push(t("games.upgrade.ageQuestion"), "error");
      return;
    }
    const target = selectedTarget;
    const submitted = [...selectedInputs];
    const confirmed = fastPlay ? true : await confirm({
      title: t("games.upgrade.confirmTitle"),
      body: t("games.upgrade.confirmBody"),
      details: [
        {
          label: t("games.upgrade.consumed"),
          from: `${submitted.length} ${th ? "ใบ" : "cards"}`,
          to: `${fmt(submittedValue)} ${t("common.points")}`,
        },
        {
          label: t("games.upgrade.target"),
          from: target.name,
          to: `${fmt(target.buyback_points)} ${t("common.points")}`,
        },
        {
          label: t("games.upgrade.chance"),
          from: `${estimatedChance}%`,
          to: "",
        },
      ],
      confirmText: t("games.upgrade.confirmAction"),
      tone: "danger",
    });
    if (!confirmed) return;
    if (!fastPlay) setFastPlay(true);

    setBusy(true);
    const idempotencyKey = operationKey.current ?? uid();
    operationKey.current = idempotencyKey;
    const { data, error } = await supabase.rpc("tcg_upgrade_cards", {
      p_vault_ids: submitted.map((card) => card.id),
      p_target_card_id: target.id,
      p_idem: idempotencyKey,
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      const message = error.message;
      if (message.includes("AGE_RESTRICTED")) push(t("games.upgrade.ageRequired"), "error");
      else if (message.includes("GAME_DISABLED")) push(t("games.upgrade.disabled"), "error");
      else if (message.includes("LEGAL_CONFIRMATION_REQUIRED")) push(t("games.upgrade.ageQuestion"), "error");
      else if (message.includes("ITEMS_NOT_ELIGIBLE")) {
        operationKey.current = null;
        setSelectedInputs([]);
        push(th ? "การ์ดบางใบไม่พร้อมใช้งานแล้ว กรุณาเลือกใหม่" : "Some selected cards are no longer eligible. Please choose again.", "error");
      } else if (message.includes("TARGET_ABOVE_MAX_MULTIPLIER")) {
        operationKey.current = null;
        setSelectedTarget(null);
        push(t("games.upgrade.targetTooHigh"), "error");
      } else if (message.includes("TARGET_NOT_HIGHER")) {
        operationKey.current = null;
        setSelectedTarget(null);
        push(t("games.upgrade.targetTooLow"), "error");
      }
      else if (message.includes("AUTH_REQUIRED")) push(t("games.upgrade.signin"), "error");
      else push(th ? "เริ่มรอบไม่ได้ กรุณาลองอีกครั้ง" : "The round could not start. Please try again.", "error");
      await loadInventory(0);
      return;
    }

    operationKey.current = null;
    const attempt = data as UpgradeResponse;
    // Hold the outcome back until the needle lands so the dial, not a toast, tells the story.
    setRoundSettled(false);
    setPending({ attempt, target });
    setDialOutcome({
      success: attempt.success,
      chance: attempt.chance,
      multiplier: Number(attempt.multiplier ?? target.buyback_points / Math.max(1, attempt.submitted_value)),
      id: Date.now(),
    });
    setSelectedInputs([]);
    setSelectedTarget(null);
    void loadInventory(0);
    // The wallet refresh waits for settleAttempt: applying it now would move the
    // balance mid-spin and give the result away before the needle lands.
  };

  // Reveal the outcome only after the needle lands; the board later resets as before.
  const settleAttempt = useCallback(() => {
    setPending(null);
    setRoundSettled(true);
    if (demo) flushDemoSettle();
    else {
      void loadHistory();
      void refresh();
    }
  }, [demo, flushDemoSettle, loadHistory, refresh]);


  const filterSelect = (value: string, onChange: (value: string) => void, label: string, options: { value: string; label: string }[], placeholder: string) => (
    <Select
      className="h-9 text-xs"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </Select>
  );

  const tierOptions = tiers.map((tier) => ({ value: tier.code, label: th ? tier.name_th : tier.name_en }));
  const setOptions = sets.map((set) => ({ value: set.id, label: set.name }));

  if (authLoading || configLoading) {
    return (
      <div className="mx-auto flex w-full flex-col px-3 py-3 sm:px-4 lg:h-[calc(100dvh-4rem)] lg:overflow-hidden">
        <Skeleton className="h-10 w-56" />
        <div className="mt-5 grid gap-4 lg:grid-cols-3"><Skeleton className="h-[30rem]" /><Skeleton className="h-[30rem]" /><Skeleton className="h-[30rem]" /></div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full flex-col px-3 py-3 sm:px-4 lg:h-[calc(100dvh-4rem)] lg:overflow-hidden">
      {/* One-time age gate: asked when entering the game, then remembered per account. */}
      {showAgeGate && (
        <div className="mobile-safe-overlay fixed inset-0 z-[93] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
          <div className="mobile-dialog-panel animate-up max-h-[min(92dvh,calc(100dvh-2rem))] w-full max-w-sm overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom rounded-2xl border border-white/12 bg-[#13161f] p-5 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gold/25 bg-gold/10 text-gold">
                <ShieldQuestion className="h-4 w-4" />
              </span>
              <h2 id="age-gate-title" className="font-display text-base font-bold text-white">{t("games.upgrade.ageTitle")}</h2>
            </div>
            <p className="mt-3 text-xs leading-5 text-white/55">{t("games.upgrade.ageBody")}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                size="md"
                onClick={() => {
                  // Declining leaves the game for the storefront.
                  rememberAge("no");
                  router.replace("/");
                }}
              >
                {t("games.upgrade.ageNo")}
              </Button>
              <Button
                variant="gold"
                size="md"
                onClick={() => {
                  rememberAge("yes");
                  push(t("games.upgrade.ageVerified"), "success");
                }}
              >
                {t("games.upgrade.ageYes")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/games"
            aria-label={t("games.upgrade.back")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition hover:border-white/20 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-display text-lg font-extrabold sm:text-xl">{t("games.upgrade.title")}</h1>
            <p className="hidden truncate text-[11px] text-white/40 sm:block">{t("games.upgrade.sub")}</p>
          </div>
        </div>
        <Badge className={config.enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
          <span className={`h-1.5 w-1.5 rounded-full ${config.enabled ? "bg-emerald-400" : "bg-white/35"}`} />
          {config.enabled ? t("games.upgrade.active") : t("games.upgrade.notActive")}
        </Badge>
      </div>

      <PlayModeToggle th={th} />

      {!config.enabled && (
        <div role="status" className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-white/55">
          <LockKeyhole className="h-4 w-4 shrink-0" />
          <span>{t("games.upgrade.disabled")}</span>
        </div>
      )}

      <div className="mt-3 grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-3">
        {demo ? (
          <Card className="order-2 flex min-h-0 flex-col overflow-hidden p-4 lg:order-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <Layers className="h-4 w-4 text-violet-200" />
              {th ? "เดิมพันเดโม่" : "Demo stake"}
            </div>
            <div className="mt-3">
              <StakeAmountInput
                label={th ? "มูลค่าเดิมพัน (พอยต์จำลอง)" : "Stake value (pretend points)"}
                value={demoStakeText}
                onChange={setDemoStakeText}
                disabled={busy || Boolean(pending)}
                th={th}
                accent="#7c5cff"
                min={1}
                max={demoBalance}
              />
            </div>
            <div className="mt-3 rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2 text-[10px] leading-4 text-white/50">
              {th
                ? "โหมดเดโม่ใช้มูลค่านี้แทนการ์ดในคลัง — เลือกการ์ดเป้าหมายจากแผงขวา แล้วกดอัปเกรดได้เลย โอกาสสำเร็จคิดด้วยสูตรเดียวกับของจริง"
                : "Demo mode uses this value instead of vault cards — pick a target on the right and upgrade. The odds use the exact real formula."}
            </div>
            <div className="mt-3 flex items-center justify-between rounded-lg border border-violet/25 bg-violet/10 px-3 py-2">
              <span className="text-[10px] text-violet-100/60">{th ? "มูลค่าที่ส่ง" : "Submitted"}</span>
              <span className="font-display text-base font-extrabold tabular-nums text-violet-100">{fmt(submittedValue)}</span>
            </div>
          </Card>
        ) : (
          <>
        {/* ---------- vault / submitted cards ---------- */}
        <Card className="order-2 flex min-h-0 flex-col overflow-hidden p-0 lg:order-1">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <Layers className="h-4 w-4 text-violet-200" />
              {t("games.upgrade.inventory")}
            </div>
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white/55">
              {selectedInputs.length}/{MAX_INPUT_CARDS}
            </span>
          </div>

          <FilterDrawer
            title={[th ? "ค้นหา / ตัวกรอง" : "Search / filters", "Search / filters"]}
            activeCount={[inventorySearch.trim(), inventoryTier, inventorySet, inventoryRange.min, inventoryRange.max].filter(Boolean).length}
            defaultOpen={false}
          >
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <Input className="h-9 pl-8 text-xs" value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.search")} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {filterSelect(inventoryTier, setInventoryTier, t("games.upgrade.category"), tierOptions, t("games.upgrade.allCategories"))}
              {filterSelect(inventorySet, setInventorySet, t("games.upgrade.set"), setOptions, t("games.upgrade.allSets"))}
            </div>
            <PriceFilterBar
              range={inventoryRange}
              onRangeChange={setInventoryRange}
              sort={inventorySort}
              onSortChange={setInventorySort}
              sorts={INVENTORY_SORTS}
              unitLabel={th ? "พอยต์" : "pts"}
              onReset={() => {
                setInventoryRange({ min: "", max: "" });
                setInventorySearch("");
                setInventoryTier("");
                setInventorySet("");
              }}
            />
          </FilterDrawer>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            {!profile && !authLoading ? (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <Layers className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs leading-5 text-white/45">{t("games.upgrade.signinHint")}</p>
                <Link href="/login" className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-violet px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110">
                  <LockKeyhole className="h-3.5 w-3.5" /> {t("games.upgrade.signin")}
                </Link>
              </div>
            ) : inventoryLoading && inventory.length === 0 ? (
              <div className="grid grid-cols-4 gap-1.5">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
            ) : inventory.length ? (
              <div className="grid grid-cols-4 content-start gap-1.5">
                {inventory.map((card) => {
                  const active = selectedInputs.some((item) => item.id === card.id);
                  const price = Number(card.buyback_points_snapshot || 0);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleInput(card)}
                      className={`group relative min-w-0 rounded-md border p-1 text-left transition ${
                        active
                          ? "border-violet/70 bg-violet/10 ring-1 ring-violet/40"
                          : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]"
                      }`}
                    >
                      {active && (
                        <span className="absolute right-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-violet text-white">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.card_name} className="w-full rounded-md" sizes="110px" />
                      <div className="mt-1 truncate text-[9.5px] font-medium leading-3 text-white/75">{card.card_name}</div>
                      <div className="truncate text-[8.5px] leading-3 text-white/35">{tierName(card.rarity_tier)}</div>
                      <div className="text-[9.5px] font-bold leading-3 tabular-nums text-gold">{fmt(price)}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <Layers className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs text-white/45">
                  {profile && !inventoryQuery && !inventoryTier && !inventorySet ? t("games.upgrade.noVault") : t("games.upgrade.noCards")}
                </p>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.07] px-3 py-2">
            <button
              type="button"
              disabled={inventoryPage === 0 || inventoryLoading}
              onClick={() => void loadInventory(inventoryPage - 1)}
              className="flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[10px] font-medium text-white/50 transition hover:border-white/25 hover:text-white disabled:opacity-25"
            >
              <ChevronLeft className="h-3 w-3" /> {t("games.upgrade.prevPage")}
            </button>
            <span className="flex-1 text-center text-[10px] font-semibold tabular-nums text-white/35">{inventoryPage + 1}</span>
            <button
              type="button"
              disabled={!inventoryHasMore || inventoryLoading}
              onClick={() => void loadInventory(inventoryPage + 1)}
              className="flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[10px] font-medium text-white/50 transition hover:border-white/25 hover:text-white disabled:opacity-25"
            >
              {t("games.upgrade.nextPage")} <ChevronRight className="h-3 w-3" />
            </button>
          </div>

          <div className="border-t border-white/[0.07] px-4 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-white/40">{t("games.upgrade.inputValue")}</span>
              <span className="font-display font-bold tabular-nums text-gold">
                {fmt(submittedValue)} <span className="text-[10px] font-medium text-white/35">{t("common.points")}</span>
              </span>
            </div>
            {selectedInputs.length > 0 && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center -space-x-1.5">
                  {selectedInputs.slice(0, 6).map((card) => (
                    <span key={card.id} className="h-7 w-6 overflow-hidden rounded border border-[#141722] bg-[#0d1118]" title={card.card_name}>
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.card_name} className="rounded-none" sizes="24px" />
                    </span>
                  ))}
                  {selectedInputs.length > 6 && <span className="ml-2 text-[10px] text-white/40">+{selectedInputs.length - 6}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (busy || pending) return;
                    operationKey.current = null;
                    setSelectedInputs([]);
                    setPending(null);
                  }}
                  className="shrink-0 text-[10px] text-white/40 underline decoration-white/20 underline-offset-2 transition hover:text-white/70"
                >
                  {t("games.upgrade.clear")}
                </button>
              </div>
            )}
          </div>
        </Card>
          </>
        )}

        {/* ---------- odds wheel + action ---------- */}
        <Card className="order-1 flex min-h-0 flex-col overflow-hidden p-0 lg:order-2">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-white/[0.07] px-3 py-2.5 text-center">
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wider text-white/35">{t("games.upgrade.inputValue")}</div>
              <div className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-violet-200">{fmt(submittedValue)}</div>
            </div>
            <div className="flex flex-col items-center">
              <ChevronRight className="h-4 w-4 text-white/25" />
              {odds.multiplier > 0 && (
                <span className="rounded-md border border-gold/25 bg-gold/10 px-1.5 py-px font-mono text-[9px] font-bold text-gold">
                  x{odds.multiplier.toFixed(2)}
                </span>
              )}
            </div>
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wider text-white/35">{t("games.upgrade.value")}</div>
              <div className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-cyan">{fmt(selectedTarget?.buyback_points ?? 0)}</div>
            </div>
          </div>

          {/* CHANGED: the middle content scrolls inside the column; the action lives in the
              board-wide sticky footer so it remains reachable while the other columns scroll. */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-5">
            <UpgradeDial
              chance={pending ? pending.attempt.chance : estimatedChance}
              spinning={Boolean(pending)}
              outcome={dialOutcome}
              value={t("games.upgrade.chance")}
              onSettled={settleAttempt}
              resetSignal={dialReset}
            />
            <div className={`mt-1 flex items-center justify-center gap-2 text-[11px] font-medium ${pending ? "text-gold/70" : "text-white/45"}`}>
              <span>{pending ? t("games.upgrade.spinning") : t("games.upgrade.landingZone")}</span>
              {(selectedInputs.length > 0 || selectedTarget) && !pending && (
                <button
                  type="button"
                  onClick={() => {
                    operationKey.current = null;
                    setSelectedInputs([]);
                    setSelectedTarget(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-white/45 transition hover:border-white/25 hover:text-white/80"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> {t("games.upgrade.clear")}
                </button>
              )}
            </div>

            {/* CHANGED: multiplier/stake ladder removed by owner request. The target is chosen
                from the grid on the right (or auto-picked); no extra betting step here. */}

            {selectedTarget ? (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-black/25 p-2">
                <div className="w-9 shrink-0">
                  <CardImage src={selectedTarget.image_small} fallbackSrc={selectedTarget.image_large} alt={selectedTarget.name} className="rounded" sizes="40px" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                      <span className="truncate text-[11px] font-semibold text-white/85">{selectedTarget.name}</span>
                      {autoTarget?.id === selectedTarget.id && (
                        <span className="shrink-0 rounded bg-cyan/15 px-1 text-[8px] font-bold leading-4 text-cyan">
                          {th ? "เลือกให้" : "AUTO"}
                        </span>
                      )}
                    </div>
                  <div className="truncate text-[10px] text-white/55">{setName(selectedTarget.set_id)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTarget(null)}
                  aria-label={t("games.upgrade.clear")}
                  className="shrink-0 rounded-md p-1 text-white/35 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-white/55">
                <Target className="h-3.5 w-3.5 shrink-0" />
                {autoMiss
                  ? th
                    ? "ไม่มีการ์ดที่ราคาสูงกว่าเดิมพันให้เลือก — เพิ่มการ์ดหรือลดเป้าหมาย"
                    : "No card is worth more than this stake — add cards or aim lower"
                  : t("games.upgrade.chooseTarget")}
              </div>
            )}

            {selectedTarget && !targetIsEligible && submittedValue > 0 && (
              <p className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-200/80">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {targetTooHigh ? t("games.upgrade.targetTooHigh") : t("games.upgrade.targetTooLow")}
              </p>
            )}

            {/* The board states the real money maths before the player commits: profit if it
                lands, EV of the round, and how often such a stake actually wins. */}
            {selectedTarget && targetIsEligible && (
              <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-2">
                <div className="text-center">
                  <div className="text-[9px] uppercase tracking-wider text-white/30">{t("games.upgrade.ifWin")}</div>
                  <div className="font-mono text-[11px] font-bold text-emerald-300">
                    +{fmt(Math.max(0, (selectedTarget.buyback_points ?? 0) - submittedValue))}
                  </div>
                </div>
                <div className="border-x border-white/[0.07] text-center">
                  <div className="text-[9px] uppercase tracking-wider text-white/30">{t("games.upgrade.ev")}</div>
                  <div className="font-mono text-[11px] font-bold text-white/70">
                    {fmt(Math.round(((selectedTarget.buyback_points ?? 0) * estimatedChance) / 100))}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-[9px] uppercase tracking-wider text-white/30">{t("games.upgrade.winIn")}</div>
                  <div className="font-mono text-[11px] font-bold text-cyan">
                    {estimatedChance > 0 ? `1/${Math.round(100 / Math.max(1, estimatedChance))}` : "—"}
                  </div>
                </div>
              </div>
            )}

            {profile && config.enabled && isAdult && (
              <p className="mt-3 flex items-center gap-1.5 text-[10px] leading-4 text-emerald-200/60">
                <ShieldCheck className="h-3 w-3 shrink-0" /> {t("games.upgrade.ageVerified")}
              </p>
            )}

            {profile && !isAdult && (
              <div className="mt-3 rounded-lg border border-amber-300/15 bg-amber-300/[0.05] p-2.5 text-[10px] leading-4 text-amber-100/70">
                <p>{t("games.upgrade.ageRequired")}</p>
                <Link href="/account/profile" className="mt-1 inline-block font-semibold underline underline-offset-2">{t("games.upgrade.updateAge")}</Link>
              </div>
            )}

            {!authLoading && !profile && (
              <Link href="/login" className="mt-3 flex h-11 items-center justify-center gap-2 rounded-[10px] bg-gradient-to-r from-violet to-[#9d7bff] text-sm font-semibold text-white transition hover:brightness-110">
                <LockKeyhole className="h-4 w-4" /> {t("games.upgrade.signin")}
              </Link>
            )}

          </div>

        </Card>

        {/* ---------- target cards ---------- */}
        <Card className="order-3 flex min-h-0 flex-col overflow-hidden p-0">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <Target className="h-4 w-4 text-cyan" />
              {t("games.upgrade.target")}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={submittedValue <= 0 || busy || Boolean(pending)}
                onClick={() => {
                  // CHANGED: no ladder tier to clear any more — just re-run the auto-pick
                  setAutoTarget(null);
                  void findTarget(null);
                }}
                title={
                  submittedValue > 0
                    ? `${th ? "เลือกการ์ดที่ถูกที่สุดที่ราคาสูงกว่าเดิมพัน ให้อัตโนมัติ" : "Auto-pick the cheapest card worth more than your stake"} · ${fmt(submittedValue)}`
                    : th
                      ? "เลือกการ์ดเดิมพันก่อน"
                      : "Pick your stake first"
                }
                className="inline-flex items-center gap-1 rounded-md border border-cyan/30 bg-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold text-cyan transition hover:border-cyan/60 hover:bg-cyan/15 disabled:opacity-30"
              >
                <Sparkles className="h-2.5 w-2.5" />
                {th ? "ใกล้สุด+1" : "Next up"}
              </button>
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white/55">{targets.length}</span>
            </div>
          </div>

          <FilterDrawer
            title={[th ? "ค้นหา / ตัวกรอง" : "Search / filters", "Search / filters"]}
            activeCount={[targetSearch.trim(), targetTier, targetSet, targetRange.min, targetRange.max].filter(Boolean).length}
            defaultOpen={false}
          >
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <Input className="h-9 pl-8 text-xs" value={targetSearch} onChange={(event) => setTargetSearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.target")} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {filterSelect(targetTier, setTargetTier, t("games.upgrade.category"), tierOptions, t("games.upgrade.allCategories"))}
              {filterSelect(targetSet, setTargetSet, t("games.upgrade.set"), setOptions, t("games.upgrade.allSets"))}
            </div>
            <PriceFilterBar
              range={targetRange}
              onRangeChange={setTargetRange}
              sort={targetSort}
              onSortChange={setTargetSort}
              sorts={TARGET_SORTS}
              unitLabel={th ? "พอยต์" : "pts"}
              onReset={() => {
                setTargetRange({ min: "", max: "" });
                setTargetSearch("");
                setTargetTier("");
                setTargetSet("");
              }}
            />
          </FilterDrawer>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
            {targetLoading && targets.length === 0 ? (
              <div className="grid grid-cols-4 gap-1.5">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
            ) : targets.length ? (
              <div className="grid grid-cols-4 content-start gap-1.5">
                {targets.map((card) => {
                  const active = selectedTarget?.id === card.id;
                  // A card that is not worth more than the stake can never be a target; everything
                  // else stays pickable and the reason it is risky is shown on the tile instead of
                  // silently greying the card out.
                  const notHigher = submittedValue > 0 && card.buyback_points <= submittedValue;
                  const overMax = submittedValue > 0 && card.buyback_points > submittedValue * maxWin;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      disabled={notHigher}
                      title={
                        notHigher
                          ? t("games.upgrade.targetTooLow")
                          : overMax
                            ? t("games.upgrade.targetTooHigh")
                            : `${card.name} · ${fmt(card.buyback_points)} ${t("common.points")}`
                      }
                      onClick={() => {
                        if (busy || pending) return;
                        operationKey.current = null;
                        autoChosen.current = false;
                        setSelectedTarget(card);
                        setPending(null);
                        setAutoTarget(null);
                        setAutoMiss(false);
                      }}
                      className={`group relative min-w-0 rounded-md border p-1 text-left transition ${
                        active
                          ? "border-cyan/70 bg-cyan/10 ring-1 ring-cyan/40"
                          : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]"
                      } ${notHigher ? "cursor-not-allowed opacity-40" : ""}`}
                    >
                      {active && (
                        <span className="absolute right-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-cyan text-black">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                      {!active && overMax && (
                        <span className="absolute right-1 top-1 z-10 rounded bg-amber-400/20 px-1 text-[8px] font-bold leading-4 text-amber-200">
                          {th ? "เกิน x" : ">x"}
                          {maxWin.toFixed(0)}
                        </span>
                      )}
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.name} className="w-full rounded-md" sizes="110px" />
                      <div className="mt-1 truncate text-[9.5px] font-medium leading-3 text-white/75">{card.name}</div>
                      <div className="truncate text-[8.5px] leading-3 text-white/35">{tierName(card.rarity_tier)}</div>
                      <div className="text-[9.5px] font-bold leading-3 tabular-nums text-cyan">{fmt(card.buyback_points)}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <Target className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs leading-5 text-white/45">{t("games.upgrade.noTargets")}</p>
              </div>
            )}
          </div>


          {/* compact history strip: totals + last three rolls, inside the third column so the
              whole board fits one screen without scrolling the page */}
          {((profile && history && history.me && history.me.attempts > 0) || (demo && demoItems.length > 0)) && (
            <div className="shrink-0 border-t border-white/[0.07] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">
                  <History className="h-3 w-3 text-gold/70" /> {t("games.upgrade.historyTitle")}
                </span>
                <span className="text-[10px] tabular-nums text-white/30">
                  {history?.me
                    ? `${fmt(history.me.attempts)} · ${Math.round((history.me.wins / Math.max(1, history.me.attempts)) * 100)}% · x${Number(history.me.best_multiplier || 0).toFixed(1)}`
                    : `${demoItems.length} ${th ? "รอบเดโม่" : "demo rounds"}`}
                </span>
              </div>
              {shownHistory && shownHistory.items.length > 0 && (
                <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                  {shownHistory.items.slice(0, 3).map((item) => {
                    const mult = item.submitted_value > 0 ? item.target_value / item.submitted_value : 0;
                    return (
                      <div
                        key={`${item.created_at}-${item.roll}`}
                        className={`min-w-0 rounded-md border px-1.5 py-1 ${
                          item.success ? "border-emerald-400/20 bg-emerald-500/[0.06]" : "border-white/[0.05] bg-white/[0.02]"
                        }`}
                      >
                        <div className={`flex items-center gap-1 text-[9px] font-semibold ${item.success ? "text-emerald-300" : "text-red-300"}`}>
                          {item.success ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                          {item.roll}/{item.chance}
                          <span className="ml-auto font-mono text-white/30">x{mult.toFixed(1)}</span>
                        </div>
                        <div className="truncate text-[9px] text-white/35">{item.reward_name ?? t("games.upgrade.hUnknown")}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.07] px-3 py-2">
            <button
              type="button"
              disabled={targetPage === 0 || targetLoading}
              onClick={() => void loadTargets(targetPage - 1)}
              className="flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[10px] font-medium text-white/50 transition hover:border-white/25 hover:text-white disabled:opacity-25"
            >
              <ChevronLeft className="h-3 w-3" /> {t("games.upgrade.prevPage")}
            </button>
            <span className="flex-1 text-center text-[10px] font-semibold tabular-nums text-white/55">
              {targetRange.min || targetRange.max
                ? `${targetRange.min ? fmt(Number(targetRange.min)) : "0"}–${targetRange.max ? fmt(Number(targetRange.max)) : "∞"}`
                : `${fmt(selectedTarget?.buyback_points ?? targets[0]?.buyback_points ?? 0)}+`}
              <span className="ml-1 text-white/30">· {targetPage + 1}</span>
            </span>
            <button
              type="button"
              disabled={!targetHasMore || targetLoading}
              onClick={() => void loadTargets(targetPage + 1)}
              className="flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-[10px] font-medium text-white/50 transition hover:border-white/25 hover:text-white disabled:opacity-25"
            >
              {t("games.upgrade.nextPage")} <ChevronRight className="h-3 w-3" />
            </button>
          </div>

          <div className="border-t border-white/[0.07] px-4 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-white/40">{t("games.upgrade.value")}</span>
              <span className="font-display font-bold tabular-nums text-cyan">
                {fmt(selectedTarget?.buyback_points ?? 0)} <span className="text-[10px] font-medium text-white/35">{t("common.points")}</span>
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* CHANGED: one board-wide action stays in view on mobile and desktop, including safe areas. */}
      <div className="sticky bottom-0 z-40 -mx-3 mt-3 shrink-0 border-t border-white/[0.07] bg-[#0c0e14]/95 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:-mx-4 sm:px-4 lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:pb-0">
        <div className="mx-auto w-full lg:max-w-[340px]">
          <ResultSummary
            result={roundSettled && dialOutcome ? upgradeResultMessage(dialOutcome.success, dialOutcome.multiplier, th) : null}
            className="mb-2 lg:hidden"
          />
          <Button
            className="w-full"
            variant="gold"
            size="lg"
            loading={busy}
            disabled={!canPlay}
            onClick={() => {
              if (!demo && profile && config.enabled && ageGate.ready && !ageGate.confirmed) {
                setAgeGate({ ready: true, confirmed: false });
                return;
              }
              void attemptUpgrade();
            }}
          >
            <Zap className="h-4 w-4" /> {t("games.upgrade.submit")}
          </Button>
        </div>
      </div>
    </div>
  );
}
