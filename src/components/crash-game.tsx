"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Flame, Info, ShieldQuestion, TrendingUp } from "lucide-react";
import { DEFAULT_STAKE_CONFIG, ConfigWarning, type StakeConfig } from "@/components/stake-builder";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Input, Skeleton } from "@/components/ui";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";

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

  const [config, setConfig] = useState<StakeConfig>(DEFAULT_STAKE_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [warnedDefaults, setWarnedDefaults] = useState(false);
  const [wallet, setWallet] = useState<number | null>(null);
  const [pointsText, setPointsText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [round, setRound] = useState<CrashStart | null>(null);
  const [step, setStep] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [nextMultiplier, setNextMultiplier] = useState(1);
  const [cashed, setCashed] = useState<CrashCashout | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ created_at: string; won: boolean; stake_value: number; payout_value: number }[]>([]);
  const [peak, setPeak] = useState(1);
  const stepping = useRef(false);
  // reading the edge inside the interval callback must not restart the interval
  const edgeRef = useRef(3);
  const operationKey = useRef<string | null>(null);
  const timer = useRef<number | null>(null);

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  useDeferredEffect(() => {
    void Promise.all([
      supabase.rpc("tcg_games_public_config"),
      profile ? supabase.from("tcg_wallets").select("balance_points").eq("user_id", profile.id).maybeSingle() : Promise.resolve({ data: null }),
    ]).then(([cfg, walletRow]) => {
      if (cfg.data) setConfig({ ...DEFAULT_STAKE_CONFIG, ...(cfg.data as Partial<StakeConfig>) });
      const balance = (walletRow.data as { balance_points: number } | null)?.balance_points;
      setWallet(balance === undefined || balance === null ? null : Number(balance));
    })
      .catch(() => {
        // A failed read must not leave the board on skeletons forever: fall back to the
        // baked-in defaults and let the individual round calls report real problems.
        setWarnedDefaults(true);
      })
      .finally(() => {
        setConfigLoading(false);
      });
  }, [profile]);

  const loadHistory = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from("tcg_game_rounds")
      .select("created_at,won,stake_value,payout_value")
      .eq("game", "crash")
      .order("created_at", { ascending: false })
      .limit(8);
    setHistory((data as typeof history | null) ?? []);
  }, [profile]);

  useDeferredEffect(() => void loadHistory(), [loadHistory]);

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

  /** One server step. Returns the new status so the loop can stop. */
  const advance = useCallback(async (): Promise<"alive" | "busted" | "cashed" | "error"> => {
    if (!round || stepping.current) return "error";
    stepping.current = true;
    const { data, error } = await supabase.rpc("tcg_crash_step", { p_round_id: round.round_id });
    stepping.current = false;
    if (error) return "error";
    const payload = data as CrashStep;
    if (payload.status === "busted") {
      // the bust lands on the *next* multiplier, so show the round that killed it
      setMultiplier(payload.multiplier * (1 / (1 - edgeRef.current / 100)));
      setStep(payload.step);
      setPhase("busted");
      clearTimer();
      sfx.land(false);
      void loadHistory();
      return "busted";
    }
    setStep(payload.step);
    setMultiplier(payload.multiplier);
    setPeak((p) => Math.max(p, payload.multiplier));
    setNextMultiplier(payload.next_multiplier ?? payload.multiplier);
    sfx.tick();
    if (payload.step >= STEP_CAP) {
      // safety valve: no round should ever need this many steps
      clearTimer();
      return "alive";
    }
    return "alive";
  }, [loadHistory, round]);

  const cashOut = useCallback(async () => {
    if (!round || phase !== "running" || busy) return;
    clearTimer();
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_crash_cashout", { p_round_id: round.round_id });
    setBusy(false);
    if (error) {
      push(th ? "ถอนไม่สำเร็จ กรุณาลองใหม่" : "Cash-out failed, try again", "error");
      // the round may still be alive; let the server settle it on the next start
      setPhase("busted");
      return;
    }
    const payload = data as CrashCashout;
    setCashed(payload);
    setStep(payload.step);
    setMultiplier(payload.multiplier);
    setPhase("cashed");
    sfx.coin();
    void refresh();
    void loadHistory();
    if (typeof payload.balance === "number") setWallet(payload.balance);
  }, [busy, loadHistory, phase, push, refresh, round, th]);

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
    setRound(payload);
    setStep(0);
    setMultiplier(1);
    setPeak(1);
    setNextMultiplier(Number(payload.next_multiplier ?? 1));
    setCashed(null);
    setPhase("running");
    setWallet((w) => (w === null ? w : w - points));
    sfx.open();
    clearTimer();
    timer.current = window.setInterval(() => void advance(), STEP_MS);
  };

  // the loop lives on a ref-backed interval; make sure it stops with the phase
  useEffect(() => {
    if (phase !== "running") clearTimer();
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
              straight climb at a constant house edge. The last point is the live one. */}
          <svg
            className="pointer-events-none absolute inset-x-4 bottom-28 top-6 w-[calc(100%-2rem)]"
            viewBox="0 0 100 60"
            preserveAspectRatio="none"
            aria-hidden
          >
            <defs>
              <linearGradient id="crash-fill" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor={phase === "busted" ? "#ef4444" : "#22d3ee"} stopOpacity="0.02" />
                <stop offset="100%" stopColor={phase === "busted" ? "#ef4444" : "#22d3ee"} stopOpacity="0.28" />
              </linearGradient>
            </defs>
            {[15, 30, 45].map((y) => (
              <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="#ffffff" strokeOpacity="0.05" strokeWidth="0.3" />
            ))}
            {(() => {
              const max = Math.max(2, config.crash_max_multiplier);
              const shown = Math.max(step, 1);
              const x = Math.min(100, (step / Math.max(12, shown)) * 100);
              const lift = (value: number) => Math.max(2, Math.min(58, (Math.log(value) / Math.log(max)) * 58));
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
                    strokeWidth="0.8"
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
                      <Button variant="ghost" size="sm" onClick={() => { setPhase("idle"); setRound(null); setStep(0); setMultiplier(1); }}>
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
                      <Button variant="gold" size="sm" onClick={() => { setPhase("idle"); setRound(null); setStep(0); setMultiplier(1); setCashed(null); }}>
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
