"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Box, Check, Percent, ShieldQuestion } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { ResultBanner, ResultSummary } from "@/components/result-banner";
import { EMPTY_STAKE, StakeBuilder, ConfigWarning, type StakeValue } from "@/components/stake-builder";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { randomDemoCard, useDemoWallet, usePlayMode } from "@/lib/demo";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";

/**
 * Case Break.
 *
 * The fastest way to turn a pile of bulk cards into one card. Everything selected goes into a
 * crate; the crate shakes, bursts, and one card comes out worth `stake × (100 − edge)%`. Unlike a
 * pack, the player chooses the stake, so this is the natural home for the thousands of 1–2 point
 * cards the vault accumulates.
 */

const SHAKE_MS = 900;
const OPEN_MS = 620;

type GrantedCard = {
  vault_item_id: string;
  card_id: string;
  name: string;
  image_small: string | null;
  image_large: string | null;
  tier: string | null;
  buyback_points: number;
};

type CaseResult = {
  ok: boolean;
  stake_value: number;
  cards_in: number;
  points_in: number;
  rtp_percent: number;
  target_value: number;
  payout_value: number;
  card: GrantedCard;
};

type Phase = "idle" | "shaking" | "bursting" | "revealed";

export function CaseBreakGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();

  const { config, loading: configLoading, usingDefaults: warnedDefaults, tierName, tierColor } = useGameConfig();
  const { rows: history, reload: reloadHistory } = useRoundHistory("casebreak", profile?.id ?? null);
  // CHANGED (Round 50): demo mode — stake pretend points, win a catalog card on display
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const demoSpend = demoWallet.spend;
  const demoGain = demoWallet.gain;
  const demoBalance = demoWallet.balance;
  const [demoText, setDemoText] = useState("");
  const demoAmount = Math.max(0, Math.floor(Number(demoText) || 0));
  const [demoRounds, setDemoRounds] = useState<{ created_at: string; won: boolean; stake_value: number; payout_value: number }[]>([]);
  const [stake, setStake] = useState<StakeValue>(EMPTY_STAKE);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<CaseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const timers = useRef<number[]>([]);
  const operationKey = useRef<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  const edge = Number(config.casebreak_edge_percent || 12);
  const expected = Math.max(1, Math.floor((stake.stakeValue * (100 - edge)) / 100));
  const canPlay =
    Boolean(profile) &&
    config.casebreak_enabled &&
    !configLoading &&
    !busy &&
    phase === "idle" &&
    stake.ready &&
    stake.cards + stake.points > 0;

  const resetBoard = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setPhase("idle");
    setResult(null);
    operationKey.current = null;
  };

  const demoCanPlay =
    demo &&
    config.casebreak_enabled &&
    !configLoading &&
    !busy &&
    phase === "idle" &&
    demoAmount >= config.min_points &&
    demoAmount <= demoBalance;

  // CHANGED (Round 50): the demo round — same edge math; the prize is a real catalog card
  // drawn from the same value window, shown for display and credited as pretend points.
  const demoPlay = async () => {
    if (!demoCanPlay) return;
    setBusy(true);
    demoSpend(demoAmount);
    const target = Math.max(1, Math.floor((demoAmount * (100 - edge)) / 100));
    let card = await randomDemoCard(null, Math.floor(target * 0.5), Math.ceil(target * 1.6));
    if (!card) card = await randomDemoCard(null, 1, target * 3);
    setBusy(false);
    if (!card) {
      demoGain(demoAmount);
      push(th ? "หาการ์ดตัวอย่างไม่เจอ คืนยอดเดโม่ให้แล้ว" : "No sample card found — demo stake refunded", "error");
      return;
    }
    const payload: CaseResult = {
      ok: true,
      stake_value: demoAmount,
      cards_in: 0,
      points_in: demoAmount,
      rtp_percent: 100 - edge,
      target_value: target,
      payout_value: card.buyback_points,
      card: {
        vault_item_id: "demo",
        card_id: card.id,
        name: card.name,
        image_small: card.image_small,
        image_large: card.image_large,
        tier: card.rarity_tier,
        buyback_points: card.buyback_points,
      },
    };
    setResult(payload);
    setStake({ ...EMPTY_STAKE, points: demoAmount, stakeValue: demoAmount, ready: true });
    setPhase("shaking");
    sfx.open();
    timers.current.push(
      window.setTimeout(() => {
        setPhase("bursting");
        sfx.smash();
      }, SHAKE_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        setPhase("revealed");
        sfx.reveal(card.rarity_tier ?? "rare");
        demoGain(card.buyback_points);
        setDemoRounds((rows) =>
          [
            {
              created_at: new Date().toISOString(),
              won: card.buyback_points >= demoAmount,
              stake_value: demoAmount,
              payout_value: card.buyback_points,
            },
            ...rows,
          ].slice(0, 8),
        );
      }, SHAKE_MS + OPEN_MS),
    );
  };

  const play = async () => {
    if (!canPlay) return;
    const confirmed = await confirm({
      title: th ? "ยืนยันทุบกอง" : "Confirm case break",
      body: th
        ? `การ์ด ${stake.cards} ใบ + ${fmt(stake.points)} พอยต์ (รวม ${fmt(stake.stakeValue)}) จะกลายเป็นการ์ด 1 ใบ`
        : `${stake.cards} cards + ${fmt(stake.points)} points (${fmt(stake.stakeValue)} total) become one card`,
      details: [
        { label: th ? "มูลค่าที่คาดหวัง" : "Expected value", from: `${fmt(expected)}`, to: "" },
        { label: th ? "RTP" : "RTP", from: `${(100 - edge).toFixed(0)}%`, to: "" },
      ],
      confirmText: th ? "ทุบกอง" : "Break the case",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_casebreak", {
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
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานรอบต่อวันแล้ว" : "Daily round limit reached", "error");
      else if (m.includes("TOO_MANY_CARDS")) push(th ? `เลือกได้สูงสุด ${config.casebreak_max_cards} ใบ` : `Up to ${config.casebreak_max_cards} cards`, "error");
      else if (m.includes("GAME_DISABLED")) push(th ? "เกมปิดชั่วคราว" : "Game is disabled", "error");
      else push(th ? "เริ่มรอบไม่สำเร็จ กรุณาลองใหม่" : "The round could not start", "error");
      return;
    }

    const payload = data as CaseResult;
    setResult(payload);
    setPhase("shaking");
    sfx.open();
    timers.current.push(
      window.setTimeout(() => {
        setPhase("bursting");
        sfx.smash();
      }, SHAKE_MS),
    );
    timers.current.push(
      window.setTimeout(() => {
        setPhase("revealed");
        sfx.reveal(payload.card?.tier ?? "rare");
        void refresh();
        void reloadHistory();
      }, SHAKE_MS + OPEN_MS),
    );
    setStake(EMPTY_STAKE);
    // the cards just spent are gone from the vault; re-read it so the grid reflects that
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

  const resultMessage = result && phase === "revealed" ? {
    won: result.card.buyback_points >= result.stake_value,
    text: result.card.buyback_points > result.stake_value
      ? (th ? "มูลค่าการ์ดสูงกว่าเดิมพัน" : "Card value above stake")
      : result.card.buyback_points < result.stake_value
        ? (th ? "มูลค่าการ์ดต่ำกว่าเดิมพัน" : "Card value below stake")
        : (th ? "มูลค่าการ์ดเท่าเดิมพัน" : "Card value equals stake"),
    sub: `${result.card.buyback_points >= result.stake_value ? "+" : ""}${fmt(result.card.buyback_points - result.stake_value)} ${th ? "พอยต์" : "points"}`,
  } : null;

  return (
    <div className="relative mx-auto w-full px-3 py-4 sm:px-4">
      <ConfigWarning show={warnedDefaults} th={th} />
      <div className="pointer-events-none absolute inset-0 table-grid opacity-40" aria-hidden />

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
              {th ? "ทุบกองการ์ด" : "Case break"}
            </h1>
            <p className="hidden truncate text-[11px] text-white/55 sm:block">
              {th ? "รวมการ์ดทั้งกอง เปิดออกมาเป็นการ์ดใบเดียว" : "Pile your cards in, one card comes out"}
            </p>
          </div>
        </div>
        <Badge className={config.casebreak_enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
          <span className={`h-1.5 w-1.5 rounded-full ${config.casebreak_enabled ? "bg-emerald-400" : "bg-white/35"}`} />
          {config.casebreak_enabled ? (th ? "เปิดเล่น" : "LIVE") : th ? "ปิดชั่วคราว" : "PAUSED"}
        </Badge>
      </div>

      <PlayModeToggle th={th} />

      <div className="relative mt-5 grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <Card className="p-3 lg:sticky lg:top-4 lg:self-start">
          {demo ? (
            <>
              <StakeAmountInput
                label={th ? "มูลค่ากองเดโม่ (พอยต์จำลอง)" : "Demo case value (pretend points)"}
                value={demoText}
                onChange={setDemoText}
                disabled={busy || phase !== "idle"}
                th={th}
                accent="#22d3ee"
                min={config.min_points}
                max={demoBalance}
              />
              <div className="mt-2 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[10px]">
                <span className="flex items-center gap-1.5 text-white/55">
                  <Percent className="h-3 w-3" /> {th ? "คาดว่าจะได้" : "Expected"}
                </span>
                <span className="font-mono text-xs font-bold tabular-nums text-cyan">
                  {fmt(Math.max(1, Math.floor((demoAmount * (100 - edge)) / 100)))}
                </span>
              </div>
              <ResultSummary result={resultMessage} className="mt-2 lg:hidden" />
              <Button className="mt-2 w-full" variant="gold" size="lg" loading={busy} disabled={!demoCanPlay} onClick={() => void demoPlay()}>
                <Box className="h-4 w-4" /> {th ? "ทุบกอง (เดโม่)" : "Break the case (demo)"}
              </Button>
              <p className="mt-2 text-[9.5px] leading-4 text-amber-200/60">
                {th ? "โหมดเดโม่: ใช้พอยต์จำลองแทนการ์ดจริง การ์ดที่เปิดได้เป็นตัวอย่าง ไม่เข้าคลัง" : "Demo: pretend points stand in for cards; the prize card is a sample and is not granted."}
              </p>
            </>
          ) : (
            <>
          <StakeBuilder
            userId={profile?.id ?? null}
            config={config}
            maxCards={config.casebreak_max_cards}
            value={stake}
            onChange={setStake}
            disabled={busy || phase !== "idle"}
            label={[th ? "มูลค่ากอง" : "Case value", "Case value"]}
            hint={[th ? `สูงสุด ${config.casebreak_max_cards} ใบ` : `max ${config.casebreak_max_cards} cards`, ""]}
            quickPick={config.casebreak_max_cards}
            allowMixed
            refreshSignal={refreshSignal}
          />
          <div className="mt-2 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[10px]">
            <span className="flex items-center gap-1.5 text-white/55">
              <Percent className="h-3 w-3" /> {th ? "คาดว่าจะได้" : "Expected"}
            </span>
            <span className="font-mono text-xs font-bold tabular-nums text-cyan">{fmt(expected)}</span>
          </div>
          <ResultSummary result={resultMessage} className="mt-2 lg:hidden" />
          <Button className="mt-2 w-full" variant="gold" size="lg" loading={busy} disabled={!canPlay} onClick={() => void play()}>
            <Box className="h-4 w-4" /> {th ? "ทุบกอง" : "Break the case"}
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

        <Card className="relative min-h-[26rem] overflow-hidden p-0">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,#22d3ee1f,transparent_65%)]" />

          {phase === "idle" && (
            <div className="relative flex h-full min-h-[26rem] flex-col items-center justify-center px-6 text-center">
              <div className="relative">
                <div className="absolute inset-0 rounded-3xl bg-cyan/20 blur-2xl" />
                <span className="absolute inset-0 animate-ping rounded-3xl border border-cyan/25" style={{ animationDuration: "2.6s" }} aria-hidden />
                <span className="absolute -inset-3 rounded-[1.7rem] border border-cyan/10" aria-hidden />
                <div className="float-soft relative flex h-24 w-24 items-center justify-center rounded-2xl border border-cyan/25 bg-[#0d1118] shadow-[0_18px_40px_-16px_rgba(34,211,238,0.45)]">
                  <Box className="h-10 w-10 text-cyan/70" />
                  <span className="absolute inset-x-2 top-1 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />
                  <span className="absolute inset-x-2 bottom-1 h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" />
                </div>
              </div>
              <h2 className="mt-5 font-display text-lg font-bold text-white/85">
                {th ? "ใส่การ์ดลงในกล่อง" : "Fill the case"}
              </h2>
              <p className="mt-1.5 max-w-sm text-xs leading-5 text-white/55">
                {th
                  ? "ยิ่งกองมีมูลค่าสูง การ์ดที่ออกมาก็ยิ่งมีค่า ระบบจ่ายคืนตาม RTP ที่ตั้งไว้"
                  : "The bigger the case, the bigger the card. Payout follows the configured RTP."}
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                {[
                  { label: th ? "การ์ดเข้า" : "cards in", value: `${stake.cards}` },
                  { label: "RTP", value: `${(100 - edge).toFixed(0)}%` },
                  { label: th ? "การ์ดออก" : "cards out", value: "1" },
                ].map((cell) => (
                  <div key={cell.label} className="rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2">
                    <div className="font-display text-sm font-bold tabular-nums text-white/80">{cell.value}</div>
                    <div className="text-[9px] uppercase tracking-wider text-white/55">{cell.label}</div>
                  </div>
                ))}
              </div>
              {/* CHANGED (Round 49): expected-return meter — stake in, expected value out */}
              <div className="mt-5 w-full max-w-sm">
                <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-wider text-white/45">
                  <span>{th ? "มูลค่ากอง" : "Case value"} {fmt(stake.stakeValue)}</span>
                  <span className="text-cyan">
                    {th ? "คาดหวัง" : "Expected"} {fmt(expected)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan to-gold transition-all duration-500"
                    style={{ width: `${Math.max(3, 100 - edge)}%` }}
                  />
                </div>
                <p className="mt-1 text-center text-[9px] text-white/40">
                  {th ? `ระบบจ่ายคืนเฉลี่ย ${100 - edge}% ของมูลค่ากอง` : `Pays back ${100 - edge}% of the case value on average`}
                </p>
              </div>
            </div>
          )}

          {phase !== "idle" && result && (
            <div className="relative flex h-full min-h-[26rem] flex-col items-center justify-center px-6 py-6">
              {(phase === "shaking" || phase === "bursting") && (
                <div
                  className={`relative flex h-28 w-28 items-center justify-center rounded-2xl border border-gold/30 bg-[#0d1118] ${
                    phase === "shaking" ? "crate-shake" : "crate-open"
                  }`}
                  style={{ boxShadow: "0 0 44px -8px rgba(245,194,75,0.5)" }}
                >
                  <Box className="h-12 w-12 text-gold/70" />
                  <span className="absolute inset-x-3 top-2 h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent" />
                  <span className="absolute inset-x-3 bottom-2 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" />
                  {phase === "bursting" && <span className="rip-burst absolute left-1/2 top-1/2 h-56 w-56" aria-hidden />}
                </div>
              )}
              {phase === "shaking" && (
                <p className="mt-5 text-xs font-medium text-gold/70">{th ? "กล่องกำลังสั่น…" : "The case is shaking…"}</p>
              )}

              {phase === "revealed" && (
                <div className="relative flex w-full flex-col items-center">
                  <ResultBanner won={resultMessage?.won ?? null} text={resultMessage?.text ?? ""} sub={resultMessage?.sub} />
                  <span
                    className="absolute left-1/2 top-24 h-52 w-52 -translate-x-1/2 rounded-full blur-3xl"
                    style={{ background: `${tierColor(result.card.tier)}2e` }}
                    aria-hidden
                  />
                  <span className="win-ring absolute left-1/2 top-28 h-44 w-44" aria-hidden />
                  {Array.from({ length: 12 }).map((_, i) => (
                    <span
                      key={i}
                      className="spark absolute left-1/2 top-28 h-1.5 w-1.5"
                      style={{
                        ["--dx" as string]: `${Math.cos((i / 12) * Math.PI * 2) * 130}px`,
                        ["--dy" as string]: `${Math.sin((i / 12) * Math.PI * 2) * 130}px`,
                        animationDelay: `${i * 22}ms`,
                      }}
                    />
                  ))}
                  <div className="crash-rise relative w-44">
                    <div
                      className="relative overflow-hidden rounded-xl border"
                      style={{ borderColor: `${tierColor(result.card.tier)}66` }}
                    >
                      <CardImage
                        src={result.card.image_small}
                        fallbackSrc={result.card.image_large}
                        alt={result.card.name}
                        className="rounded-none"
                        sizes="176px"
                      />
                      <span className="pointer-events-none absolute inset-0 reveal-sweep bg-gradient-to-r from-transparent via-white/50 to-transparent" />
                    </div>
                  </div>
                  <div className="mt-3 text-center">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: tierColor(result.card.tier) }}>
                      {tierName(result.card.tier, th)}
                    </div>
                    <div className="mt-0.5 font-display text-sm font-bold text-white">{result.card.name}</div>
                    <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[10px]">
                      <span className="text-white/55">{th ? "เข้า" : "in"} {fmt(result.stake_value)}</span>
                      <ArrowRight className="h-3 w-3 text-white/55" />
                      <span className="rounded-md chip-value px-2 py-0.5 font-bold tabular-nums">
                        {fmt(result.card.buyback_points)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <Button variant="ghost" size="sm" onClick={resetBoard}>
                      <Check className="h-3.5 w-3.5" /> {th ? "ทุบอีกกอง" : "Break another"}
                    </Button>
                    <Link
                      href="/account/vault"
                      className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/12 px-3 text-xs font-semibold text-white/70 transition hover:bg-white/5"
                    >
                      {th ? "ดูในคลัง" : "Open vault"} <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              )}

              {(phase === "shaking" || phase === "bursting") && result.cards_in > 0 && (
                <div className="mt-4 flex -space-x-2">
                  {Array.from({ length: Math.min(8, result.cards_in) }).map((_, i) => (
                    <span key={i} className="h-9 w-7 rounded border border-white/10 bg-white/[0.04]" />
                  ))}
                  {result.cards_in > 8 && <span className="ml-3 self-center text-[10px] text-white/55">+{result.cards_in - 8}</span>}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* what the last few breaks actually paid — without it the board has no memory */}
      <Card className="mt-4 p-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">
            {th ? "รอบล่าสุด" : "Recent rounds"}
          </span>
          <span className="text-[10px] tabular-nums text-white/55">{(demo ? demoRounds : history).length}</span>
        </div>
        {(demo ? demoRounds : history).length === 0 ? (
          <p className="mt-3 text-center text-[11px] text-white/55">
            {profile ? (th ? "ยังไม่มีประวัติ" : "No rounds yet") : th ? "เข้าสู่ระบบเพื่อเก็บประวัติ" : "Sign in to keep a history"}
          </p>
        ) : (
          <div className="scroll-slim mt-2 grid max-h-36 gap-1 overflow-y-auto overscroll-contain pr-0.5 sm:grid-cols-2 lg:grid-cols-4">
            {(demo ? demoRounds : history).map((row, index) => {
              const delta = Number(row.payout_value) - Number(row.stake_value);
              return (
                <div
                  key={`${row.created_at}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10px]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-cyan/70" />
                    <span className="truncate text-white/55">
                      {fmt(Number(row.stake_value))} → {fmt(Number(row.payout_value))}
                    </span>
                  </span>
                  <span className={`shrink-0 font-bold tabular-nums ${delta >= 0 ? "text-emerald-300" : "text-red-300/80"}`}>
                    {delta >= 0 ? "+" : ""}
                    {fmt(delta)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <p className="mt-4 flex items-center gap-1.5 text-[10px] leading-4 text-white/55">
        <ShieldQuestion className="h-3 w-3 shrink-0" />
        {th
          ? "เล่นได้เฉพาะผู้มีอายุ 18 ปีขึ้นไป · การ์ดที่ใส่ในกองจะถูกใช้ทันทีและเพิกถอนไม่ได้"
          : "18+ only · cards placed in a case are consumed and cannot be returned"}
      </p>
    </div>
  );
}
