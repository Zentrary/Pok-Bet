"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ShieldQuestion, Sparkles, X, Zap } from "lucide-react";
import { CardImage } from "@/components/card-image";
import {
  StakeBuilder,
  DEFAULT_STAKE_CONFIG,
  EMPTY_STAKE,
  ConfigWarning,
  type StakeConfig,
  type StakeValue,
} from "@/components/stake-builder";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";

/**
 * Trade-Up.
 *
 * Five (or more) cards of one tier go in, one card of the next tier comes out — or nothing does.
 * The board is built around one idea: the player can *see* the ladder they are climbing, and the
 * five cards they picked physically fly into a forge before a single card is revealed. The server
 * decides both the roll and the actual card; the client animates what happened.
 */

const TIER_ORDER = ["common", "uncommon", "rare", "ultra", "illustration", "secret"] as const;
const REQUIRED = 5;
const ANIM_MS = 2100;

type TradeUpResult = {
  ok: boolean;
  won: boolean;
  chance_percent: number;
  tier_from: string;
  tier_to: string;
  stake_value: number;
  cards_in: number;
  points_in: number;
  payout_value: number;
  card: { id: string; card_name: string; tier: string; image_small: string | null; image_large: string | null; value: number } | null;
  balance: number;
};

type Phase = "idle" | "forging" | "revealing" | "done";

export function TradeUpGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();

  const [config, setConfig] = useState<StakeConfig>(DEFAULT_STAKE_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [warnedDefaults, setWarnedDefaults] = useState(false);
  const [stake, setStake] = useState<StakeValue>(EMPTY_STAKE);
  const [tiers, setTiers] = useState<Record<string, { name_th: string; name_en: string; color: string | null }>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<TradeUpResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<
    { created_at: string; won: boolean; tier_from: string | null; tier_to: string | null; payout_value: number; stake_value: number }[]
  >([]);
  const operationKey = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      supabase.rpc("tcg_games_public_config"),
      supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color"),
    ]).then(([cfg, tierRows]) => {
      if (!mounted) return;
      if (cfg.data) setConfig({ ...DEFAULT_STAKE_CONFIG, ...(cfg.data as Partial<StakeConfig>) });
      const map: typeof tiers = {};
      ((tierRows.data as { code: string; name_th: string; name_en: string; color: string | null }[] | null) ?? []).forEach(
        (row) => {
          map[row.code] = { name_th: row.name_th, name_en: row.name_en, color: row.color };
        },
      );
      setTiers(map);
    })
      .catch(() => {
        // A failed read must not leave the board on skeletons forever: fall back to the
        // baked-in defaults and let the individual round calls report real problems.
        if (mounted) setWarnedDefaults(true);
      })
      .finally(() => {
        if (mounted) setConfigLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const loadHistory = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from("tcg_game_rounds")
      .select("created_at,won,stake_value,payout_value,detail")
      .eq("game", "tradeup")
      .order("created_at", { ascending: false })
      .limit(6);
    const rows = ((data as { created_at: string; won: boolean; stake_value: number; payout_value: number; detail: TradeUpResult }[] | null) ?? []).map(
      (row) => ({
        created_at: row.created_at,
        won: row.won,
        stake_value: Number(row.stake_value),
        payout_value: Number(row.payout_value),
        tier_from: row.detail?.tier_from ?? null,
        tier_to: row.detail?.tier_to ?? null,
      }),
    );
    setHistory(rows);
  }, [profile]);

  useEffect(() => {
    void Promise.resolve().then(loadHistory);
  }, [loadHistory]);

  const tierName = (code: string | null | undefined) => {
    if (!code) return "—";
    const row = tiers[code];
    return row ? (th ? row.name_th : row.name_en) : code;
  };
  const tierColor = (code: string | null | undefined) => (code && tiers[code]?.color) || "#8b93a7";
  const nextTierOf = (code: string) => TIER_ORDER[TIER_ORDER.indexOf(code as (typeof TIER_ORDER)[number]) + 1] ?? null;

  const enoughCards = stake.cards >= REQUIRED;

  // The stake builder is tier-agnostic, so the tier of the current selection is read from the
  // vault rows themselves. A selection that spans two tiers is refused here, before the round
  // trip, because the server would reject it anyway.
  const [pickedTier, setPickedTier] = useState<string | null>(null);
  const [selectionTier, setSelectionTier] = useState<string | null>(null);
  useEffect(() => {
    if (!stake.vaultIds.length || !profile) {
      void Promise.resolve().then(() => setSelectionTier(null));
      return;
    }
    let cancelled = false;
    void supabase
      .from("tcg_vault_items")
      .select("rarity_tier")
      .in("id", stake.vaultIds)
      .then(({ data }) => {
        if (cancelled) return;
        const uniq = new Set(((data as { rarity_tier: string | null }[] | null) ?? []).map((r) => r.rarity_tier ?? "common"));
        setSelectionTier(uniq.size === 1 ? Array.from(uniq)[0] : uniq.size > 1 ? "mixed" : null);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, stake.vaultIds]);

  useEffect(() => {
    void Promise.resolve().then(() => setPickedTier(selectionTier));
  }, [selectionTier]);

  const targetTier = pickedTier && pickedTier !== "mixed" ? nextTierOf(pickedTier) : null;
  const chance = Math.min(92, Math.max(5, 100 - Number(config.tradeup_fee_percent || 10)));
  const canPlay =
    Boolean(profile) &&
    config.tradeup_enabled &&
    !configLoading &&
    !busy &&
    phase === "idle" &&
    stake.cards >= REQUIRED &&
    stake.cards <= 20 &&
    pickedTier !== "mixed" &&
    Boolean(targetTier) &&
    stake.ready;

  const resetBoard = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setPhase("idle");
    setResult(null);
    operationKey.current = null;
  };

  const play = async () => {
    if (!canPlay || busy) return;
    const confirmed = await confirm({
      title: th ? "ยืนยันการแลกขั้น" : "Confirm trade-up",
      body: th
        ? `การ์ด ${stake.cards} ใบ (${fmt(stake.cardValue)}) + ${fmt(stake.points)} พอยต์ จะถูกใช้ในรอบนี้`
        : `${stake.cards} cards (${fmt(stake.cardValue)}) + ${fmt(stake.points)} points go into this round`,
      details: [
        { label: th ? "เดิมพันรวม" : "Total stake", from: `${fmt(stake.stakeValue)}`, to: "" },
        { label: th ? "โอกาสสำเร็จ" : "Chance", from: `${chance.toFixed(2)}%`, to: "" },
        { label: th ? "ถ้าสำเร็จได้" : "If it lands", from: tierName(targetTier), to: "" },
      ],
      confirmText: th ? "เริ่มแลก" : "Start trade-up",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_tradeup", {
      p_vault_ids: stake.vaultIds,
      p_points: stake.points,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      operationKey.current = null;
      const m = error.message;
      if (m.includes("AGE_RESTRICTED")) push(th ? "ต้องยืนยันอายุ 18+ ก่อนเล่น" : "Confirm you are 18+ first", "error");
      else if (m.includes("LEGAL_CONFIRMATION_REQUIRED")) push(th ? "ต้องยืนยันเงื่อนไขก่อนเล่น" : "Legal confirmation required", "error");
      else if (m.includes("MIXED_TIERS")) push(th ? "ต้องเลือกการ์ดระดับเดียวกันทั้งหมด" : "All cards must be the same tier", "error");
      else if (m.includes("TOP_TIER")) push(th ? "ระดับสูงสุดแลกต่อไม่ได้แล้ว" : "The top tier cannot be traded up", "error");
      else if (m.includes("CARDS_UNAVAILABLE")) push(th ? "การ์ดที่เลือกไม่พร้อมแล้ว — รีเฟรชคลัง" : "Those cards are no longer available — refresh your vault", "error");
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานรอบต่อวันแล้ว" : "Daily round limit reached", "error");
      else if (m.includes("GAME_DISABLED")) push(th ? "เกมปิดชั่วคราว" : "Game is disabled", "error");
      else push(th ? "เริ่มรอบไม่สำเร็จ กรุณาลองใหม่" : "The round could not start", "error");
      return;
    }

    const payload = data as TradeUpResult;
    setResult(payload);
    setPhase("forging");
    sfx.tear();
    timers.current.push(
      window.setTimeout(() => {
        setPhase("revealing");
        if (payload.won) sfx.reveal(payload.card?.tier ?? "rare");
        else sfx.land(false);
      }, ANIM_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        setPhase("done");
        void loadHistory();
        void refresh();
      }, ANIM_MS + 900),
    );
    setStake(EMPTY_STAKE);
  };

  // Both reads always settle (the config promise has a `.finally`), so this cannot hang;
  // it only prevents rendering the board against a half-known user or config.
  if (authLoading || configLoading) {
    return (
      <div className="mx-auto w-full px-3 py-4 sm:px-4">
        <Skeleton className="h-9 w-48" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <Skeleton className="h-[30rem]" />
          <Skeleton className="h-[30rem]" />
        </div>
      </div>
    );
  }

  const ladder = TIER_ORDER.map((code) => ({ code, active: code === pickedTier, next: code === targetTier }));

  return (
    <div className="relative mx-auto w-full px-3 py-4 sm:px-4">
      <ConfigWarning show={warnedDefaults} th={th} />
      <div className="pointer-events-none absolute inset-0 table-grid opacity-40" aria-hidden />

      {/* header */}
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/games"
            aria-label={th ? "กลับหน้าศูนย์รวมเกม" : "Back to games"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition hover:border-white/20 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">
              {th ? "แลกขั้นการ์ด" : "Card trade-up"}
            </h1>
            <p className="hidden truncate text-[11px] text-white/55 sm:block">
              {th ? "5 ใบระดับเดียวกัน → 1 ใบระดับถัดไป" : "5 cards of one tier → 1 card of the next"}
            </p>
          </div>
        </div>
        <Badge className={config.tradeup_enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
          <span className={`h-1.5 w-1.5 rounded-full ${config.tradeup_enabled ? "bg-emerald-400" : "bg-white/35"}`} />
          {config.tradeup_enabled ? (th ? "เปิดเล่น" : "LIVE") : th ? "ปิดชั่วคราว" : "PAUSED"}
        </Badge>
      </div>

      <div className="relative mt-5 grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* ── left: stake ──────────────────────────────────────────────── */}
        <Card className="p-3 lg:sticky lg:top-4 lg:self-start">
          <StakeBuilder
            userId={profile?.id ?? null}
            config={config}
            maxCards={20}
            value={stake}
            onChange={setStake}
            disabled={busy || phase !== "idle"}
            label={[th ? "เดิมพันรวม" : "Total stake", "Total stake"]}
            hint={[th ? "ต้องครบ 5 ใบ" : "5+ required", "5+ required"]}
          />
          <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] leading-4 ${
            pickedTier === "mixed"
              ? "border-amber-300/25 bg-amber-300/[0.06] text-amber-100/80"
              : enoughCards
                ? "border-emerald-400/20 bg-emerald-400/[0.05] text-emerald-200/70"
                : "border-white/10 bg-white/[0.02] text-white/55"
          }`}>
            {pickedTier === "mixed"
              ? th ? "เลือกการ์ดต่างระดับปนกัน — ต้องเป็นระดับเดียวกัน" : "Mixed tiers — pick one tier only"
              : enoughCards
                ? th
                  ? `พร้อมแลก: ${tierName(pickedTier)} → ${tierName(targetTier)}`
                  : `Ready: ${tierName(pickedTier)} → ${tierName(targetTier)}`
                : th
                  ? `เลือกอีก ${Math.max(0, REQUIRED - stake.cards)} ใบ`
                  : `${Math.max(0, REQUIRED - stake.cards)} more card(s)`}
          </div>
          <Button
            className="mt-2 w-full"
            variant="gold"
            size="lg"
            loading={busy}
            disabled={!canPlay}
            onClick={() => void play()}
          >
            <Zap className="h-4 w-4" /> {th ? "แลกขั้น" : "Trade up"}
          </Button>
          {!profile && (
            <Link
              href="/login"
              className="mt-2 flex h-10 items-center justify-center rounded-[10px] border border-white/12 text-xs font-semibold text-white/70 transition hover:bg-white/5"
            >
              {th ? "เข้าสู่ระบบเพื่อเล่น" : "Sign in to play"}
            </Link>
          )}
        </Card>

        {/* ── right: forge + ladder ────────────────────────────────────── */}
        <div className="flex flex-col gap-4">
          {/* the ladder */}
          <Card className="p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">
                {th ? "บันไดระดับการ์ด" : "Tier ladder"}
              </span>
              <span className="text-[10px] text-white/55">
                {th ? "โอกาสสำเร็จ" : "Chance"} <span className="font-mono font-bold text-emerald-300">{chance.toFixed(2)}%</span>
              </span>
            </div>
            <div className="mt-2.5 flex items-stretch gap-1">
              {ladder.map((step, index) => {
                const isFrom = step.active;
                const isTo = step.next;
                return (
                  <div key={step.code} className="flex min-w-0 flex-1 items-center gap-1">
                    <div
                      className={`relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-lg border px-1 py-2 transition ${
                        isFrom
                          ? "border-violet/60 bg-violet/15 shadow-[0_0_24px_-8px_#7c5cffaa]"
                          : isTo
                            ? "border-gold/60 bg-gold/15 shadow-[0_0_24px_-8px_#f5c24baa]"
                            : "border-white/[0.07] bg-white/[0.02]"
                      }`}
                      style={isFrom || isTo ? { borderColor: `${tierColor(step.code)}99` } : undefined}
                    >
                      <span
                        className="mb-1 h-1.5 w-1.5 rounded-full"
                        style={{ background: tierColor(step.code) }}
                      />
                      <span
                        className={`truncate text-[9px] font-semibold leading-3 ${
                          isFrom || isTo ? "text-white" : "text-white/55"
                        }`}
                        style={isFrom || isTo ? { color: tierColor(step.code) } : undefined}
                      >
                        {th ? tiers[step.code]?.name_th ?? step.code : step.code}
                      </span>
                      {isFrom && (
                        <span className="mt-0.5 text-[8px] font-bold uppercase tracking-wide text-white/55">
                          {th ? "ของคุณ" : "yours"}
                        </span>
                      )}
                      {isTo && (
                        <span className="mt-0.5 text-[8px] font-bold uppercase tracking-wide text-gold/80">
                          {th ? "เป้าหมาย" : "target"}
                        </span>
                      )}
                    </div>
                    {index < ladder.length - 1 && (
                      <ArrowRight className={`h-3 w-3 shrink-0 ${isTo ? "text-gold" : "text-white/55"}`} />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          {/* the forge */}
          <Card className="relative min-h-[22rem] overflow-hidden p-0">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,#7c5cff26,transparent_65%)]" />

            {phase === "idle" && !result && (
              <div className="relative flex h-full min-h-[22rem] flex-col items-center justify-center px-6 text-center">
                <div className="relative">
                  <div className="absolute inset-0 animate-pulse rounded-full bg-violet/20 blur-2xl" />
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-violet/30 bg-violet/10">
                    <Sparkles className="h-8 w-8 text-violet-200" />
                  </div>
                </div>
                <h2 className="mt-4 font-display text-lg font-bold text-white/85">
                  {th ? "เลือก 5 การ์ดระดับเดียวกัน" : "Pick 5 cards of one tier"}
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-5 text-white/55">
                  {th
                    ? "การ์ดจะหลอมรวมกันเป็น 1 ใบในระดับถัดไป ถ้าพลาดการ์ดหายทั้งหมด"
                    : "They melt into one card of the next tier. Miss, and the cards are gone."}
                </p>
                <div className="mt-4 flex items-center gap-2 text-[10px] text-white/55">
                  <span className="rounded-md border border-white/10 px-2 py-1">5 {th ? "ใบ" : "cards"}</span>
                  <ArrowRight className="h-3 w-3" />
                  <span className="rounded-md border border-gold/25 bg-gold/10 px-2 py-1 text-gold">1 {th ? "ใบ" : "card"}</span>
                </div>
              </div>
            )}

            {(phase === "forging" || phase === "revealing" || phase === "done") && result && (
              <div className="relative flex h-full min-h-[22rem] flex-col items-center justify-center px-6 py-6">
                {phase === "forging" && (
                  <>
                    <div className="flex items-end justify-center gap-1">
                      {Array.from({ length: Math.min(5, result.cards_in) }).map((_, i) => (
                        <div
                          key={i}
                          className="h-24 w-16 shrink-0 rounded-lg border border-violet/40 bg-gradient-to-b from-violet/25 to-violet/5"
                          style={{
                            animation: `float-up 500ms ${i * 70}ms both`,
                            transform: `translateY(${i % 2 === 0 ? -6 : 0}px) rotate(${(i - 2) * 5}deg)`,
                          }}
                        />
                      ))}
                    </div>
                    <div className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full animate-pulse bg-gradient-to-r from-violet to-cyan" style={{ width: "100%" }} />
                    </div>
                    <p className="mt-3 text-xs font-medium text-violet-200/80">
                      {th ? "กำลังหลอมการ์ด…" : "Forging…"}
                    </p>
                  </>
                )}

                {phase !== "forging" && (
                  <div className="reveal-sweep-host relative w-full max-w-sm">
                    {result.won && result.card ? (
                      <div className="relative flex flex-col items-center">
                        <span className="win-ring absolute left-1/2 top-24 h-40 w-40" aria-hidden />
                        {Array.from({ length: 10 }).map((_, i) => (
                          <span
                            key={i}
                            className="spark absolute left-1/2 top-24 h-1.5 w-1.5"
                            style={{
                              ["--dx" as string]: `${Math.cos((i / 10) * Math.PI * 2) * 110}px`,
                              ["--dy" as string]: `${Math.sin((i / 10) * Math.PI * 2) * 110}px`,
                              animationDelay: `${i * 25}ms`,
                            }}
                          />
                        ))}
                        <div className="crash-rise relative w-40">
                          <div className="overflow-hidden rounded-xl border" style={{ borderColor: `${tierColor(result.card.tier)}66` }}>
                            <CardImage
                              src={result.card.image_small}
                              fallbackSrc={result.card.image_large}
                              alt={result.card.card_name}
                              className="rounded-none"
                              sizes="160px"
                            />
                            <div className="pointer-events-none absolute inset-0 reveal-sweep bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                          </div>
                        </div>
                        <div className="mt-3 text-center">
                          <div className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: tierColor(result.card.tier) }}>
                            {tierName(result.card.tier)}
                          </div>
                          <div className="mt-0.5 font-display text-sm font-bold text-white">{result.card.card_name}</div>
                          <div className="mt-1 inline-flex items-center gap-1 rounded-md chip-value px-2 py-0.5 text-[11px] font-bold tabular-nums">
                            +{fmt(result.card.value)} {th ? "พอยต์" : "pts"}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center">
                        <div className="crash-bust flex h-24 w-24 items-center justify-center rounded-2xl border border-red-400/30 bg-red-500/10">
                          <X className="h-10 w-10 text-red-300" />
                        </div>
                        <p className="mt-4 font-display text-base font-bold text-white/80">
                          {th ? "ไม่สำเร็จ" : "No upgrade"}
                        </p>
                        <p className="mt-1 text-xs text-white/55">
                          {th ? "การ์ดถูกใช้ไปในรอบนี้" : "The cards went into the forge"}
                        </p>
                      </div>
                    )}
                    {phase === "done" && (
                      <div className="mt-4 flex justify-center">
                        <Button variant="ghost" size="sm" onClick={resetBoard}>
                          <Check className="h-3.5 w-3.5" /> {th ? "เล่นอีกครั้ง" : "Play again"}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* history */}
          <Card className="p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">
                {th ? "รอบล่าสุด" : "Recent rounds"}
              </span>
              <span className="text-[10px] text-white/55">{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="mt-3 text-center text-[11px] text-white/55">{th ? "ยังไม่มีประวัติ" : "No rounds yet"}</p>
            ) : (
              <div className="mt-2 space-y-1">
                {history.map((row, index) => (
                  <div
                    key={`${row.created_at}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10px]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.won ? "bg-emerald-400" : "bg-red-400/70"}`} />
                      <span className="truncate text-white/50">
                        {tierName(row.tier_from)} → {tierName(row.tier_to)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="text-white/55">{fmt(row.stake_value)}</span>
                      <span className={row.won ? "font-bold text-emerald-300" : "text-red-300/70"}>
                        {row.won ? `+${fmt(row.payout_value)}` : `-${fmt(row.stake_value)}`}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <p className="flex items-center gap-1.5 text-[10px] leading-4 text-white/55">
            <ShieldQuestion className="h-3 w-3 shrink-0" />
            {th
              ? "เล่นได้เฉพาะผู้มีอายุ 18 ปีขึ้นไป · ผลรอบถูกตัดสินบนเซิร์ฟเวอร์"
              : "18+ only · every round is settled on the server"}
          </p>
        </div>
      </div>
    </div>
  );
}
