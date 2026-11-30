"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  CircleHelp,
  Coins,
  Flame,
  Layers,
  LockKeyhole,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  X,
  Zap,
} from "lucide-react";
import { CardImage } from "@/components/card-image";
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
type UpgradeConfig = { enabled: boolean; maxChance: number; difficultyPercent: number };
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

const DEFAULT_CONFIG: UpgradeConfig = { enabled: false, maxChance: 70, difficultyPercent: 100 };

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function CardUpgradeGame() {
  const { t, lang } = useI18n();
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const th = lang === "th";

  const [config, setConfig] = useState<UpgradeConfig>(DEFAULT_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [setupMissing, setSetupMissing] = useState(false);
  const [tiers, setTiers] = useState<TierOption[]>([]);
  const [sets, setSets] = useState<SetOption[]>([]);
  const [selectedInputs, setSelectedInputs] = useState<VaultCard[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<TargetCard | null>(null);
  const [result, setResult] = useState<UpgradeResult | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const isAdult = Boolean(profile && Number(profile.age) >= 18);
  const canPlay = Boolean(
    profile &&
      isAdult &&
      acceptedTerms &&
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
        const row = configResult.data as { enabled?: boolean; max_chance?: number; difficulty_percent?: number };
        const cap = Number(row.max_chance);
        const difficulty = Number(row.difficulty_percent);
        setConfig({
          enabled: row.enabled === true,
          maxChance: Number.isFinite(cap) ? Math.max(1, Math.min(70, Math.floor(cap))) : 70,
          difficultyPercent: Number.isFinite(difficulty) ? Math.max(25, Math.min(200, Math.floor(difficulty))) : 100,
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
    setSelectedInputs((previous) => {
      if (previous.some((item) => item.id === card.id)) return previous.filter((item) => item.id !== card.id);
      if (previous.length >= MAX_INPUT_CARDS) {
        push(t("games.upgrade.limit"), "info");
        return previous;
      }
      return [...previous, card];
    });
  };

  const attemptUpgrade = async () => {
    if (!profile || !selectedTarget || !targetIsEligible || selectedInputs.length === 0) return;
    if (!isAdult) {
      push(t("games.upgrade.ageRequired"), "error");
      return;
    }
    if (!acceptedTerms) {
      push(t("games.upgrade.legalCheck"), "error");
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
          to: `${t("games.upgrade.maxChance")} ${safeMaxChance}%`,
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
      else if (message.includes("LEGAL_CONFIRMATION_REQUIRED")) push(t("games.upgrade.legalCheck"), "error");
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
    setResult({ attempt, target });
    setSelectedInputs([]);
    setSelectedTarget(null);
    setAcceptedTerms(false);
    await Promise.all([loadInventory(0), refresh()]);
    push(attempt.success ? t("games.upgrade.success") : t("games.upgrade.failure"), attempt.success ? "success" : "info");
  };

  const selectStyles = "mt-1";
  const renderTierSelect = (value: string, onChange: (value: string) => void, label: string) => (
    <label className="min-w-0 text-[10px] font-medium text-white/40">
      <span>{label}</span>
      <Select className={selectStyles} value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
        <option value="">{t("games.upgrade.allCategories")}</option>
        {tiers.map((tier) => (
          <option key={tier.code} value={tier.code}>{th ? tier.name_th : tier.name_en}</option>
        ))}
      </Select>
    </label>
  );
  const renderSetSelect = (value: string, onChange: (value: string) => void, label: string) => (
    <label className="min-w-0 text-[10px] font-medium text-white/40">
      <span>{label}</span>
      <Select className={selectStyles} value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
        <option value="">{t("games.upgrade.allSets")}</option>
        {sets.map((set) => (
          <option key={set.id} value={set.id}>{set.name}</option>
        ))}
      </Select>
    </label>
  );

  if (authLoading || configLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Skeleton className="h-48 w-full rounded-3xl" />
        <div className="mt-5 grid gap-4 lg:grid-cols-3"><Skeleton className="h-[34rem]" /><Skeleton className="h-[34rem]" /><Skeleton className="h-[34rem]" /></div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-10">
      <Link href="/games" className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-white/45 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("games.upgrade.back")}
      </Link>

      <section className="relative isolate overflow-hidden rounded-[28px] border border-violet-300/15 bg-[#0b0e15] p-5 shadow-[0_24px_70px_-50px_rgba(124,92,255,0.7)] sm:p-7 lg:p-8">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(70%_120%_at_0%_0%,rgba(124,92,255,0.22),transparent_64%),radial-gradient(50%_100%_at_100%_0%,rgba(34,211,238,0.11),transparent_65%)]" />
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-200/15 bg-violet/10 px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-violet-100/85">
              <Sparkles className="h-3.5 w-3.5 text-gold" /> {t("games.upgrade.tag")}
            </div>
            <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{t("games.upgrade.title")}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/50">{t("games.upgrade.sub")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge className="border-gold/20 bg-gold/5 px-3 py-2 text-[10px] text-gold">
              <ShieldCheck className="h-3.5 w-3.5" /> {t("games.upgrade.maxChance")}: <strong>{safeMaxChance}%</strong>
            </Badge>
            <Badge className={`px-3 py-2 text-[10px] ${config.enabled ? "border-emerald-400/20 bg-emerald-400/5 text-emerald-200" : "border-white/10 bg-white/5 text-white/45"}`}>
              {config.enabled ? <Flame className="h-3.5 w-3.5" /> : <LockKeyhole className="h-3.5 w-3.5" />}
              {config.enabled ? t("games.upgrade.active") : t("games.upgrade.notActive")}
            </Badge>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/8 pt-4 text-[11px] text-white/40">
          <span className="inline-flex items-center gap-1.5"><Zap className="h-3.5 w-3.5 text-cyan/80" /> {t("games.upgrade.difficulty")}: {safeDifficulty}%</span>
          <span className="hidden h-3 w-px bg-white/12 sm:block" />
          <span>{t("games.upgrade.difficultyHint")}</span>
        </div>
      </section>

      {setupMissing && (
        <div role="status" className="mt-4 flex gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm text-amber-100/80">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
          <span>{t("games.upgrade.setupRequired")}</span>
        </div>
      )}
      {!setupMissing && !config.enabled && (
        <div role="status" className="mt-4 flex gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm text-white/55">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-white/50" />
          <span>{t("games.upgrade.disabled")}</span>
        </div>
      )}

      {result && (
        <section aria-live="polite" className={`mt-4 overflow-hidden rounded-[26px] border p-4 sm:p-6 ${result.attempt.success ? "border-emerald-300/25 bg-emerald-300/[0.04]" : "border-red-300/20 bg-red-300/[0.035]"}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className={`inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] ${result.attempt.success ? "text-emerald-200" : "text-red-200/90"}`}>
                {result.attempt.success ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                {result.attempt.success ? t("games.upgrade.success") : t("games.upgrade.failure")}
              </div>
              <h2 className="mt-2 font-display text-xl font-bold text-white">{result.attempt.success ? t("games.upgrade.successBody") : t("games.upgrade.failureBody")}</h2>
              <p className="mt-2 text-xs text-white/45">{t("games.upgrade.resultChance")}: {Math.max(0, Math.min(70, result.attempt.chance))}% · {t("games.upgrade.consumed")}: {result.attempt.consumed_count}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setResult(null)}><RotateCcw className="h-3.5 w-3.5" /> {t("games.upgrade.playAgain")}</Button>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/8 bg-black/20 p-3">
            <div className="w-16 shrink-0"><CardImage src={result.target.image_small} fallbackSrc={result.target.image_large} alt={result.target.name} sizes="64px" /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white/85">{result.target.name}</div>
              <div className="mt-1 text-[10px] text-white/40">{result.attempt.success ? t("games.upgrade.reward") : t("games.upgrade.target")}</div>
            </div>
            <div className="shrink-0 text-right text-xs font-bold text-gold">{fmt(result.attempt.target_value)} <span className="text-[9px] font-medium text-white/35">{t("common.points")}</span></div>
          </div>
        </section>
      )}

      <div className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_320px]">
        <Card className="min-w-0 overflow-hidden p-0">
          <div className="border-b border-white/7 px-4 py-4 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-display text-base font-bold text-white"><Layers className="h-4 w-4 text-violet-200" /> {t("games.upgrade.inventory")}</div>
                <p className="mt-1 text-[11px] text-white/35">{t("games.upgrade.inventoryHint")}</p>
              </div>
              <Badge className="shrink-0 border-violet-300/15 bg-violet/10 text-violet-100">{selectedInputs.length}/{MAX_INPUT_CARDS}</Badge>
            </div>
            <label className="relative mt-4 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
              <Input className="pl-9" value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.search")} />
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {renderTierSelect(inventoryTier, setInventoryTier, t("games.upgrade.category"))}
              {renderSetSelect(inventorySet, setInventorySet, t("games.upgrade.set"))}
            </div>
          </div>

          <div className="max-h-[530px] min-h-[250px] overflow-y-auto overscroll-contain p-3 sm:p-4">
            {inventoryLoading && inventory.length === 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
            ) : inventory.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {inventory.map((card) => {
                  const active = selectedInputs.some((item) => item.id === card.id);
                  const price = Number(card.buyback_points_snapshot || 0);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleInput(card)}
                      className={`group relative min-w-0 rounded-xl border p-2 text-left transition ${active ? "border-violet-300/55 bg-violet/10 shadow-[0_0_24px_-13px_rgba(124,92,255,0.8)]" : "border-white/8 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]"}`}
                    >
                      <span className="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white/65">
                        {active ? <Check className="h-3 w-3 text-violet-100" /> : <span className="h-1.5 w-1.5 rounded-full bg-white/30" />}
                      </span>
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.card_name} className="mx-auto w-[76%] rounded-lg" sizes="120px" />
                      <div className="mt-2 min-h-9 text-[10px] font-semibold leading-4 text-white/80 line-clamp-2">{card.card_name}</div>
                      <div className="mt-1 flex min-w-0 items-center justify-between gap-1">
                        <span className="truncate text-[9px] text-white/35">{tierName(card.rarity_tier)}</span>
                        <span className="shrink-0 text-[10px] font-bold text-gold">{fmt(price)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-52 flex-col items-center justify-center px-4 text-center">
                <Layers className="h-8 w-8 text-white/15" />
                <p className="mt-3 text-sm text-white/45">
                  {profile && !inventoryQuery && !inventoryTier && !inventorySet ? t("games.upgrade.noVault") : t("games.upgrade.noCards")}
                </p>
                {!profile && !authLoading && <Link href="/login" className="mt-2 text-xs text-violet-200 underline underline-offset-4">{t("games.upgrade.signin")}</Link>}
              </div>
            )}
            {inventoryHasMore && (
              <Button className="mt-3 w-full" variant="ghost" size="sm" loading={inventoryLoading} onClick={() => void loadInventory(inventoryPage + 1)}>
                {t("games.upgrade.loadMore")}
              </Button>
            )}
          </div>

          <div className="border-t border-white/7 bg-black/10 px-4 py-3 sm:px-5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-white/45">{t("games.upgrade.inputValue")}</span>
              <span className="font-display font-bold text-gold">{fmt(submittedValue)} <span className="font-sans text-[10px] font-medium text-white/35">{t("common.points")}</span></span>
            </div>
            {selectedInputs.length > 0 && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center -space-x-2">
                  {selectedInputs.slice(0, 7).map((card) => (
                    <span key={card.id} className="h-8 w-7 overflow-hidden rounded-md border border-[#141722] bg-[#0d1118]" title={card.card_name}>
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.card_name} className="rounded-none" sizes="28px" />
                    </span>
                  ))}
                  {selectedInputs.length > 7 && <span className="ml-2 text-[10px] text-white/40">+{selectedInputs.length - 7}</span>}
                </div>
                <button type="button" onClick={() => { operationKey.current = null; setSelectedInputs([]); setResult(null); }} className="shrink-0 text-[10px] text-white/40 underline decoration-white/20 underline-offset-2 hover:text-white/70">
                  {t("games.upgrade.clear")}
                </button>
              </div>
            )}
          </div>
        </Card>

        <Card className="min-w-0 overflow-hidden p-0">
          <div className="border-b border-white/7 px-4 py-4 sm:px-5">
            <div className="flex items-center gap-2 font-display text-base font-bold text-white"><Target className="h-4 w-4 text-cyan" /> {t("games.upgrade.target")}</div>
            <p className="mt-1 text-[11px] leading-5 text-white/35">{t("games.upgrade.targetHint")}</p>
            <label className="relative mt-4 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
              <Input className="pl-9" value={targetSearch} onChange={(event) => setTargetSearch(event.target.value)} placeholder={t("games.upgrade.search")} aria-label={t("games.upgrade.target")} />
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {renderTierSelect(targetTier, setTargetTier, t("games.upgrade.category"))}
              {renderSetSelect(targetSet, setTargetSet, t("games.upgrade.set"))}
            </div>
          </div>

          <div className="max-h-[530px] min-h-[250px] overflow-y-auto overscroll-contain p-3 sm:p-4">
            {targetLoading && targets.length === 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
            ) : targets.length ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {targets.map((card) => {
                  const active = selectedTarget?.id === card.id;
                  const stale = submittedValue > 0 && card.buyback_points <= submittedValue;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={active}
                      disabled={stale}
                      onClick={() => { operationKey.current = null; setSelectedTarget(card); setResult(null); }}
                      className={`group relative min-w-0 rounded-xl border p-2 text-left transition ${active ? "border-cyan/60 bg-cyan/[0.08] shadow-[0_0_24px_-13px_rgba(34,211,238,0.7)]" : "border-white/8 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]"} ${stale ? "cursor-not-allowed opacity-35" : ""}`}
                    >
                      <span className="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white/65">
                        {active ? <Check className="h-3 w-3 text-cyan" /> : <span className="h-1.5 w-1.5 rounded-full bg-white/30" />}
                      </span>
                      <CardImage src={card.image_small} fallbackSrc={card.image_large} alt={card.name} className="mx-auto w-[76%] rounded-lg" sizes="120px" />
                      <div className="mt-2 min-h-9 text-[10px] font-semibold leading-4 text-white/80 line-clamp-2">{card.name}</div>
                      <div className="mt-1 flex min-w-0 items-center justify-between gap-1">
                        <span className="truncate text-[9px] text-white/35">{tierName(card.rarity_tier)}</span>
                        <span className="shrink-0 text-[10px] font-bold text-cyan">{fmt(card.buyback_points)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-52 flex-col items-center justify-center px-4 text-center">
                <Target className="h-8 w-8 text-white/15" />
                <p className="mt-3 text-sm leading-6 text-white/45">{t("games.upgrade.noTargets")}</p>
              </div>
            )}
            {targetHasMore && (
              <Button className="mt-3 w-full" variant="ghost" size="sm" loading={targetLoading} onClick={() => void loadTargets(targetPage + 1)}>
                {t("games.upgrade.loadMore")}
              </Button>
            )}
          </div>

          <div className="border-t border-white/7 bg-black/10 px-4 py-3 sm:px-5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-white/45">{t("games.upgrade.value")}</span>
              <span className="font-display font-bold text-cyan">{selectedTarget ? fmt(selectedTarget.buyback_points) : "—"} <span className="font-sans text-[10px] font-medium text-white/35">{t("common.points")}</span></span>
            </div>
            {selectedTarget && selectedTarget.set_id && <p className="mt-1 truncate text-right text-[10px] text-white/30">{setName(selectedTarget.set_id)}</p>}
          </div>
        </Card>

        <div className="space-y-4 xl:sticky xl:top-24">
          <Card className="relative overflow-hidden p-4 sm:p-5">
            <div aria-hidden className="pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full bg-violet/10 blur-3xl" />
            <div className="relative flex items-center justify-between gap-3">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">THE FORGE</div>
              <Sparkles className="h-4 w-4 text-gold/80" />
            </div>
            <div className="relative mt-4 rounded-2xl border border-white/8 bg-black/20 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-white/35">{t("games.upgrade.inputValue")}</div>
                  <div className="mt-1 font-display text-lg font-extrabold text-violet-100">{fmt(submittedValue)}</div>
                </div>
                <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/40"><Coins className="h-3.5 w-3.5" /></div>
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wider text-white/35">{t("games.upgrade.value")}</div>
                  <div className="mt-1 font-display text-lg font-extrabold text-cyan">{selectedTarget ? fmt(selectedTarget.buyback_points) : "—"}</div>
                </div>
              </div>
              <div className="my-4 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
              <div className="flex items-center justify-between text-[10px] text-white/35"><span>{t("games.upgrade.difficulty")}</span><span>{safeDifficulty}%</span></div>
              <div className="mt-1.5 flex items-center justify-between text-[10px] text-white/35"><span>{t("games.upgrade.maxChance")}</span><span className="text-gold">{safeMaxChance}%</span></div>
              <div className="mt-4 flex items-end justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.16em] text-white/40">{t("games.upgrade.chance")}</div>
                  <div className="mt-1 font-display text-4xl font-black tabular-nums text-white">{estimatedChance}<span className="ml-1 text-xl text-gold">%</span></div>
                </div>
                <div className="pb-1 text-right text-[10px] text-white/30">{selectedTarget ? `${t("games.upgrade.maxChance")} ${safeMaxChance}%` : t("games.upgrade.chooseTarget")}</div>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/8">
                <div className="h-full rounded-full bg-gradient-to-r from-violet via-cyan to-gold transition-[width] duration-500" style={{ width: `${Math.min(100, (estimatedChance / safeMaxChance) * 100)}%` }} />
              </div>
            </div>

            {selectedTarget && !targetIsEligible && submittedValue > 0 && (
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-amber-200/75"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {t("games.upgrade.targetTooLow")}</p>
            )}

            {profile && config.enabled && !setupMissing && isAdult && (
              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] p-3 text-[10px] leading-5 text-white/55">
                <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-1 h-3.5 w-3.5 shrink-0 accent-violet-400" />
                <span>{t("games.upgrade.legalCheck")}</span>
              </label>
            )}

            {!authLoading && !profile && (
              <Link href="/login" className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-violet-300/20 bg-violet/10 px-4 py-3 text-xs font-semibold text-violet-100 transition hover:bg-violet/15">
                <LockKeyhole className="h-3.5 w-3.5" /> {t("games.upgrade.signin")}
              </Link>
            )}
            {profile && !isAdult && (
              <div className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/[0.05] p-3 text-[11px] leading-5 text-amber-100/70">
                <p>{t("games.upgrade.ageRequired")}</p>
                <Link href="/account/profile" className="mt-1 inline-flex items-center gap-1 font-semibold text-amber-100 underline underline-offset-2">{t("games.upgrade.updateAge")} <ChevronDown className="h-3 w-3 -rotate-90" /></Link>
              </div>
            )}

            <Button className="mt-4 w-full" variant="gold" size="lg" loading={busy} disabled={!canPlay} onClick={() => void attemptUpgrade()}>
              <Zap className="h-4 w-4" /> {t("games.upgrade.submit")}
            </Button>
            <p className="mt-3 text-center text-[10px] leading-5 text-white/32">{t("games.upgrade.legalNotice")}</p>
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-white/80"><CircleHelp className="h-4 w-4 text-cyan/75" /> {t("games.upgrade.how")}</div>
            <ol className="mt-3 space-y-3">
              {[t("games.upgrade.how1"), t("games.upgrade.how2"), t("games.upgrade.how3")].map((rule, index) => (
                <li key={rule} className="flex gap-2.5 text-[11px] leading-5 text-white/45">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/8 bg-white/[0.035] font-display text-[9px] font-bold text-violet-100/70">0{index + 1}</span>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200/10 bg-amber-200/[0.025] px-4 py-3 text-[10px] leading-5 text-white/35">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold/65" />
        <p><strong className="font-semibold text-amber-100/55">{t("games.upgrade.riskTitle")}:</strong> {t("games.upgrade.riskBody")}</p>
      </div>

    </div>
  );
}
