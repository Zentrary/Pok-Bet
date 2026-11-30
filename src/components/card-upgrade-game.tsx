"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Coins,
  ShieldQuestion,
  Scale,
  Layers,
  LockKeyhole,
  RotateCcw,
  Search,
  History,
  ShieldCheck,
  Target,
  X,
  Zap,
} from "lucide-react";
import { CardImage } from "@/components/card-image";
import { UpgradeDial, type DialOutcome } from "@/components/upgrade-dial";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Input, Select, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";

const PAGE_SIZE = 36;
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
type UpgradeConfig = { enabled: boolean; maxChance: number; difficultyPercent: number; adultConfirmed: boolean };
type UpgradeResponse = {
  ok: boolean;
  success: boolean;
  chance: number;
  submitted_value: number;
  target_value: number;
  consumed_count: number;
  reward_vault_id: string | null;
};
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

const DEFAULT_CONFIG: UpgradeConfig = { enabled: false, maxChance: 70, difficultyPercent: 100, adultConfirmed: false };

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
  const AGE_GATE_KEY = useMemo(() => (profile ? `tcg_age_gate_v1_${profile.id}` : null), [profile]);

  const [config, setConfig] = useState<UpgradeConfig>(DEFAULT_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [tiers, setTiers] = useState<TierOption[]>([]);
  const [sets, setSets] = useState<SetOption[]>([]);
  const [selectedInputs, setSelectedInputs] = useState<VaultCard[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<TargetCard | null>(null);
  const [result, setResult] = useState<UpgradeResult | null>(null);
  // The attempt is only announced once the needle has come to rest.
  const [pending, setPending] = useState<UpgradeResult | null>(null);
  const [dialOutcome, setDialOutcome] = useState<DialOutcome>(null);
  // Reset nonce: bumping it parks the needle without clearing the result panel.
  const [dialReset, setDialReset] = useState(0);
  const [history, setHistory] = useState<History | null>(null);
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
  const [inventoryPage, setInventoryPage] = useState(0);
  const [inventoryHasMore, setInventoryHasMore] = useState(false);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const inventoryRequest = useRef(0);

  const [targets, setTargets] = useState<TargetCard[]>([]);
  const [targetQuery, setTargetQuery] = useState("");
  const [targetSearch, setTargetSearch] = useState("");
  const [targetTier, setTargetTier] = useState("");
  const [targetSet, setTargetSet] = useState("");
  const [targetPage, setTargetPage] = useState(0);
  const [targetHasMore, setTargetHasMore] = useState(false);
  const [targetLoading, setTargetLoading] = useState(false);
  const targetRequest = useRef(0);

  const submittedValue = useMemo(
    () => selectedInputs.reduce((sum, card) => sum + Number(card.buyback_points_snapshot || 0), 0),
    [selectedInputs],
  );
  const safeMaxChance = Math.max(1, Math.min(70, Math.floor(config.maxChance || 70)));
  const safeDifficulty = Math.max(25, Math.min(200, Math.floor(config.difficultyPercent || 100)));
  const estimatedChance = useMemo(() => {
    if (!selectedTarget || submittedValue <= 0 || selectedTarget.buyback_points <= submittedValue) return 0;
    const valueRatio = submittedValue / selectedTarget.buyback_points;
    return Math.max(1, Math.min(safeMaxChance, Math.floor(valueRatio * safeDifficulty)));
  }, [safeDifficulty, safeMaxChance, selectedTarget, submittedValue]);
  const targetIsEligible = Boolean(selectedTarget && selectedTarget.buyback_points > submittedValue && submittedValue > 0);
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
  const showAgeGate = Boolean(profile && config.enabled && !setupMissing && ageGate.ready && !ageGate.confirmed);

  const canPlay = Boolean(
    profile &&
      isAdult &&
      ageGate.confirmed &&
      config.enabled &&
      !setupMissing &&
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
        setSetupMissing(true);
        setConfig(DEFAULT_CONFIG);
      } else {
        const row = configResult.data as { enabled?: boolean; max_chance?: number; difficulty_percent?: number; adult_confirmed?: boolean };
        const cap = Number(row.max_chance);
        const difficulty = Number(row.difficulty_percent);
        setConfig({
          enabled: row.enabled === true,
          maxChance: Number.isFinite(cap) ? Math.max(1, Math.min(70, Math.floor(cap))) : 70,
          difficultyPercent: Number.isFinite(difficulty) ? Math.max(25, Math.min(200, Math.floor(difficulty))) : 100,
          adultConfirmed: row.adult_confirmed === true,
        });
      }
      setTiers((tierResult.data as TierOption[] | null) ?? []);
      setSets((setResult.data as SetOption[] | null) ?? []);
      setConfigLoading(false);
    };
    void load();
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
      const { data, error } = await query
        .order("acquired_at", { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (requestId !== inventoryRequest.current) return;
      setInventoryLoading(false);
      if (error) {
        if (page === 0) setInventory([]);
        push(th ? "โหลดคลังการ์ดไม่สำเร็จ" : "Could not load your vault cards", "error");
        return;
      }
      const rows = (data as VaultCard[] | null) ?? [];
      setInventory((previous) => (page === 0 ? rows : [...previous, ...rows]));
      setInventoryPage(page);
      setInventoryHasMore(rows.length === PAGE_SIZE);
    },
    [inventoryQuery, inventorySet, inventoryTier, profile, push, th],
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
      const { data, error } = await query
        .order("buyback_points", { ascending: true })
        .order("name", { ascending: true })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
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
      setTargets((previous) => (page === 0 ? rows : [...previous, ...rows]));
      setTargetPage(page);
      setTargetHasMore(rows.length === PAGE_SIZE);
    },
    [push, submittedValue, targetQuery, targetSet, targetTier, th],
  );

  useEffect(() => {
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
    operationKey.current = null;
    setResult(null);
    setPending(null);
    setSelectedInputs((previous) => {
      if (previous.some((item) => item.id === card.id)) return previous.filter((item) => item.id !== card.id);
      if (previous.length >= MAX_INPUT_CARDS) {
        push(t("games.upgrade.limit"), "info");
        return previous;
      }
      return [...previous, card];
    });
  };

  /** Clear the result panel and park the needle back to the live odds preview. */
  const dismissResult = useCallback(() => {
    setResult(null);
    setPending(null);
    setDialOutcome(null);
    setDialReset((n) => n + 1);
  }, []);

  const loadHistory = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase.rpc("tcg_upgrade_history", { p_limit: 8 });
    setHistory((data as History | null) ?? null);
  }, [profile]);

  useEffect(() => {
    void Promise.resolve().then(loadHistory);
  }, [loadHistory]);

  const attemptUpgrade = async () => {
    if (!profile || !selectedTarget || !targetIsEligible || selectedInputs.length === 0) return;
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
    const confirmed = await confirm({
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
      } else if (message.includes("TARGET_NOT_HIGHER")) {
        operationKey.current = null;
        setSelectedTarget(null);
        push(t("games.upgrade.targetTooLow"), "error");
      }
      else if (message.includes("AUTH_REQUIRED")) push(t("games.upgrade.signin"), "error");
      else push(th ? "อัปเกรดไม่สำเร็จ กรุณาลองใหม่" : "Upgrade could not be completed. Please try again.", "error");
      await loadInventory(0);
      return;
    }

    operationKey.current = null;
    const attempt = data as UpgradeResponse;
    // Hold the outcome back until the needle lands so the dial, not a toast, tells the story.
    setPending({ attempt, target });
    setDialOutcome({ success: attempt.success, chance: attempt.chance, id: Date.now() });
    setSelectedInputs([]);
    setSelectedTarget(null);
    void loadInventory(0);
    void refresh();
  };

  const settleAttempt = useCallback((success: boolean) => {
    setPending((held) => {
      if (!held) return null;
      setResult(held);
      push(success ? t("games.upgrade.success") : t("games.upgrade.failure"), success ? "success" : "info");
      void loadHistory();
      return null;
    });
  }, [loadHistory, push, t]);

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
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Skeleton className="h-10 w-56" />
        <div className="mt-5 grid gap-4 lg:grid-cols-3"><Skeleton className="h-[30rem]" /><Skeleton className="h-[30rem]" /><Skeleton className="h-[30rem]" /></div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9">
      {/* One-time age gate: asked when entering the game, then remembered per account. */}
      {showAgeGate && (
        <div className="fixed inset-0 z-[93] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
          <div className="animate-up w-full max-w-sm rounded-2xl border border-white/12 bg-[#13161f] p-5 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)]">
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
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">{t("games.upgrade.title")}</h1>
            <p className="line-clamp-1 text-xs text-white/40">{t("games.upgrade.sub")}</p>
          </div>
        </div>
        <Badge className={config.enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
          <span className={`h-1.5 w-1.5 rounded-full ${config.enabled ? "bg-emerald-400" : "bg-white/35"}`} />
          {config.enabled ? t("games.upgrade.active") : t("games.upgrade.notActive")}
        </Badge>
      </div>

      {setupMissing && (
        <div role="status" className="mt-4 flex items-center gap-2.5 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] px-4 py-3 text-xs text-amber-100/80">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{t("games.upgrade.setupRequired")}</span>
        </div>
      )}
      {!setupMissing && !config.enabled && (
        <div role="status" className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-white/55">
          <LockKeyhole className="h-4 w-4 shrink-0" />
          <span>{t("games.upgrade.disabled")}</span>
        </div>
      )}

      <div className="mt-4 grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)_minmax(0,1fr)] lg:gap-4">
        {/* ---------- vault / submitted cards ---------- */}
        <Card className="order-2 overflow-hidden p-0 lg:order-1">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <Layers className="h-4 w-4 text-violet-200" />
              {t("games.upgrade.inventory")}
            </div>
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white/55">
              {selectedInputs.length}/{MAX_INPUT_CARDS}
            </span>
          </div>

          <div className="space-y-2 border-b border-white/[0.07] px-3 py-3">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <Input className="h-9 pl-8 text-xs" value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.search")} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {filterSelect(inventoryTier, setInventoryTier, t("games.upgrade.category"), tierOptions, t("games.upgrade.allCategories"))}
              {filterSelect(inventorySet, setInventorySet, t("games.upgrade.set"), setOptions, t("games.upgrade.allSets"))}
            </div>
          </div>

          <div className="max-h-[430px] min-h-[240px] overflow-y-auto overscroll-contain p-3">
            {!profile && !authLoading ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-4 text-center">
                <Layers className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs leading-5 text-white/45">{t("games.upgrade.signinHint")}</p>
                <Link href="/login" className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-violet px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110">
                  <LockKeyhole className="h-3.5 w-3.5" /> {t("games.upgrade.signin")}
                </Link>
              </div>
            ) : inventoryLoading && inventory.length === 0 ? (
              <div className="grid grid-cols-3 gap-2">{Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
            ) : inventory.length ? (
              <div className="grid grid-cols-3 gap-2">
                {inventory.map((card) => {
                  const active = selectedInputs.some((item) => item.id === card.id);
                  const price = Number(card.buyback_points_snapshot || 0);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleInput(card)}
                      className={`group relative min-w-0 rounded-lg border p-1.5 text-left transition ${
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
                      <div className="mt-1.5 truncate text-[10px] font-medium text-white/75">{card.card_name}</div>
                      <div className="mt-0.5 truncate text-[9px] text-white/35">{tierName(card.rarity_tier)}</div>
                      <div className="text-[10px] font-bold tabular-nums text-gold">{fmt(price)}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-4 text-center">
                <Layers className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs text-white/45">
                  {profile && !inventoryQuery && !inventoryTier && !inventorySet ? t("games.upgrade.noVault") : t("games.upgrade.noCards")}
                </p>
              </div>
            )}
            {inventoryHasMore && (
              <Button className="mt-2 w-full" variant="ghost" size="sm" loading={inventoryLoading} onClick={() => void loadInventory(inventoryPage + 1)}>
                {t("games.upgrade.loadMore")}
              </Button>
            )}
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
                    operationKey.current = null;
                    setSelectedInputs([]);
                    setResult(null);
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

        {/* ---------- odds wheel + action ---------- */}
        <Card className="order-1 overflow-hidden p-0 lg:order-2 lg:sticky lg:top-24">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-white/[0.07] px-3 py-3 text-center">
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wider text-white/35">{t("games.upgrade.inputValue")}</div>
              <div className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-violet-200">{fmt(submittedValue)}</div>
            </div>
            <ChevronRight className="h-4 w-4 text-white/25" />
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wider text-white/35">{t("games.upgrade.value")}</div>
              <div className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-cyan">{fmt(selectedTarget?.buyback_points ?? 0)}</div>
            </div>
          </div>

          <div className="px-4 pb-4 pt-5">
            <UpgradeDial
              chance={pending ? pending.attempt.chance : estimatedChance}
              spinning={Boolean(pending)}
              outcome={dialOutcome}
              value={t("games.upgrade.chance")}
              onSettled={settleAttempt}
              resetSignal={dialReset}
            />
            <div className={`mt-1 text-center text-[11px] font-medium ${pending ? "text-gold/70" : "text-white/45"}`}>
              {pending ? t("games.upgrade.spinning") : t("games.upgrade.landingZone")}
            </div>

            {selectedTarget ? (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-black/25 p-2">
                <div className="w-9 shrink-0">
                  <CardImage src={selectedTarget.image_small} fallbackSrc={selectedTarget.image_large} alt={selectedTarget.name} className="rounded" sizes="40px" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold text-white/85">{selectedTarget.name}</div>
                  <div className="truncate text-[10px] text-white/35">{setName(selectedTarget.set_id)}</div>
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
              <div className="mt-4 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/10 px-3 py-3 text-[11px] text-white/35">
                <Target className="h-3.5 w-3.5" /> {t("games.upgrade.chooseTarget")}
              </div>
            )}

            {selectedTarget && !targetIsEligible && submittedValue > 0 && (
              <p className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-200/80">
                <AlertTriangle className="h-3 w-3 shrink-0" /> {t("games.upgrade.targetTooLow")}
              </p>
            )}

            {result && (
              <div aria-live="polite" className={`mt-4 rounded-xl border p-3 ${result.attempt.success ? "border-emerald-400/25 bg-emerald-500/[0.07]" : "border-red-400/20 bg-red-500/[0.06]"}`}>
                <div className={`flex items-center gap-1.5 text-[11px] font-bold ${result.attempt.success ? "text-emerald-300" : "text-red-300"}`}>
                  {result.attempt.success ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                  {result.attempt.success ? t("games.upgrade.success") : t("games.upgrade.failure")}
                </div>
                <p className="mt-1 text-[10px] leading-4 text-white/45">
                  {result.attempt.success ? t("games.upgrade.successBody") : t("games.upgrade.failureBody")}
                </p>
                <button
                  type="button"
                  onClick={dismissResult}
                  className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-white/60 underline decoration-white/20 underline-offset-2 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" /> {t("games.upgrade.playAgain")}
                </button>
              </div>
            )}

            {profile && config.enabled && !setupMissing && isAdult && (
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

            <Button
              className="mt-3 w-full"
              variant="gold"
              size="lg"
              loading={busy}
              disabled={!canPlay}
              onClick={() => {
                if (profile && config.enabled && !setupMissing && ageGate.ready && !ageGate.confirmed) {
                  setAgeGate({ ready: true, confirmed: false });
                  return;
                }
                void attemptUpgrade();
              }}
            >
              <Zap className="h-4 w-4" /> {t("games.upgrade.submit")}
            </Button>
            <p className="mt-2 text-center text-[9px] leading-4 text-white/30">{t("games.upgrade.legalNotice")}</p>
          </div>
        </Card>

        {/* ---------- target cards ---------- */}
        <Card className="order-3 overflow-hidden p-0">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <Target className="h-4 w-4 text-cyan" />
              {t("games.upgrade.target")}
            </div>
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white/55">{targets.length}</span>
          </div>

          <div className="space-y-2 border-b border-white/[0.07] px-3 py-3">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <Input className="h-9 pl-8 text-xs" value={targetSearch} onChange={(event) => setTargetSearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.target")} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {filterSelect(targetTier, setTargetTier, t("games.upgrade.category"), tierOptions, t("games.upgrade.allCategories"))}
              {filterSelect(targetSet, setTargetSet, t("games.upgrade.set"), setOptions, t("games.upgrade.allSets"))}
            </div>
          </div>

          <div className="max-h-[430px] min-h-[240px] overflow-y-auto overscroll-contain p-3">
            {targetLoading && targets.length === 0 ? (
              <div className="grid grid-cols-3 gap-2">{Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
            ) : targets.length ? (
              <div className="grid grid-cols-3 gap-2">
                {targets.map((card) => {
                  const active = selectedTarget?.id === card.id;
                  const stale = submittedValue > 0 && card.buyback_points <= submittedValue;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      disabled={stale}
                      onClick={() => {
                        operationKey.current = null;
                        setSelectedTarget(card);
                        setResult(null);
                        setPending(null);
                      }}
                      className={`group relative min-w-0 rounded-lg border p-1.5 text-left transition ${
                        active
                          ? "border-cyan/70 bg-cyan/10 ring-1 ring-cyan/40"
                          : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]"
                      } ${stale ? "cursor-not-allowed opacity-30" : ""}`}
                    >
                      {active && (
                        <span className="absolute right-1 top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-cyan text-black">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.name} className="w-full rounded-md" sizes="110px" />
                      <div className="mt-1.5 truncate text-[10px] font-medium text-white/75">{card.name}</div>
                      <div className="mt-0.5 truncate text-[9px] text-white/35">{tierName(card.rarity_tier)}</div>
                      <div className="text-[10px] font-bold tabular-nums text-cyan">{fmt(card.buyback_points)}</div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-4 text-center">
                <Target className="h-7 w-7 text-white/15" />
                <p className="mt-3 text-xs leading-5 text-white/45">{t("games.upgrade.noTargets")}</p>
              </div>
            )}
            {targetHasMore && (
              <Button className="mt-2 w-full" variant="ghost" size="sm" loading={targetLoading} onClick={() => void loadTargets(targetPage + 1)}>
                {t("games.upgrade.loadMore")}
              </Button>
            )}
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

      {profile && history && history.me && history.me.attempts > 0 && (
        <Card className="mt-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <History className="h-4 w-4 text-gold" />
              {t("games.upgrade.historyTitle")}
            </div>
            <Link
              href="/games/upgrade/fairness"
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-white/40 underline decoration-white/15 underline-offset-2 transition hover:text-white/80"
            >
              <Scale className="h-3 w-3" /> {t("games.upgrade.fairness")}
            </Link>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: t("games.upgrade.hAttempts"), value: fmt(history.me.attempts) },
              { label: t("games.upgrade.hWins"), value: `${fmt(history.me.wins)} (${Math.round((history.me.wins / Math.max(1, history.me.attempts)) * 100)}%)` },
              { label: t("games.upgrade.hAvgChance"), value: `${Math.round(history.me.chance_sum / Math.max(1, history.me.attempts))}%` },
              { label: t("games.upgrade.hBest"), value: `x${Number(history.me.best_multiplier || 0).toFixed(2)}` },
            ].map((stat) => (
              <div key={stat.label} className="rounded-lg border border-white/[0.07] bg-black/25 px-2.5 py-2">
                <div className="text-[9px] uppercase leading-3 tracking-wider text-white/35">{stat.label}</div>
                <div className="mt-0.5 font-display text-sm font-bold tabular-nums text-white/85">{stat.value}</div>
              </div>
            ))}
          </div>

          {history.items.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {history.items.slice(0, 5).map((item) => {
                const when = new Date(item.created_at);
                return (
                  <div
                    key={`${item.created_at}-${item.roll}`}
                    className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-white/[0.02] px-2 py-1.5"
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${item.success ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>
                      {item.success ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium text-white/75">{item.reward_name ?? t("games.upgrade.hUnknown")}</div>
                      <div className="text-[9px] text-white/30">
                        {t("games.upgrade.hRoll")} {item.roll}/{item.chance} · {fmt(item.submitted_value)} → {fmt(item.target_value)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[9px] leading-3 text-white/25">
                      <div>{when.toLocaleDateString(th ? "th-TH" : "en-GB", { day: "2-digit", month: "short" })}</div>
                      <div>{when.toLocaleTimeString(th ? "th-TH" : "en-GB", { hour: "2-digit", minute: "2-digit" })}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold/70" />
          <p className="text-[10px] leading-5 text-white/40">
            <strong className="font-semibold text-white/60">{t("games.upgrade.riskTitle")}:</strong> {t("games.upgrade.riskBody")}
          </p>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/35">{t("games.upgrade.how")}</div>
          <ol className="mt-1.5 space-y-1">
            {[t("games.upgrade.how1"), t("games.upgrade.how2"), t("games.upgrade.how3")].map((rule, index) => (
              <li key={rule} className="flex gap-2 text-[10px] leading-4 text-white/40">
                <span className="font-display font-bold text-white/25">{index + 1}.</span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-white/25">
        <Coins className="h-3 w-3" />
        {th ? "ทุกธุรกรรมบันทึกไว้ในประวัติคลังการ์ด" : "Every attempt is recorded in your vault history"}
      </div>
    </div>
  );
}
