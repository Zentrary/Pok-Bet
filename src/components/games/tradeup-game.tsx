"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ShieldQuestion, Sparkles, X, Zap } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { ResultBanner, ResultSummary } from "@/components/result-banner";
import { StakeBuilder, EMPTY_STAKE, ConfigWarning, type StakeValue } from "@/components/stake-builder";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { randomDemoCard, usePlayMode } from "@/lib/demo";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";

/**
 * Trade-Up.
 *
 * Five (or more) cards of one tier go in, one card of the next tier comes out — or nothing does.
 * The board is built around one idea: the player can *see* the ladder they are climbing, and the
 * five cards they picked physically fly into a forge before a single card is revealed. The server
 * decides both the roll and the actual card; the client animates what happened.
 */

const TIER_ORDER = ["common", "uncommon", "rare", "ultra", "illustration", "secret"] as const;
const TRADEABLE_TIERS = TIER_ORDER.slice(0, -1);
// CHANGED: demo cards are local samples, not vault items or a points wallet.
const DEMO_CARDS = ["common", "rare"].flatMap((tier) =>
  Array.from({ length: 5 }, (_, index) => ({ id: `${tier}-${index}`, tier, number: index + 1 })),
);

/** Demo-only roll, kept at module scope (client simulation; real rounds roll server-side). */
function rollPercent() {
  return Math.random() * 100;
}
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

  const { config, loading: configLoading, usingDefaults: warnedDefaults, tierName, tierColor } = useGameConfig();
  const { rows: history, reload: reloadHistory } = useRoundHistory("tradeup", profile?.id ?? null);
  // CHANGED: demo selects sample cards directly and never touches any wallet or vault.
  const { demo } = usePlayMode();
  const [demoIds, setDemoIds] = useState<string[]>([]);
  const [demoRounds, setDemoRounds] = useState<
    { created_at: string; won: boolean; stake_value: number; payout_value: number; detail: { tier_from: string; tier_to: string } }[]
  >([]);
  const [stake, setStake] = useState<StakeValue>(EMPTY_STAKE);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<TradeUpResult | null>(null);
  const [busy, setBusy] = useState(false);
  const operationKey = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const nextTierOf = (code: string) => {
    const index = TIER_ORDER.indexOf(code as (typeof TIER_ORDER)[number]);
    return index < 0 ? null : (TIER_ORDER[index + 1] ?? null);
  };

  const demoPicked = DEMO_CARDS.filter((card) => demoIds.includes(card.id));
  const demoTier = demoPicked[0]?.tier ?? null;
  const demoTypical = demoTier ? Number(config.tradeup_tier_values?.[demoTier] ?? 100) : 0;
  const demoCap = demoTier ? Number(config.tradeup_tier_caps?.[demoTier] ?? 0) : 0;
  const demoLimit = Math.min(config.max_value, demoCap > 0 ? demoCap : config.max_value);
  const demoUnit = Math.max(1, Math.floor(Math.min(demoLimit / (1 + config.card_bonus_percent / 100), demoTypical || 100) / 6));
  const demoValue = Math.round(demoPicked.length * demoUnit * (1 + config.card_bonus_percent / 100));
  const enoughCards = demo ? demoPicked.length >= REQUIRED : stake.cards >= REQUIRED;

  /**
   * CHANGED: no tier pre-pick any more. The player taps cards directly; the tier is whatever
   * tier the picked cards share (StakeBuilder auto-detects it and locks the rest of the
   * selection to it), so the old "tap the ladder first or nothing is selectable" step is gone.
   * Trade-Up is also cards-only now — the points top-up was removed by owner request, and the
   * server refuses points stakes for this game.
   */
  const pickedTier = (demo ? demoTier : (stake.tier ?? null)) ?? (phase !== "idle" ? result?.tier_from ?? null : null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const targetTier = pickedTier && pickedTier !== "mixed" ? nextTierOf(pickedTier) : null;
  /**
   * CHANGED (Round 54): ratio odds, the skin-upgrader way — the same formula the server
   * rolls in `tcg_tradeup`. The fee is only the house edge now; the operator's max-chance
   * setting is the ceiling. Feeding the forge better cards climbs the dial a little at a
   * time instead of pinning it to one flat number the moment anything is dropped in.
   *   chance = clamp(stake / typical(target tier) × (100 − fee%), 2, maxChance)
   */
  const feePercent = Number(config.tradeup_fee_percent ?? 10);
  const maxChance = Number(config.tradeup_max_chance ?? 90);
  const targetValue = pickedTier ? Number(config.tradeup_tier_values?.[pickedTier] ?? 0) : 0;
  const effectiveStake = demo ? demoValue : stake.stakeValue;
  const chance =
    targetValue > 0 && effectiveStake > 0
      ? Math.max(2, Math.min(maxChance, Math.round((effectiveStake / targetValue) * (100 - feePercent) * 100) / 100))
      : 0;
  // CHANGED (item 3): the reward is one card of the next tier, so the stake cannot exceed the
  // best card that tier holds. The server refuses it (STAKE_ABOVE_TIER); mirror the cap here so
  // the player sees the limit and cannot burn points on a round that can only lose value.
  const tierCap = pickedTier ? Number(config.tradeup_tier_caps?.[pickedTier] ?? 0) : 0;
  const overCap = tierCap > 0 && effectiveStake > tierCap;
  const canPlay =
    Boolean(profile) &&
    config.tradeup_enabled &&
    !configLoading &&
    !busy &&
    phase === "idle" &&
    stake.cards >= REQUIRED &&
    stake.cards <= 20 &&
    Boolean(targetTier) &&
    !overCap &&
    stake.points === 0 &&
    stake.ready;

  const resetBoard = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setPhase("idle");
    setResult(null);
    operationKey.current = null;
  };

  const demoCanPlay =
    demo &&
    config.tradeup_enabled &&
    !configLoading &&
    !busy &&
    phase === "idle" &&
    Boolean(demoTier && targetTier) &&
    enoughCards &&
    demoValue > 0 &&
    demoValue <= config.max_value &&
    !overCap;

  const toggleDemoCard = (id: string, tier: string) => {
    if (busy || phase !== "idle" || (demoTier && demoTier !== tier)) return;
    sfx.select();
    setDemoIds((ids) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
  };

  // CHANGED: the demo round uses the same ratio calculation for its sample-card values;
  // even a winning catalog card is only shown, never granted or added to a wallet.
  const demoPlay = async () => {
    if (!demoCanPlay || !demoTier || !targetTier) return;
    setBusy(true);
    const won = rollPercent() < chance;
    let card = null as Awaited<ReturnType<typeof randomDemoCard>>;
    if (won) {
      card = await randomDemoCard(targetTier, 1, Math.max(100, tierCap || demoValue * 2));
      if (!card) card = await randomDemoCard(targetTier);
    }
    setBusy(false);
    setDemoIds([]);
    const payload: TradeUpResult = {
      ok: true,
      won: won && Boolean(card),
      chance_percent: chance,
      tier_from: demoTier,
      tier_to: targetTier,
      stake_value: demoValue,
      cards_in: demoPicked.length,
      points_in: 0,
      payout_value: won && card ? card.buyback_points : 0,
      card:
        won && card
          ? {
              id: card.id,
              card_name: card.name,
              tier: card.rarity_tier ?? targetTier,
              image_small: card.image_small,
              image_large: card.image_large,
              value: card.buyback_points,
            }
          : null,
      balance: 0,
    };
    setResult(payload);
    setPhase("forging");
    sfx.forge();
    timers.current.push(
      window.setTimeout(() => {
        setPhase("revealing");
        if (payload.won) sfx.reveal(payload.card?.tier ?? "rare");
        else sfx.crack();
      }, ANIM_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        setPhase("done");
        setDemoRounds((rows) =>
          [
            {
              created_at: new Date().toISOString(),
              won: payload.won,
              stake_value: demoValue,
              payout_value: payload.payout_value,
              detail: { tier_from: demoTier, tier_to: targetTier },
            },
            ...rows,
          ].slice(0, 8),
        );
        timers.current.push(window.setTimeout(resetBoard, 3500));
      }, ANIM_MS + 900),
    );
  };

  const play = async () => {
    if (!canPlay || busy) return;
    // CHANGED: no confirm dialog — one tap on the gold button plays the round (fewer steps).

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    // CHANGED: the card-only RPC exposes no points argument; settlement remains server-authoritative.
    const { data, error } = await supabase.rpc("tcg_tradeup_cards", {
      p_vault_ids: stake.vaultIds,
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
      // CHANGED (item 3): over-tier stake — explain the cap instead of a generic failure
      else if (m.includes("STAKE_ABOVE_TIER")) push(
        th
          ? `เดิมพันเกินมูลค่าการ์ดระดับเป้าหมาย (สูงสุด ${fmt(tierCap)}) — ลดจำนวนการ์ดลง`
          : `Stake exceeds the target tier's best card (max ${fmt(tierCap)}) — use fewer cards`,
        "error",
      );
      else if (m.includes("CARDS_UNAVAILABLE")) push(th ? "การ์ดที่เลือกไม่พร้อมแล้ว — รีเฟรชคลัง" : "Those cards are no longer available — refresh your vault", "error");
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานรอบต่อวันแล้ว" : "Daily round limit reached", "error");
      else if (m.includes("GAME_DISABLED")) push(th ? "เกมปิดชั่วคราว" : "Game is disabled", "error");
      else push(th ? "เริ่มรอบไม่สำเร็จ กรุณาลองใหม่" : "The round could not start", "error");
      return;
    }

    const payload = data as TradeUpResult;
    setResult(payload);
    setPhase("forging");
    sfx.forge();
    timers.current.push(
      window.setTimeout(() => {
        setPhase("revealing");
        if (payload.won) sfx.reveal(payload.card?.tier ?? "rare");
        else sfx.crack();
      }, ANIM_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        setPhase("done");
        void reloadHistory();
        void refresh();
        // CHANGED: the board resets itself ~3.5s after the result — no "play again" tap needed,
        // and the player can start picking the next round the moment it clears.
        timers.current.push(window.setTimeout(resetBoard, 3500));
      }, ANIM_MS + 900),
    );
    setStake(EMPTY_STAKE);
    setRefreshSignal((n) => n + 1);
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

  // CHANGED: the ladder is now a progress display, not a control — it lights up from the tier
  // of the cards the player actually picked (and the tier they are climbing to).
  const ladder = TIER_ORDER.map((code) => ({
    code,
    active: code === pickedTier,
    next: code === targetTier,
    top: nextTierOf(code) === null,
  }));
  const resultMessage = result && (phase === "revealing" || phase === "done") ? {
    won: result.won,
    text: result.won ? (th ? "อัปเกรดสำเร็จ" : "Trade-up successful") : (th ? "อัปเกรดไม่สำเร็จ" : "Trade-up unsuccessful"),
    sub: result.won ? undefined : (th ? "การ์ดที่ส่งถูกใช้ไปในรอบนี้" : "Submitted cards were used this round"),
  } : null;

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

      <PlayModeToggle th={th} hideBalance disabled={busy || phase !== "idle"} />

      <div className="relative mt-5 grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* ── left: stake ──────────────────────────────────────────────── */}
        <Card className="p-3 lg:sticky lg:top-4 lg:self-start">
          {demo ? (
            <>
              {/* CHANGED: sample cards have the same first-card tier lock as the real vault. */}
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-white/55">
                <span>{th ? "เลือกการ์ดตัวอย่าง" : "Pick sample cards"} {demoPicked.length}/{REQUIRED}</span>
                {demoPicked.length > 0 && (
                  <button type="button" disabled={busy || phase !== "idle"} onClick={() => setDemoIds([])} className="underline disabled:opacity-40">
                    {th ? "ล้างทั้งหมด" : "Clear"}
                  </button>
                )}
              </div>
              <div className="grid max-h-[15.5rem] grid-cols-4 gap-1.5 overflow-y-auto overscroll-contain rounded-lg border border-white/[0.06] bg-black/20 p-1.5">
                {DEMO_CARDS.map((card) => {
                  const on = demoIds.includes(card.id);
                  const locked = Boolean(demoTier && demoTier !== card.tier);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      aria-pressed={on}
                      aria-label={`${th ? "การ์ดตัวอย่าง" : "Sample card"} ${tierName(card.tier, th)} ${card.number}`}
                      disabled={busy || phase !== "idle" || locked}
                      onClick={() => toggleDemoCard(card.id, card.tier)}
                      className={`min-w-0 rounded-md border p-1 text-left transition disabled:opacity-35 ${on ? "border-violet/70 bg-violet/10 ring-1 ring-violet/40" : "border-white/[0.07] bg-white/[0.02] hover:border-white/20"}`}
                    >
                      <span className="flex aspect-[2/3] items-center justify-center rounded bg-gradient-to-br from-violet/25 to-cyan/10">
                        <Sparkles className="h-5 w-5" style={{ color: tierColor(card.tier) }} />
                      </span>
                      <span className="mt-1 block truncate text-[9px] text-white/75">{tierName(card.tier, th)} {card.number}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.05] px-2.5 py-2 text-[10px] leading-4 text-emerald-200/70">
                {!demoTier
                  ? (th ? "แตะการ์ดใบแรกเพื่อกำหนดระดับ" : "Tap the first card to set the tier")
                  : enoughCards
                    ? (th ? `พร้อมแลก: ${tierName(demoTier, th)} → ${tierName(targetTier, th)}` : `Ready: ${tierName(demoTier, th)} → ${tierName(targetTier, th)}`)
                    : (th ? `เลือกอีก ${REQUIRED - demoPicked.length} ใบในระดับเดียวกัน` : `${REQUIRED - demoPicked.length} more card(s) of the same tier`)}
              </div>
              {/* CHANGED (Round 54): the odds' denominator, shown up front like skin sites show
                  the target item's price — stake ÷ this number × (100 − fee) is your chance. */}
              {pickedTier && targetTier && targetValue > 0 && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[10px] leading-4 text-white/55">
                  <span>
                    {th ? "มูลค่าเป้าหมาย (ค่ากลางเทียร์" : "Target value (typical"} {tierName(targetTier, th)})
                  </span>
                  <span className="font-mono font-bold tabular-nums text-white/75">
                    ≈ {fmt(targetValue)} · {th ? "โอกาสสูงสุด" : "max"} {maxChance}%
                  </span>
                </div>
              )}
              {overCap && (
                <p className="mt-1.5 text-[10px] leading-4 text-amber-200/80">
                  {th ? `เดิมพันเกินเพดานระดับเป้าหมาย ${fmt(tierCap)}` : `Stake is over the target tier ceiling of ${fmt(tierCap)}`}
                </p>
              )}
              <ResultSummary result={resultMessage} className="mt-2 lg:hidden" />
              <Button
                className="mt-2 w-full"
                variant="gold"
                size="lg"
                loading={busy}
                disabled={!demoCanPlay}
                onClick={() => void demoPlay()}
              >
                <Zap className="h-4 w-4" /> {th ? "แลกขั้น (เดโม่)" : "Trade up (demo)"}
              </Button>
              <p className="mt-2 text-[9.5px] leading-4 text-amber-200/60">
                {th ? "โหมดเดโม่: การ์ดและรางวัลเป็นตัวอย่าง ไม่ใช้หรือเพิ่มการ์ดในคลังจริง" : "Demo: cards and prizes are samples; nothing is taken from or added to your vault."}
              </p>
            </>
          ) : (
            <>
          <StakeBuilder
            userId={profile?.id ?? null}
            config={config}
            maxCards={20}
            value={stake}
            onChange={setStake}
            disabled={busy || phase !== "idle"}
            label={[th ? "เดิมพันรวม" : "Total stake", "Total stake"]}
            hint={[th ? "ต้องครบ 5 ใบ" : "5+ required", "5+ required"]}
            cardsOnly
            autoTier
            selectableTiers={TRADEABLE_TIERS}
            quickPick={REQUIRED}
            refreshSignal={refreshSignal}
          />
          <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] leading-4 ${
            enoughCards
              ? "border-emerald-400/20 bg-emerald-400/[0.05] text-emerald-200/70"
              : "border-white/10 bg-white/[0.02] text-white/55"
          }`}>
            {!pickedTier
              ? th
                ? "แตะการ์ดใบแรกเพื่อกำหนดระดับอัตโนมัติ"
                : "Tap the first card to set the tier automatically"
              : enoughCards
                ? th
                  ? `พร้อมแลก: ${tierName(pickedTier, th)} → ${tierName(targetTier, th)}`
                  : `Ready: ${tierName(pickedTier, th)} → ${tierName(targetTier, th)}`
                : th
                  ? `เลือกอีก ${Math.max(0, REQUIRED - stake.cards)} ใบ (${tierName(pickedTier, th)})`
                  : `${Math.max(0, REQUIRED - stake.cards)} more card(s) from ${tierName(pickedTier, th)}`}
          </div>
          {/* CHANGED (item 3): show the target tier's value ceiling, and warn before the player
              commits a stake the reward cannot match. */}
          {pickedTier && tierCap > 0 && (
            <div
              className={`mt-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[10px] leading-4 ${
                overCap
                  ? "border-amber-400/30 bg-amber-400/[0.07] text-amber-200/85"
                  : "border-white/10 bg-white/[0.02] text-white/55"
              }`}
            >
              <span>
                {th ? "มูลค่าสูงสุดที่แลกได้" : "Max stake for this tier"}
              </span>
              <span className="font-mono font-bold tabular-nums">{fmt(tierCap)}</span>
            </div>
          )}
          {overCap && (
            <p className="mt-1.5 text-[10px] leading-4 text-amber-200/80">
              {th
                ? `มูลค่าการ์ด ${fmt(stake.stakeValue)} เกินเพดาน ${fmt(tierCap)} — ลดจำนวนการ์ดลง`
                : `Card value ${fmt(stake.stakeValue)} is over the ${fmt(tierCap)} ceiling — use fewer cards`}
            </p>
          )}
          <ResultSummary result={resultMessage} className="mt-2 lg:hidden" />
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
            </>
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
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(6,minmax(0,1fr))]">
              {ladder.map((step) => {
                const isFrom = step.active;
                const isTo = step.next;
                return (
                  <div key={step.code} className="flex min-w-0 items-center">
                    {/* CHANGED: display-only step — tiers are chosen by tapping cards, not here */}
                    <div
                      className={`relative flex min-w-0 w-full flex-col items-center justify-center rounded-lg border px-1 py-2 transition ${
                        isFrom
                          ? "border-violet/60 bg-violet/15 shadow-[0_0_24px_-8px_#7c5cffaa]"
                          : isTo
                            ? "border-gold/60 bg-gold/15 shadow-[0_0_24px_-8px_#f5c24baa]"
                            : "border-white/[0.07] bg-white/[0.02]"
                      }`}
                      style={isFrom || isTo ? { borderColor: `${tierColor(step.code)}99` } : undefined}
                    >
                      <span
                        className={`mb-1 h-1.5 w-1.5 rounded-full ${isTo ? "tier-glow" : ""}`}
                        style={{ background: tierColor(step.code) }}
                      />
                      <span
                        className={`truncate text-[9px] font-semibold leading-3 ${
                          isFrom || isTo ? "text-white" : "text-white/55"
                        }`}
                        style={isFrom || isTo ? { color: tierColor(step.code) } : undefined}
                      >
                        {tierName(step.code, th)}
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
                <div className="relative flex h-28 w-28 items-center justify-center">
                  <div className="absolute inset-0 animate-pulse rounded-full bg-violet/20 blur-2xl" />
                  <div
                    className="spin-slow absolute inset-0 rounded-full"
                    style={{ background: "conic-gradient(from 0deg, transparent 0deg, rgba(167,139,250,0.5) 60deg, transparent 120deg, rgba(34,211,238,0.35) 220deg, transparent 300deg)" }}
                    aria-hidden
                  />
                  <div className="absolute inset-[7px] rounded-full border border-violet/20" aria-hidden />
                  <div className="float-soft relative flex h-20 w-20 items-center justify-center rounded-2xl border border-violet/30 bg-[#12101f] shadow-[0_16px_36px_-14px_rgba(124,92,255,0.6)]">
                    <Sparkles className="h-8 w-8 text-violet-200" />
                  </div>
                </div>
                <h2 className="mt-4 font-display text-lg font-bold text-white/85">
                  {demo
                    ? th
                      ? "โหมดเดโม่ — เลือกการ์ดตัวอย่าง"
                      : "Demo — pick sample cards"
                    : th
                      ? "เลือก 5 การ์ดระดับเดียวกัน"
                      : "Pick 5 cards of one tier"}
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-5 text-white/55">
                  {demo
                    ? th
                      ? "เลือกการ์ดตัวอย่าง 5 ใบ ระดับกำหนดจากใบแรก รางวัลไม่เข้าคลังจริง"
                      : "Pick 5 sample cards; the first sets the tier. Demo prizes are not granted."
                    : th
                      ? "การ์ดจะหลอมรวมกันเป็น 1 ใบในระดับถัดไป ถ้าพลาดการ์ดหายทั้งหมด"
                      : "They melt into one card of the next tier. Miss, and the cards are gone."}
                </p>
                <div className="mt-4 flex items-center gap-2 text-[10px] text-white/55">
                  <span className="rounded-md border border-white/10 px-2 py-1">5 {th ? "ใบ" : "cards"}</span>
                  <ArrowRight className="h-3 w-3" />
                  <span className="rounded-md border border-gold/25 bg-gold/10 px-2 py-1 text-gold">1 {th ? "ใบ" : "card"}</span>
                </div>
                {/* CHANGED (Round 49): the success chance as a gauge, not just a number */}
                <div className="mt-5 flex flex-col items-center">
                  <div className="relative h-24 w-24">
                    <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden>
                      <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="url(#forge-gauge)"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 26}
                        strokeDashoffset={2 * Math.PI * 26 * (1 - chance / 100)}
                      />
                      <defs>
                        <linearGradient id="forge-gauge" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#7c5cff" />
                          <stop offset="100%" stopColor="#22d3ee" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-display text-xl font-black tabular-nums text-white">{chance.toFixed(2)}%</span>
                    </div>
                  </div>
                  <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/45">
                    {th ? "โอกาสสำเร็จ" : "Success chance"}
                  </span>
                </div>
              </div>
            )}

            {(phase === "forging" || phase === "revealing" || phase === "done") && result && (
              <div className="relative flex h-full min-h-[22rem] flex-col items-center justify-center px-6 py-6">
                {phase === "forging" && (
                  <>
                    <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-violet/25 blur-3xl" aria-hidden />
                    <div className="relative flex items-end justify-center gap-1">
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
                    <ResultBanner won={resultMessage?.won ?? null} text={resultMessage?.text ?? ""} sub={resultMessage?.sub} />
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
                            {tierName(result.card.tier, th)}
                          </div>
                          <div className="mt-0.5 font-display text-sm font-bold text-white">{result.card.card_name}</div>
                          <div className="mt-1 inline-flex items-center gap-1 rounded-md chip-value px-2 py-0.5 text-[11px] font-bold tabular-nums">
                            {th ? "มูลค่าการ์ด" : "Card value"} {fmt(result.card.value)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center">
                        <div className="crash-bust flex h-24 w-24 items-center justify-center rounded-2xl border border-red-400/30 bg-red-500/10">
                          <X className="h-10 w-10 text-red-300" />
                        </div>
                      </div>
                    )}
                    {phase === "done" && (
                      <div className="mx-auto mt-4 w-44">
                        <div className="h-1 overflow-hidden rounded-full bg-white/10">
                          <div className="reset-drain h-full bg-violet/70" />
                        </div>
                        <p className="mt-1.5 text-center text-[9.5px] text-white/55">
                          {th ? "เริ่มรอบใหม่ได้ในอีกครู่…" : "New round in a moment…"}
                        </p>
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
              <span className="text-[10px] text-white/55">{(demo ? demoRounds : history).length}</span>
            </div>
            {(demo ? demoRounds : history).length === 0 ? (
              <p className="mt-3 text-center text-[11px] text-white/55">{th ? "ยังไม่มีประวัติ" : "No rounds yet"}</p>
            ) : (
              <div className="scroll-slim mt-2 max-h-40 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
                {(demo ? demoRounds : history).map((row, index) => (
                  <div
                    key={`${row.created_at}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10px]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.won ? "bg-emerald-400" : "bg-red-400/70"}`} />
                      <span className="truncate text-white/50">
                        {tierName((row.detail?.tier_from as string) ?? null, th)} →{" "}
                        {tierName((row.detail?.tier_to as string) ?? null, th)}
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
            {demo
              ? (th ? "เดโม่จำลองในเครื่อง · การ์ดรางวัลไม่เข้าคลัง" : "Demo runs locally · prize cards are not granted")
              : (th ? "เล่นได้เฉพาะผู้มีอายุ 18 ปีขึ้นไป · ผลรอบถูกตัดสินบนเซิร์ฟเวอร์" : "18+ only · real rounds are settled on the server")}
          </p>
        </div>
      </div>
    </div>
  );
}
