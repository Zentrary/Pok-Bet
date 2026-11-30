"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Flame, Info, ShieldQuestion, TrendingUp } from "lucide-react";
import { ConfigWarning } from "@/components/stake-builder";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Input, Skeleton } from "@/components/ui";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";

/**
 * Crash.
 *
 * The multiplier climbs one step every `STEP_MS`; the player presses cash out before it busts.
 * Each step is one server call, because the survival of every step is decided and signed by the
 * database — the client only draws the result. Auto-step keeps going even if the tab is
 * backgrounded (the timer is only the *display* clock; the steps queue up server-side), and a
 * dropped connection is resolved on the next visit by `tcg_crash_start` (which closes any round
 * left alive).
 *
 * Points only: Crash takes a points stake, but a player with no points is pointed at the exchange
 * rather than at a dead end.
 */

const STEP_MS = 1100;
const STEP_CAP = 400;

type CrashStart = {
  ok: boolean;
  round_id: string;
  stake_value: number;
  max_step: number;
  step: number;
  status: "alive" | "busted" | "cashed";
  multiplier: number | null;
  next_multiplier?: number;
  balance?: number;
  replayed?: boolean;
};

type CrashStep = {
  ok: boolean;
  status: "alive" | "busted" | "cashed";
  step: number;
  multiplier: number;
  payout_value: number;
  next_multiplier?: number;
};

type CrashCashout = {
  ok: boolean;
  status: "cashed";
  step: number;
  multiplier: number;
  stake_value: number;
  payout_points: number;
  balance: number;
};

type Phase = "idle" | "running" | "busted" | "cashed";

export function CrashGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();

  const { config, loading: configLoading, usingDefaults: warnedDefaults } = useGameConfig();
  const { rows: history, reload: reloadHistory } = useRoundHistory("crash", profile?.id ?? null);
  const [wallet, setWallet] = useState<number | null>(null);
  // CHANGED (suggestion 3): a round left alive from a previous visit. Starting a new round
  // forfeits it server-side, so surface it and offer a cash-out instead of a silent loss.
  const [stale, setStale] = useState<{ round_id: string; survives_to: number; edge_percent: number; stake_value: number } | null>(null);
  const [staleBusy, setStaleBusy] = useState(false);
  const [pointsText, setPointsText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [round, setRound] = useState<CrashStart | null>(null);
  const [step, setStep] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [nextMultiplier, setNextMultiplier] = useState(1);
  const [cashed, setCashed] = useState<CrashCashout | null>(null);
  const [busy, setBusy] = useState(false);
  const [peak, setPeak] = useState(1);
  const stepping = useRef(false);
  // reading the edge inside the interval callback must not restart the interval
  const edgeRef = useRef(3);
  // The tick loop used to call a `useCallback` captured before the round existed, so `advance`
  // always saw `round === null` and returned "error" — the multiplier never moved and only
  // cash-out (a different callback) ever worked. The loop now reads the round from refs.
  const roundRef = useRef<{ round_id: string } | null>(null);
  const aliveRef = useRef(false);
  // "take me out at x" — the server still decides each step, the client just presses cash-out
  const [autoCashAt, setAutoCashAt] = useState<number | null>(null);
  const autoCashRef = useRef<number | null>(null);
  const operationKey = useRef<string | null>(null);
  const timer = useRef<number | null>(null);

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  useDeferredEffect(() => {
    if (!profile) {
      setWallet(null);
      return;
    }
    void supabase
      .from("tcg_wallets")
      .select("balance_points")
      .eq("user_id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        const balance = (data as { balance_points: number } | null)?.balance_points;
        setWallet(balance === undefined || balance === null ? null : Number(balance));
      });
  }, [profile]);

  // CHANGED (suggestion 3): look for a live round left over from a previous visit. death_step is
  // not selected (and not readable) — only the public-safe columns needed to show the cash-out.
  useDeferredEffect(() => {
    if (!profile) {
      setStale(null);
      return;
    }
    void supabase
      .from("tcg_crash_rounds")
      .select("id,survives_to,edge_percent,stake_value")
      .eq("user_id", profile.id)
      .eq("status", "alive")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) {
          setStale(null);
          return;
        }
        const d = data as { id: string; survives_to: number; edge_percent: number; stake_value: number };
        setStale({ round_id: d.id, survives_to: Number(d.survives_to), edge_percent: Number(d.edge_percent), stake_value: Number(d.stake_value) });
      });
  }, [profile]);

  const cashStale = async () => {
    if (!stale || staleBusy) return;
    setStaleBusy(true);
    const { data, error } = await supabase.rpc("tcg_crash_cashout", { p_round_id: stale.round_id });
    setStaleBusy(false);
    if (error) {
      if (error.message.includes("NOTHING_TO_CASH")) {
        push(th ? "รอบนี้ยังไม่มีตัวคูณ — เริ่มรอบใหม่จะทิ้งรอบนี้" : "No multiplier yet — starting a new round forfeits this one", "error");
      } else {
        push(th ? "ถอนรอบค้างไม่สำเร็จ" : "Could not cash out the unfinished round", "error");
      }
      return;
    }
    const payload = data as CrashCashout;
    push(th ? `ถอนรอบค้าง +${fmt(payload.payout_points)} พอยต์` : `Cashed unfinished round +${fmt(payload.payout_points)} pts`, "success");
    if (typeof payload.balance === "number") setWallet(payload.balance);
    setStale(null);
    void refresh();
    void reloadHistory();
  };

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const stakeValue = points;
  // the server pays floor(stake × multiplier); mirror its rounding rather than the display string
  const potential = Math.floor(Math.round(stakeValue * multiplier * 10000) / 10000);
  const edge = Number(config.crash_edge_percent || 3);
  useEffect(() => {
    edgeRef.current = edge;
  }, [edge]);
  const maxStake = Number(config.crash_max_stake || 20000);
  const tooSmall = points > 0 && points < config.min_points;
  const tooBig = points > Math.min(maxStake, wallet ?? maxStake);
  const canStart =
    Boolean(profile) &&
    config.crash_enabled &&
    !configLoading &&
    !busy &&
    phase !== "running" &&
    points >= config.min_points &&
    points <= maxStake &&
    (wallet === null || points <= wallet);

  const cashOut = useCallback(async () => {
    const current = roundRef.current;
    if (!current || !aliveRef.current || busy) return;
    clearTimer();
    aliveRef.current = false;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_crash_cashout", { p_round_id: current.round_id });
    setBusy(false);
    if (error) {
      push(th ? "ถอนไม่สำเร็จ กรุณาลองใหม่" : "Cash-out failed, try again", "error");
      // the round may still be alive; let the server settle it on the next start
      setPhase("busted");
      return;
    }
    const payload = data as CrashCashout;
    setCashed(payload);
    setStep(Number(payload.step) || 0);
    setMultiplier(Number(payload.multiplier) || 1);
    setPhase("cashed");
    sfx.coin();
    void refresh();
    void reloadHistory();
    if (typeof payload.balance === "number") setWallet(payload.balance);
  }, [busy, push, refresh, reloadHistory, th]);


  /** One server step. Returns the new status so the loop can stop. */
  const advance = useCallback(async (): Promise<"alive" | "busted" | "cashed" | "error"> => {
    const current = roundRef.current;
    if (!current || !aliveRef.current) return "error";
    if (stepping.current) return "alive";
    stepping.current = true;
    const { data, error } = await supabase.rpc("tcg_crash_step", { p_round_id: current.round_id });
    stepping.current = false;
    if (error) {
      // A dropped step means the client no longer knows the truth. Stop the ladder and let the
      // player press cash-out, which asks the server to settle whatever state the round is in.
      clearTimer();
      push(th ? "สัญญาณขาด — กดถอนเพื่อปิดรอบ" : "Connection lost — press cash out to settle", "error");
      return "error";
    }
    const payload = data as CrashStep;
    if (payload.status === "busted") {
      aliveRef.current = false;
      setMultiplier(Number(payload.multiplier) || 1);
      setStep(Number(payload.step) || 0);
      // peak is a multiplier, not a step index — this used to store the step count and print
      // nonsense like "peak ×24.00"
      setPeak((p) => Math.max(p, payload.multiplier));
      setPhase("busted");
      clearTimer();
      sfx.land(false);
      void reloadHistory();
      return "busted";
    }
    if (payload.status === "cashed") {
      // the round was settled elsewhere (another tab, or the auto-cash-out below)
      aliveRef.current = false;
      clearTimer();
      return "cashed";
    }
    setStep(Number(payload.step) || 0);
    setMultiplier(Number(payload.multiplier) || 1);
    setPeak((p) => Math.max(p, payload.multiplier));
    setNextMultiplier(payload.next_multiplier ?? payload.multiplier);
    sfx.tick();
    // auto cash-out: the interval fires this again next tick, so a reachable target settles
    const target = autoCashRef.current;
    if (target !== null && payload.multiplier >= target) {
      void cashOut();
      return "cashed";
    }
    if (payload.step >= STEP_CAP) clearTimer();
    return "alive";
  }, [cashOut, push, reloadHistory, th]);

  useEffect(() => {
    autoCashRef.current = autoCashAt;
  }, [autoCashAt]);

  const start = async () => {
    if (!canStart) return;
    const confirmed = await confirm({
      title: th ? "เริ่มรอบ Crash" : "Start a crash round",
      body: th
        ? `วางเดิมพัน ${fmt(points)} พอยต์ · แตะถอนก่อนตัวคูณแตก`
        : `Stake ${fmt(points)} points · cash out before it busts`,
      details: [
        { label: th ? "เดิมพัน" : "Stake", from: fmt(points), to: "" },
        { label: th ? "ตัวคูณสูงสุด" : "Max multiplier", from: `x${config.crash_max_multiplier}`, to: "" },
      ],
      confirmText: th ? "เริ่ม" : "Start",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_crash_start", {
      p_vault_ids: [],
      p_points: points,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      operationKey.current = null;
      const m = error.message;
      if (m.includes("AGE_RESTRICTED")) push(th ? "ต้องยืนยันอายุ 18+ ก่อนเล่น" : "Confirm you are 18+ first", "error");
      else if (m.includes("INSUFFICIENT_POINTS")) push(th ? "พอยต์ไม่พอ" : "Not enough points", "error");
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานรอบต่อวันแล้ว" : "Daily round limit reached", "error");
      else if (m.includes("STAKE_ABOVE_MAX")) push(th ? "เดิมพันเกินเพดาน" : "Stake above the limit", "error");
      else if (m.includes("GAME_DISABLED")) push(th ? "เกมปิดชั่วคราว" : "Game is disabled", "error");
      else push(th ? "เริ่มรอบไม่สำเร็จ กรุณาลองใหม่" : "The round could not start", "error");
      return;
    }

    const payload = data as CrashStart;
    operationKey.current = null;
    setStale(null); // CHANGED: the server just forfeited any previous live round
    setRound(payload);
    roundRef.current = { round_id: payload.round_id };
    aliveRef.current = true;
    setStep(0);
    setMultiplier(1);
    setPeak(1);
    setNextMultiplier(Number(payload.next_multiplier ?? 1));
    setCashed(null);
    setAutoCashAt(null);
    setPhase("running");
    setWallet((w) => (w === null ? w : w - points));
    sfx.open();
    clearTimer();
    // A timeout chain, not an interval: a slow round trip must never let two steps overlap
    // (the old 1100 ms interval could fire a second step while the first was still in flight).
    const tick = () => {
      timer.current = null;
      void advance().then((status) => {
        if (status === "alive" && aliveRef.current) {
          timer.current = window.setTimeout(tick, STEP_MS);
        }
      });
    };
    timer.current = window.setTimeout(tick, STEP_MS);
  };

  // the loop lives on a ref-backed timer; make sure it stops with the phase
  useEffect(() => {
    if (phase !== "running") {
      clearTimer();
      aliveRef.current = false;
    }
  }, [phase]);

  if (authLoading || configLoading) {
    return (
      <div className="mx-auto w-full px-3 py-4 sm:px-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="mt-6 h-[26rem]" />
      </div>
    );
  }

  const progress = Math.min(100, (step / Math.max(1, round?.max_step ?? 100)) * 100);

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
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">Crash</h1>
            <p className="hidden truncate text-[11px] text-white/55 sm:block">
              {th ? "ตัวคูณวิ่งขึ้นทุกวินาที — ถอนให้ทันก่อนแตก" : "The multiplier climbs every second — cash out in time"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {wallet !== null && (
            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] tabular-nums text-white/55">
              {th ? "มี" : "have"} <span className="font-bold text-gold">{fmt(wallet)}</span>
            </span>
          )}
          <Badge className={config.crash_enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
            <span className={`h-1.5 w-1.5 rounded-full ${config.crash_enabled ? "bg-emerald-400" : "bg-white/35"}`} />
            {config.crash_enabled ? (th ? "เปิดเล่น" : "LIVE") : th ? "ปิดชั่วคราว" : "PAUSED"}
          </Badge>
        </div>
      </div>

      {/* CHANGED (suggestion 3): unfinished-round banner — cash out before a new round forfeits it */}
      {stale && phase === "idle" && (
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5">
          <div className="text-[11px] leading-4 text-amber-100/85">
            {th ? "มีรอบค้างอยู่" : "Unfinished round"} ×{Math.pow(1 / (1 - stale.edge_percent / 100), stale.survives_to).toFixed(2)}
            {" · "}{th ? "เดิมพัน" : "stake"} {fmt(stale.stake_value)}
            <span className="block text-[10px] text-amber-200/60">
              {th ? "เริ่มรอบใหม่จะทิ้งรอบนี้ — ถอนก่อนถ้ายังอยากได้" : "A new round forfeits this one — cash out first if you want it"}
            </span>
          </div>
          <Button variant="gold" size="sm" loading={staleBusy} onClick={() => void cashStale()}>
            {th ? "ถอนทันที" : "Cash out now"}
          </Button>
        </div>
      )}

      <div className="relative mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
        {/* ── the climb ─────────────────────────────────────────────────── */}
        <Card className="relative min-h-[24rem] overflow-hidden p-0">
          <div
            className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
              phase === "running" ? "opacity-100" : "opacity-40"
            }`}
            style={{
              background:
                phase === "busted"
                  ? "radial-gradient(circle at 50% 70%, #ef444433, transparent 65%)"
                  : "radial-gradient(circle at 50% 70%, #22d3ee22, transparent 65%)",
            }}
          />

          {/* A real chart, not a decorative arc: x = step, y = log(multiplier), so the curve is a
              straight climb at a constant house edge. The last point is the live one.
              Hidden while idle: an empty plot with grid lines across it just reads as a glitch. */}
          {phase !== "idle" && (
          /* The wrapper owns the geometry. Given a width but no height, an <svg> takes its
             height from the viewBox ratio (100:60) and grows far past the card, where
             overflow-hidden clips the curve away — the plot then looks empty. */
          <div className="pointer-events-none absolute inset-x-4 bottom-28 top-6">
          <svg
            className="h-full w-full"
            viewBox="0 0 100 60"
            preserveAspectRatio="none"
            aria-hidden
          >
            <defs>
              <linearGradient id="crash-fill" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor={phase === "busted" ? "#ef4444" : "#22d3ee"} stopOpacity="0.14" />
                <stop offset="100%" stopColor={phase === "busted" ? "#ef4444" : "#22d3ee"} stopOpacity="0.42" />
              </linearGradient>
            </defs>
            {[15, 30, 45].map((y) => (
              <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="#ffffff" strokeOpacity="0.05" strokeWidth="0.3" />
            ))}
            {(() => {
              // A fixed 24-step window: the point walks left→right over the first 24 steps and
              // then pins to the right edge, so the line always reads as a climb instead of
              // jumping back and forth as the step count grows.
              const x = Math.min(100, (step / 24) * 100);
              // Scale y to a ceiling just above the live multiplier rather than to the ×25 cap.
              // Against the cap, every early round is a flat line pinned to the floor; here the
              // curve always occupies the plot and visibly bends as the round heats up.
              const ceiling = Math.max(1.35, multiplier * 1.15);
              const lift = (value: number) => {
                const share = Math.max(0, Math.min(1, (value - 1) / (ceiling - 1)));
                return 2 + Math.pow(share, 0.8) * 54;
              };
              const y = 60 - lift(multiplier);
              return (
                <>
                  <path
                    d={`M 0 60 L ${Math.max(0, x * 0.55)} ${60 - lift(1) * 0.55} L ${x} ${y} L ${x} 60 Z`}
                    fill="url(#crash-fill)"
                  />
                  <path
                    d={`M 0 60 L ${Math.max(0, x * 0.55)} ${60 - lift(1) * 0.55} L ${x} ${y}`}
                    fill="none"
                    stroke={phase === "busted" ? "#f87171" : "#22d3ee"}
                    strokeWidth="2.5"
                    // non-scaling: the plot is stretched by preserveAspectRatio="none", which
                    // would otherwise squash the line back down to a hairline
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx={x} cy={y} r="1.6" fill={phase === "busted" ? "#f87171" : "#67e8f9"}>
                    {phase === "running" && <animate attributeName="r" values="1.4;2.2;1.4" dur="1.1s" repeatCount="indefinite" />}
                  </circle>
                </>
              );
            })()}
          </svg>
          </div>
          )}

          <div className="relative flex h-full min-h-[24rem] flex-col items-center justify-center px-6 text-center">
            {phase === "idle" && (
              <>
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-cyan/20 blur-2xl" />
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-cyan/25 bg-[#0d1118]">
                    <TrendingUp className="h-9 w-9 text-cyan/80" />
                  </div>
                </div>
                <h2 className="mt-5 font-display text-lg font-bold text-white/85">
                  {th ? "วางพอยต์ แล้วกดถอนให้ทัน" : "Stake points, cash out in time"}
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-5 text-white/55">
                  {th
                    ? `ตัวคูณเพิ่มขึ้นทีละขั้น แตะถอนเมื่อไรก็ได้ที่ต้องการ ถ้าแตกก่อนจะเสียเดิมพันทั้งหมด`
                    : `The multiplier steps up. Cash out whenever you want; if it busts first, the stake is gone.`}
                </p>
                <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: th ? "ต่อขั้น" : "per step", value: `x${(1 / (1 - edge / 100)).toFixed(3)}` },
                    { label: th ? "สูงสุด" : "max", value: `x${config.crash_max_multiplier}` },
                    { label: th ? "เพดานเดิมพัน" : "stake cap", value: fmt(maxStake) },
                  ].map((cell) => (
                    <div key={cell.label} className="rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2">
                      <div className="font-display text-sm font-bold tabular-nums text-white/80">{cell.value}</div>
                      <div className="text-[9px] uppercase tracking-wider text-white/55">{cell.label}</div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {phase !== "idle" && (
              <>
                <div
                  className={`font-display text-6xl font-black tabular-nums transition-colors duration-300 sm:text-7xl ${
                    phase === "busted" ? "text-red-400" : phase === "cashed" ? "text-emerald-300" : "text-cyan"
                  } ${phase === "busted" ? "crash-bust" : ""} ${phase === "running" ? "crash-live rounded-2xl px-4" : ""}`}
                >
                  ×{multiplier.toFixed(2)}
                </div>

                {phase === "running" && (
                  <>
                    <div className="mt-4 w-full max-w-xs">
                      <div className="h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full bg-gradient-to-r from-cyan to-violet transition-all duration-500" style={{ width: `${progress}%` }} />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[9.5px] tabular-nums text-white/55">
                        <span>{th ? "ขั้น" : "step"} {step}</span>
                        <span>{th ? "ถัดไป" : "next"} ×{nextMultiplier.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="mt-4 w-full max-w-xs rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] px-3 py-2">
                      <div className="text-[9px] uppercase tracking-wider text-emerald-200/50">
                        {th ? "ถอนตอนนี้ได้" : "cash out now"}
                      </div>
                      <div className="font-display text-xl font-extrabold tabular-nums text-emerald-300">
                        {fmt(potential)}
                      </div>
                    </div>
                  </>
                )}

                {phase === "busted" && (
                  <div className="mt-4">
                    <p className="font-display text-base font-bold text-red-300">
                      {th ? "แตกที่" : "Busted at"} ×{multiplier.toFixed(2)}
                    </p>
                    <p className="mt-1 text-xs text-white/55">
                      {th ? "เสียเดิมพัน" : "Stake lost"} {fmt(round?.stake_value ?? 0)} {th ? "พอยต์" : "pts"}
                    </p>
                    <div className="mt-4 flex justify-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => { setPhase("idle"); setRound(null); roundRef.current = null; setStep(0); setMultiplier(1); }}>
                        {th ? "เล่นใหม่" : "Play again"}
                      </Button>
                    </div>
                  </div>
                )}

                {phase === "cashed" && cashed && (
                  <div className="mt-4">
                    <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-300/80">
                      <Flame className="h-3 w-3" /> {th ? "ถอนสำเร็จ" : "Cashed out"}
                    </p>
                    <div className="mt-2 font-display text-2xl font-extrabold tabular-nums text-emerald-300">
                      +{fmt(cashed.payout_points)} {th ? "พอยต์" : "pts"}
                    </div>
                    <p className="mt-1 text-[10px] text-white/55">
                      {th ? "จาก" : "from"} {fmt(cashed.stake_value)} × {cashed.multiplier.toFixed(2)}
                      {peak > cashed.multiplier && (
                        <span className="ml-2 text-white/55">({th ? "สูงสุดที่ไปถึง" : "peak"} ×{peak.toFixed(2)})</span>
                      )}
                    </p>
                    <div className="mt-4 flex justify-center gap-2">
                      <Button variant="gold" size="sm" onClick={() => { setPhase("idle"); setRound(null); roundRef.current = null; setStep(0); setMultiplier(1); setCashed(null); }}>
                        {th ? "เล่นอีกครั้ง" : "Play again"}
                      </Button>
                      <Link
                        href="/games/exchange"
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/12 px-3 text-xs font-semibold text-white/70 transition hover:bg-white/5"
                      >
                        {th ? "แลกเป็นการ์ด" : "Exchange"}
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Card>

        {/* ── bet panel ─────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3">
          <Card className="p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
                {th ? "เดิมพัน" : "Stake"}
              </span>
              {wallet !== null && (
                <button
                  type="button"
                  onClick={() => setPointsText(String(Math.min(wallet, maxStake)))}
                  className="text-[10px] font-semibold text-cyan/70 underline decoration-cyan/30 underline-offset-2"
                >
                  MAX
                </button>
              )}
            </div>
            <Input
              className="h-11 text-center font-display text-lg font-bold tabular-nums"
              inputMode="numeric"
              disabled={phase === "running" || busy}
              value={pointsText}
              onChange={(e) => setPointsText(e.target.value.replace(/[^0-9]/g, ""))}
              placeholder={String(config.min_points)}
            />
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {[100, 500, 1000, 5000].map((amount) => (
                <button
                  key={amount}
                  type="button"
                  disabled={phase === "running" || busy}
                  onClick={() => setPointsText(String(points + amount))}
                  className="h-8 rounded-lg border border-white/10 bg-white/[0.03] text-[10px] font-semibold tabular-nums text-white/55 transition hover:border-cyan/40 hover:text-cyan disabled:opacity-40"
                >
                  +{amount >= 1000 ? `${amount / 1000}k` : amount}
                </button>
              ))}
            </div>
            <div className="mt-2">
              <div className="mb-1 flex items-center justify-between text-[10px]">
                <span className="flex items-center gap-1 text-white/55">
                  <Info className="h-2.5 w-2.5" /> {th ? "ถอนอัตโนมัติที่" : "Auto cash-out at"}
                </span>
                {autoCashAt !== null && (
                  <button
                    type="button"
                    onClick={() => setAutoCashAt(null)}
                    className="text-white/55 underline decoration-white/20 underline-offset-2 hover:text-white"
                  >
                    {th ? "ปิด" : "off"}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[1.2, 1.5, 2, 3].map((at) => (
                  <button
                    key={at}
                    type="button"
                    disabled={phase === "running" || busy || at > Number(config.crash_max_multiplier || 25)}
                    aria-pressed={autoCashAt === at}
                    onClick={() => setAutoCashAt(autoCashAt === at ? null : at)}
                    className={`h-8 rounded-lg border text-[10px] font-semibold tabular-nums transition disabled:opacity-30 ${
                      autoCashAt === at
                        ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-300"
                        : "border-white/10 bg-white/[0.03] text-white/55 hover:border-emerald-400/40 hover:text-emerald-300"
                    }`}
                  >
                    ×{at}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[9px] leading-3 text-white/55">
                {autoCashAt === null
                  ? th
                    ? "กดถอนเองเมื่อไหร่ก็ได้ — ใช้ปุ่มนี้ถ้าไม่ทัน"
                    : "Press cash out yourself any time — use these if you cannot watch it"
                  : th
                    ? `จะถอนให้เองที่ ×${autoCashAt.toFixed(2)} ถ้าตัวคูณไปถึงก่อนแตก`
                    : `Cashes out at ×${autoCashAt.toFixed(2)} if it gets there before the bust`}
              </p>
            </div>
            {(tooSmall || tooBig) && (
              <p className="mt-1.5 text-[10px] text-amber-200/80">
                {tooSmall
                  ? th ? `ขั้นต่ำ ${config.min_points} พอยต์` : `Minimum ${config.min_points} points`
                  : th ? `สูงสุด ${fmt(Math.min(maxStake, wallet ?? maxStake))}` : `Maximum ${fmt(Math.min(maxStake, wallet ?? maxStake))}`}
              </p>
            )}

            {phase === "running" ? (
              <Button className="mt-2 w-full" variant="gold" size="lg" loading={busy} onClick={() => void cashOut()}>
                {th ? "ถอน" : "Cash out"} <span className="font-mono">×{multiplier.toFixed(2)}</span>
              </Button>
            ) : (
              <Button className="mt-2 w-full" variant="primary" size="lg" loading={busy} disabled={!canStart} onClick={() => void start()}>
                <TrendingUp className="h-4 w-4" /> {th ? "เริ่มรอบ" : "Start round"}
              </Button>
            )}
            {!profile && (
              <Link
                href="/login"
                className="mt-2 flex h-10 items-center justify-center rounded-[10px] border border-white/12 text-xs font-semibold text-white/70 transition hover:bg-white/5"
              >
                {th ? "เข้าสู่ระบบเพื่อเล่น" : "Sign in to play"}
              </Link>
            )}
            {profile && wallet !== null && wallet < config.min_points && (
              <div className="mt-2 rounded-lg border border-amber-300/20 bg-amber-300/[0.05] p-2 text-[10px] leading-4 text-amber-100/75">
                {th ? "พอยต์ไม่พอ — แลกการ์ดเป็นพอยต์ได้" : "Not enough points — exchange cards for points"}
                <Link href="/games/exchange" className="ml-1 font-semibold underline underline-offset-2">
                  {th ? "ไปแลก" : "Exchange"}
                </Link>
              </div>
            )}
          </Card>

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
                    className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10px] tabular-nums"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${row.won ? "bg-emerald-400" : "bg-red-400/70"}`} />
                      <span className="text-white/55">{fmt(row.stake_value)}</span>
                    </span>
                    <span className={row.won ? "font-bold text-emerald-300" : "text-red-300/70"}>
                      {row.won ? `+${fmt(row.payout_value - row.stake_value)}` : `-${fmt(row.stake_value)}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="flex items-start gap-1.5 rounded-lg border border-cyan/15 bg-cyan/[0.04] px-2.5 py-2 text-[10px] leading-4 text-cyan-100/60">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            {th
              ? `โอกาสรอดแต่ละขั้น ${(100 - edge).toFixed(0)}% — ยิ่งขึ้นสูง ยิ่งเสี่ยงแตก`
              : `Each step survives ${(100 - edge).toFixed(0)}% of the time — higher means riskier`}
          </div>

          <p className="flex items-center gap-1.5 text-[10px] leading-4 text-white/55">
            <ShieldQuestion className="h-3 w-3 shrink-0" />
            {th ? "เล่นได้เฉพาะผู้มีอายุ 18 ปีขึ้นไป" : "18+ only"}
          </p>
        </div>
      </div>
    </div>
  );
}
