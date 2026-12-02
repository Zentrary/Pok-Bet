"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Flame, Hand, Info, ShieldQuestion, TrendingUp, Zap } from "lucide-react";
import { ConfigWarning } from "@/components/stake-builder";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";
import { cashOutEstimate, chartX, chartY, CRASH_STEP_MS, displayFromMultiplier } from "@/lib/crash-display";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";

/**
 * Crash.
 *
 * The multiplier climbs the exponential curve (1/s)^(steps/10), one step every `STEP_MS` of
 * real time. The bust step is drawn and committed by the server at round start — with
 * probability = edge it is 0, so the round busts on entry (that is where the house edge
 * lives; RTP = 1 - edge). The client animates the curve continuously from the server's
 * start timestamp and polls `tcg_crash_step` only as the bust oracle; cash-out is settled
 * by the server against its own clock, so a slow connection can neither slow the climb
 * nor stretch a cash-out. A dropped connection is resolved on the next visit by
 * `tcg_crash_start` (which closes any round left alive).
 *
 * Points only: Crash takes a points stake, but a player with no points is pointed at the vault
 * (sell cards for points) rather than at a dead end.
 */

// CHANGED (Round 48): rounds are clock-driven (migration 20261130001200) — one step every
// STEP_MS of server time, animated continuously; POLL_MS is only the bust-oracle cadence.
const STEP_MS = CRASH_STEP_MS;
const POLL_MS = 400;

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
  // CHANGED (Round 48): server clock sync for the continuous display
  started_at_ms?: number;
  server_now_ms?: number;
  step_ms?: number;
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
  // CHANGED (Round 48): a cash-out that lands after the bust comes back as a bust settle
  status: "cashed" | "busted";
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

  const { config, loading: configLoading, usingDefaults: warnedDefaults } = useGameConfig();
  const { rows: history, reload: reloadHistory } = useRoundHistory("crash", profile?.id ?? null);
  // CHANGED (Round 50): demo mode — simulated locally against the pretend wallet
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const demoSpend = demoWallet.spend;
  const demoGain = demoWallet.gain;
  const demoBalance = demoWallet.balance;
  const roundDemoRef = useRef(false);
  const demoDeathRef = useRef(1);
  const demoStakeRef = useRef(0);
  const [demoRounds, setDemoRounds] = useState<
    { created_at: string; won: boolean; stake_value: number; payout_value: number; detail: { multiplier: number } }[]
  >([]);
  const [wallet, setWallet] = useState<number | null>(null);
  // CHANGED (suggestion 3): a round left alive from a previous visit. Starting a new round
  // forfeits it server-side, so surface it and offer a cash-out instead of a silent loss.
  const [stale, setStale] = useState<{ round_id: string; survives_to: number; edge_percent: number; stake_value: number } | null>(null);
  const [staleBusy, setStaleBusy] = useState(false);
  const [pointsText, setPointsText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [round, setRound] = useState<CrashStart | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [nextMultiplier, setNextMultiplier] = useState(1);
  const [cashed, setCashed] = useState<CrashCashout | null>(null);
  const [busy, setBusy] = useState(false);
  const [peak, setPeak] = useState(1);
  // CHANGED: the displayed multiplier is animated between server steps, so the number and the
  // curve flow continuously instead of jumping once a second. Server values stay the truth;
  // this is purely the display interpolation between the last two of them.
  const [shownMult, setShownMult] = useState(1);
  // CHANGED (Round 48): the display clock. t0 is the round's start on the SERVER clock;
  // offset converts Date.now() to that clock, so the curve is identical on every device.
  const clockRef = useRef({ t0: 0, offset: 0 });
  const maxStepRef = useRef(1056);
  const capRef = useRef(25);
  const cashingRef = useRef(false);
  const tickStepRef = useRef(0);
  const shownRef = useRef(1);
  // sampled { t: seconds since round start, d: displayed multiplier } points for the chart.
  // The animator accumulates into the ref buffer and mirrors it to state for rendering
  // (refs may not be read during render).
  const chartBufRef = useRef<{ t: number; d: number }[]>([]);
  const [chartPts, setChartPts] = useState<{ t: number; d: number }[]>([]);
  const rafRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const pollTimer = useRef<number | null>(null);
  // reading the edge inside the interval callback must not restart the interval
  const edgeRef = useRef(3);
  // Loops and callbacks read the live round from refs, never from a captured render —
  // a stale closure once froze the old step loop on `round === null` for a whole round.
  const roundRef = useRef<{ round_id: string } | null>(null);
  const aliveRef = useRef(false);
  // "take me out at x" — the server still decides each step, the client just presses cash-out
  const [autoCashAt, setAutoCashAt] = useState<number | null>(null);
  // CHANGED (Round 49): bet-panel tab (Manual / Auto), BC.Game style
  const [panelTab, setPanelTab] = useState<"manual" | "auto">("manual");
  const autoCashRef = useRef<number | null>(null);
  const operationKey = useRef<string | null>(null);

  const clearPoll = () => {
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  };

  useEffect(() => () => clearPoll(), []);

  // CHANGED (Round 48): clock helpers — the multiplier is a pure function of server time.
  const serverNow = () => Date.now() + clockRef.current.offset;
  const elapsedStepsFloat = () =>
    Math.max(0, Math.min(maxStepRef.current, (serverNow() - clockRef.current.t0) / STEP_MS));
  const multAt = (stepsFloat: number) =>
    Math.min(capRef.current, Math.pow(1 / (1 - edgeRef.current / 100), stepsFloat / 10));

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
    // CHANGED (Round 48): rounds run on the clock now, so a leftover round has usually
    // already busted — the cash-out RPC settles it and reports the bust instead of paying.
    if (payload.status === "busted") {
      push(th ? "รอบค้างแตกไปแล้วตามเวลา — ปิดรอบให้แล้ว" : "The unfinished round already busted on the clock — settled", "error");
      setStale(null);
      void reloadHistory();
      return;
    }
    push(th ? `ถอนรอบค้าง +${fmt(payload.payout_points)} พอยต์` : `Cashed unfinished round +${fmt(payload.payout_points)} pts`, "success");
    if (typeof payload.balance === "number") setWallet(payload.balance);
    setStale(null);
    void refresh();
    void reloadHistory();
  };

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const stakeValue = points;
  // CHANGED: the counter counts up from 0.00 (owner request). The server's payout multiplier is
  // 1 + shown and still starts at ×1.00 under the hood — only the display baseline moved.
  const shown = displayFromMultiplier(shownMult);
  // CHANGED (item 4): "cash out now" is an ESTIMATE derived from the same two decimals the
  // player reads, not from the raw interpolation. The server settles on its own clock step, so
  // the amount it pays can differ by at most one step (≤1% of the stake); the cash-out result
  // panel shows the settled figure. See src/lib/crash-display.ts.
  const potential = cashOutEstimate(stakeValue, shownMult);
  const edge = Number(config.crash_edge_percent || 3);
  useEffect(() => {
    edgeRef.current = edge;
    capRef.current = Number(config.crash_max_multiplier || 25);
  }, [edge, config.crash_max_multiplier]);
  const maxStake = Number(config.crash_max_stake || 20000);
  const tooSmall = points > 0 && points < config.min_points;
  const effectiveBalance = demo ? demoBalance : wallet;
  const tooBig = points > Math.min(maxStake, effectiveBalance ?? maxStake);
  const canStart = demo
    ? config.crash_enabled &&
      !configLoading &&
      !busy &&
      phase !== "running" &&
      points >= config.min_points &&
      points <= maxStake &&
      points <= demoBalance
    : Boolean(profile) &&
      config.crash_enabled &&
      !configLoading &&
      !busy &&
      phase !== "running" &&
      points >= config.min_points &&
      points <= maxStake &&
      (wallet === null || points <= wallet);

  // CHANGED (Round 48): one shared bust settle for the oracle poll and a late cash-out.
  const finishBust = useCallback(
    (mult: number) => {
      aliveRef.current = false;
      clearPoll();
      setMultiplier(mult || 1);
      shownRef.current = mult || 1;
      setShownMult(shownRef.current);
      setPeak((p) => Math.max(p, mult || 1));
      setPhase("busted");
      sfx.boom();
      if (roundDemoRef.current) {
        setDemoRounds((rows) =>
          [
            {
              created_at: new Date().toISOString(),
              won: false,
              stake_value: demoStakeRef.current,
              payout_value: 0,
              detail: { multiplier: mult || 1 },
            },
            ...rows,
          ].slice(0, 8),
        );
      } else {
        void reloadHistory();
      }
    },
    [reloadHistory],
  );

  const applyCashed = useCallback(
    (payload: CrashCashout) => {
      aliveRef.current = false;
      clearPoll();
      setCashed(payload);
      setMultiplier(Number(payload.multiplier) || 1);
      shownRef.current = Number(payload.multiplier) || 1;
      setShownMult(shownRef.current);
      setPhase("cashed");
      sfx.cashout();
      void refresh();
      void reloadHistory();
      if (typeof payload.balance === "number") setWallet(payload.balance);
    },
    [refresh, reloadHistory],
  );

  const cashOut = useCallback(async () => {
    // CHANGED (Round 50): a demo round settles locally against the pretend wallet —
    // the payout mirrors the server's floor(stake × multiplier) exactly.
    if (roundDemoRef.current) {
      if (!aliveRef.current || cashingRef.current) return;
      cashingRef.current = true;
      const mult = shownRef.current;
      if (mult <= 1) {
        cashingRef.current = false;
        push(th ? "รอตัวคูณขึ้นก่อนค่อยถอน" : "Let the multiplier climb first", "error");
        return;
      }
      aliveRef.current = false;
      clearPoll();
      const stake = demoStakeRef.current;
      // the demo can be exact: it pays the same number the board showed
      const payout = cashOutEstimate(stake, mult);
      demoGain(payout);
      setCashed({ ok: true, status: "cashed", step: 0, multiplier: mult, stake_value: stake, payout_points: payout, balance: 0 });
      setMultiplier(mult);
      setPhase("cashed");
      sfx.cashout();
      setDemoRounds((rows) =>
        [
          {
            created_at: new Date().toISOString(),
            won: true,
            stake_value: stake,
            payout_value: payout,
            detail: { multiplier: mult },
          },
          ...rows,
        ].slice(0, 8),
      );
      cashingRef.current = false;
      return;
    }
    const current = roundRef.current;
    if (!current || !aliveRef.current || cashingRef.current) return;
    cashingRef.current = true;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_crash_cashout", { p_round_id: current.round_id });
    setBusy(false);
    if (error) {
      cashingRef.current = false;
      if (error.message.includes("NOTHING_TO_CASH")) {
        // pressed within the first tick — the round is still alive, just say so
        push(th ? "รอตัวคูณขึ้นก่อนค่อยถอน" : "Let the multiplier climb first", "error");
        return;
      }
      // CHANGED (item 4): a failed request does not mean the round died. Keep it alive so the
      // player can retry and the poll keeps watching, instead of faking a bust that never was.
      push(th ? "ถอนไม่สำเร็จ กรุณาลองใหม่" : "Cash-out failed, try again", "error");
      return;
    }
    const payload = data as CrashCashout;
    // CHANGED (Round 48): the server settles against its own clock — if the bust landed
    // first, the reply is a bust settle, not a payout.
    if (payload.status === "busted") {
      finishBust(Number(payload.multiplier) || 1);
      return;
    }
    applyCashed(payload);
  }, [applyCashed, demoGain, finishBust, push, th]);

  // the round was settled in another tab: fetch the settlement and show it
  const settleFromServer = useCallback(async () => {
    const current = roundRef.current;
    if (!current || cashingRef.current) return;
    cashingRef.current = true;
    const { data } = await supabase.rpc("tcg_crash_cashout", { p_round_id: current.round_id });
    const payload = data as CrashCashout | null;
    if (payload && payload.status === "cashed") applyCashed(payload);
    else if (payload && payload.status === "busted") finishBust(Number(payload.multiplier) || 1);
  }, [applyCashed, finishBust]);

  useEffect(() => {
    autoCashRef.current = autoCashAt;
  }, [autoCashAt]);

  const start = async () => {
    if (!canStart) return;
    // CHANGED (Round 50): demo start — the bust multiplier is drawn locally from the same
    // distribution the server commits to (P(survive to M) = (100 − edge)/M, entry bust
    // included), the clock is local, and the stake comes out of the pretend wallet.
    if (demo) {
      roundDemoRef.current = true;
      demoStakeRef.current = points;
      demoSpend(points);
      const e = Math.min(0.99, Math.max(0, edge / 100));
      demoDeathRef.current = Math.min(capRef.current, (1 - e) / Math.max(1e-9, Math.random()));
      clockRef.current = { t0: Date.now(), offset: 0 };
      maxStepRef.current = 100_000;
      roundRef.current = { round_id: "demo" };
      aliveRef.current = true;
      cashingRef.current = false;
      tickStepRef.current = 0;
      setRound({ ok: true, round_id: "demo", stake_value: points, max_step: 100_000, step: 0, status: "alive", multiplier: 1 });
      setMultiplier(1);
      setPeak(1);
      shownRef.current = 1;
      setShownMult(1);
      chartBufRef.current = [{ t: 0, d: 0 }];
      setChartPts([{ t: 0, d: 0 }]);
      setNextMultiplier(1);
      setCashed(null);
      setPhase("running");
      sfx.bet();
      return;
    }
    roundDemoRef.current = false;
    // CHANGED: no confirm dialog — one tap starts the round (fewer steps, owner request).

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
    cashingRef.current = false;
    tickStepRef.current = 0;
    // CHANGED (Round 48): sync the display clock to the server's start timestamp
    const nowMs = Date.now();
    clockRef.current = {
      t0: typeof payload.started_at_ms === "number" ? payload.started_at_ms : nowMs,
      offset: typeof payload.server_now_ms === "number" ? payload.server_now_ms - nowMs : 0,
    };
    maxStepRef.current = Number(payload.max_step) || 1056;
    setMultiplier(1);
    setPeak(1);
    // CHANGED: reset the animated counter + chart; the climb starts at 0.00
    shownRef.current = 1;
    setShownMult(1);
    chartBufRef.current = [{ t: 0, d: 0 }];
    setChartPts([{ t: 0, d: 0 }]);
    setNextMultiplier(Number(payload.next_multiplier ?? 1));
    setCashed(null);
    // CHANGED (Round 48): the auto cash-out target now SURVIVES the start — it used to be
    // wiped here, which is why auto cash-out never fired and everyone had to press by hand.
    setPhase("running");
    // trust the balance the server returned for the round it just took
    setWallet((w) => (typeof payload.balance === "number" ? payload.balance : w === null ? w : w - points));
    sfx.bet();
    // CHANGED (Round 48): no step chain anymore — the animator runs on the server clock
    // (effect below) and a light poll asks the server oracle whether the round has busted.
  };

  // make sure the round is marked dead whenever we leave the running phase
  useEffect(() => {
    if (phase !== "running") aliveRef.current = false;
  }, [phase]);

  // CHANGED (Round 48): bust-oracle poll. The display never waits on this — it only learns
  // the round's fate (and re-syncs the display clock if the two drift apart).
  useEffect(() => {
    if (phase !== "running" || roundDemoRef.current) return;
    let stop = false;
    const poll = async () => {
      const current = roundRef.current;
      if (!current || stop) return;
      const { data, error } = await supabase.rpc("tcg_crash_step", { p_round_id: current.round_id });
      if (stop) return;
      if (!error && data) {
        const p = data as CrashStep;
        if (p.status === "busted") {
          finishBust(Number(p.multiplier) || 1);
          return;
        }
        if (p.status === "cashed") {
          void settleFromServer();
          return;
        }
        setMultiplier(Number(p.multiplier) || 1);
        setPeak((pk) => Math.max(pk, Number(p.multiplier) || 1));
        setNextMultiplier(Number(p.next_multiplier ?? p.multiplier) || 1);
        // drift correction: if the server clock-step and the local one disagree by >2s
        // of steps, trust the server and re-anchor the display clock.
        if (Math.abs(Number(p.step) - elapsedStepsFloat()) > 20) {
          clockRef.current.t0 = serverNow() - Number(p.step) * STEP_MS;
        }
      }
      if (!stop && aliveRef.current) pollTimer.current = window.setTimeout(poll, POLL_MS);
    };
    pollTimer.current = window.setTimeout(poll, 350);
    return () => {
      stop = true;
      clearPoll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, finishBust, settleFromServer]);

  // CHANGED (Round 48): display animator. The multiplier is the exponential curve of the
  // server clock — value = (1/s)^(elapsed steps / 10) — sampled fresh every frame, so the
  // counter and the chart flow continuously at any connection speed (the old version eased
  // between RPC hops and froze whenever the network lagged). Auto cash-out is checked here
  // against the continuous value, so it fires on the frame the target is crossed.
  useEffect(() => {
    if (phase !== "running") return;
    let lastPaint = 0;
    const loop = (now: number) => {
      if (aliveRef.current) {
        const stepsF = elapsedStepsFloat();
        const value = multAt(stepsF);
        shownRef.current = value;
        const whole = Math.floor(stepsF / 10);
        if (whole !== tickStepRef.current) {
          tickStepRef.current = whole;
          sfx.tick();
        }
        if (now - lastPaint >= 33) {
          lastPaint = now;
          setShownMult(value);
          const buf = chartBufRef.current;
          buf.push({ t: stepsF / 10, d: Math.max(0, value - 1) });
          while (buf.length > 2 && buf[1].t < stepsF / 10 - 30) buf.shift();
          setChartPts([...buf]);
        }
        if (roundDemoRef.current && value >= demoDeathRef.current) {
          finishBust(demoDeathRef.current);
        }
        const target = autoCashRef.current;
        if (target !== null && value - 1 >= target && !cashingRef.current) {
          void cashOut();
        }
      }
      rafRef.current = window.requestAnimationFrame(loop);
    };
    rafRef.current = window.requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // CHANGED: win or lose, the board resets itself after ~3.5s — no "play again" tap, and the
  // stake stays typed in so the next round is one tap away.
  useEffect(() => {
    if (phase !== "busted" && phase !== "cashed") return;
    resetTimerRef.current = window.setTimeout(() => {
      setPhase("idle");
      setRound(null);
      roundRef.current = null;
      roundDemoRef.current = false;
      setMultiplier(1);
      setNextMultiplier(1);
      setPeak(1);
      setCashed(null);
      shownRef.current = 1;
      setShownMult(1);
      chartBufRef.current = [];
      setChartPts([]);
    }, 3500);
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    };
  }, [phase]);

  if (authLoading || configLoading) {
    return (
      <div className="mx-auto w-full px-3 py-4 sm:px-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="mt-6 h-[26rem]" />
      </div>
    );
  }

  // CHANGED (Round 48): progress is the climb through the log-scaled multiplier range
  const progress = Math.min(
    100,
    (Math.log(Math.max(1, shownMult)) / Math.log(Math.max(1.01, Number(config.crash_max_multiplier || 25)))) * 100,
  );
  // CHANGED (Round 44): fine steps land ~10x/second, so the raw step counter is noise —
  // show elapsed round time instead (from the chart samples, which are state, not a ref).
  const elapsedSec = chartPts.length ? Math.floor(chartPts[chartPts.length - 1].t) : 0;

  // CHANGED (Round 49): multiplier progression ladder. Milestones sit on the displayed
  // (0.00-based) scale, log-positioned like the chart, and light up as the climb passes
  // them — the run-up now reads as visible progress (×1 → ×2 → ×3 …), not just a number.
  const capDisp = Math.max(1, Number(config.crash_max_multiplier || 25) - 1);
  const MILESTONES = [0.5, 1, 2, 3, 5, 10, 20].filter((m) => m < capDisp);
  const ladderPct = (v: number) =>
    Math.min(100, (Math.log1p(Math.max(0, v)) / Math.log1p(capDisp)) * 100);
  // CHANGED (item 4): the ghost preview now uses the same linear value axis as the live
  // chart (it used to be squeezed onto a log axis against a fixed ×2.40 ceiling, so the idle
  // preview and the round it announced drew two different shapes). Its ceiling is the value
  // the curve actually reaches after 26 s.
  const ghost = (() => {
    const g = 1 / (1 - edge / 100);
    const ceiling = Math.pow(g, 26) - 1;
    const pts: string[] = [];
    for (let sec = 0; sec <= 26; sec += 1) {
      const d = Math.pow(g, sec) - 1;
      pts.push(`${sec === 0 ? "M" : "L"} ${chartX(sec, 0, 26).toFixed(1)} ${chartY(d, ceiling).toFixed(1)}`);
    }
    return { path: pts.join(" "), ceiling, endY: chartY(ceiling, ceiling) };
  })();
  const nextMilestone = MILESTONES.find((m) => m > shown);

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
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">{th ? "แครช" : "Crash"}</h1>
            <p className="hidden truncate text-[11px] text-white/55 sm:block">
              {th ? "ตัวคูณวิ่งขึ้นทุกวินาที — ถอนให้ทันก่อนแตก" : "The multiplier climbs every second — cash out in time"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {effectiveBalance !== null && (
            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] tabular-nums text-white/55">
              {th ? "มี" : "have"} <span className="font-bold text-gold">{fmt(effectiveBalance)}</span>
            </span>
          )}
          <Badge className={config.crash_enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
            <span className={`h-1.5 w-1.5 rounded-full ${config.crash_enabled ? "bg-emerald-400" : "bg-white/35"}`} />
            {config.crash_enabled ? (th ? "เปิดเล่น" : "LIVE") : th ? "ปิดชั่วคราว" : "PAUSED"}
          </Badge>
        </div>
      </div>

      <PlayModeToggle th={th} />

      {/* CHANGED (suggestion 3): unfinished-round banner — cash out before a new round forfeits it */}
      {stale && phase === "idle" && !demo && (
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5">
          <div className="text-[11px] leading-4 text-amber-100/85">
            {th ? "มีรอบค้างอยู่" : "Unfinished round"} ×{Math.max(0, Math.pow(1 / (1 - stale.edge_percent / 100), stale.survives_to / 10) - 1).toFixed(2)}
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
        <div className="flex min-w-0 flex-col gap-3">
        <Card className="relative min-h-[24rem] flex-1 overflow-hidden p-0">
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

          {/* CHANGED (Round 49): dashed preview curve while idle + a red flash on bust */}
          {phase === "idle" && (
            <div className="pointer-events-none absolute inset-x-4 bottom-24 top-20 opacity-40" aria-hidden>
              <svg className="h-full w-full" viewBox="0 0 100 60" preserveAspectRatio="none">
                <path d={ghost.path} fill="none" stroke="#22d3ee" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
                <circle cx="100" cy={ghost.endY} r="1.8" fill="#67e8f9" />
              </svg>
            </div>
          )}
          {phase === "busted" && <div className="crash-flash pointer-events-none absolute inset-0 bg-red-500/25" aria-hidden />}

          {/* CHANGED (Round 49): the progression ladder across the top of the stage */}
          <div className="absolute inset-x-0 top-0 z-10 px-5 pt-3 sm:px-7" aria-hidden>
            <div className="relative mx-auto max-w-xl">
              <div className="absolute left-0 right-0 top-[5px] h-[3px] rounded-full bg-white/10" />
              <div
                className={`absolute left-0 top-[5px] h-[3px] rounded-full transition-all duration-200 ${
                  phase === "busted"
                    ? "bg-gradient-to-r from-red-500/70 to-red-400/40"
                    : "bg-gradient-to-r from-cyan via-violet to-gold"
                }`}
                style={{ width: `${phase === "idle" ? 0 : ladderPct(shown)}%` }}
              />
              {MILESTONES.map((m) => {
                const reached = phase !== "idle" && shown >= m;
                const isNext = phase === "running" && nextMilestone === m;
                return (
                  <span
                    key={m}
                    className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                    style={{ left: `${ladderPct(m)}%` }}
                  >
                    <span
                      className={`h-[11px] w-[11px] rounded-full border-2 transition-all duration-300 ${
                        reached
                          ? phase === "busted"
                            ? "border-red-300 bg-red-400 shadow-[0_0_10px_#ef4444]"
                            : "border-cyan-200 bg-cyan shadow-[0_0_10px_#22d3ee]"
                          : isNext
                            ? "border-gold/80 bg-gold/30 shadow-[0_0_8px_#f5c24b88]"
                            : "border-white/25 bg-[#0d1118]"
                      }`}
                    />
                    <span
                      className={`mt-1 text-[9px] font-bold tabular-nums ${
                        reached ? "text-white" : isNext ? "text-gold" : "text-white/35"
                      }`}
                    >
                      ×{m}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>

          {/* CHANGED: a real sampled curve, not a decorative arc. The animator records
              { t, d } points ~30x/s (d = displayed multiplier, 0.00-based); x is a scrolling
              26-second window. CHANGED (item 4): y is now a LINEAR value axis — on the old log
              axis the exponential climb was drawn as an almost straight line. The ceiling still
              only grows with the peak, so the shape does not jump around mid-round. */}
          {phase !== "idle" && (() => {
            const pts = chartPts;
            const lastT = pts.length ? pts[pts.length - 1].t : 0;
            const t0 = Math.max(0, lastT - 26);
            const dMax = Math.max(1, (peak - 1) * 1.18, shown * 1.05);
            const yOf = (d: number) => chartY(d, dMax);
            const xOf = (t: number) => chartX(t, t0, 26);
            const visible = pts.filter((p) => p.t >= t0);
            const line = visible
              .map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.t).toFixed(2)} ${yOf(p.d).toFixed(2)}`)
              .join(" ");
            const head = visible[visible.length - 1];
            const gridDs = [1, 2, 3, 5, 10, 20].filter((d) => d < dMax);
            const hot = phase === "busted" ? "#ef4444" : "#22d3ee";
            return (
              <div className="pointer-events-none absolute inset-x-4 bottom-28 top-6">
                <svg className="h-full w-full" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden>
                  <defs>
                    <linearGradient id="crash-fill" x1="0" y1="1" x2="0" y2="0">
                      <stop offset="0%" stopColor={hot} stopOpacity="0.05" />
                      <stop offset="100%" stopColor={hot} stopOpacity="0.35" />
                    </linearGradient>
                    <linearGradient id="crash-stroke" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor={hot} />
                      <stop offset="100%" stopColor={phase === "busted" ? "#fca5a5" : "#a78bfa"} />
                    </linearGradient>
                  </defs>
                  {gridDs.map((d) => (
                    <line key={d} x1="0" y1={yOf(d)} x2="100" y2={yOf(d)} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="0.3" />
                  ))}
                  {visible.length > 1 && head && (
                    <>
                      <path
                        d={`${line} L ${xOf(head.t).toFixed(2)} 60 L ${xOf(visible[0].t).toFixed(2)} 60 Z`}
                        fill="url(#crash-fill)"
                        stroke="none"
                      />
                      <path
                        d={line}
                        fill="none"
                        stroke={hot}
                        strokeOpacity="0.20"
                        strokeWidth="6"
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={line}
                        fill="none"
                        stroke="url(#crash-stroke)"
                        strokeWidth="2.5"
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                </svg>
                {/* CHANGED (Round 52): the head of the curve is a little rocket with a
                    flickering flame and a spark trail, like the reference sites — an HTML
                    overlay, because the chart SVG is stretched (preserveAspectRatio="none")
                    and would squash anything drawn inside it. On bust it explodes. */}
                {head &&
                  (() => {
                    const prev = visible[visible.length - 2] ?? head;
                    const dx = Math.max(0.001, xOf(head.t) - xOf(prev.t));
                    const dy = yOf(head.d) - yOf(prev.d);
                    const slopeDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                    const tilt = Math.max(-6, Math.min(52, 45 + slopeDeg));
                    const leftPct = xOf(head.t);
                    const bottomPct = ((60 - yOf(head.d)) / 60) * 100;
                    const sparks = [3, 6, 9, 13, 17]
                      .map((back, i) => ({ p: visible[visible.length - 1 - back], i }))
                      .filter((s) => Boolean(s.p));
                    return (
                      <>
                        {sparks.map(({ p, i }) => (
                          <span
                            key={i}
                            className="pointer-events-none absolute rounded-full"
                            style={{
                              left: `${xOf(p!.t)}%`,
                              bottom: `${((60 - yOf(p!.d)) / 60) * 100}%`,
                              width: 8 - i,
                              height: 8 - i,
                              transform: "translate(-50%, 50%)",
                              background: ["#fde68a", "#f5c24b", "#fb923c", "#f97316", "#ef4444"][i],
                              opacity: 0.85 - i * 0.15,
                              filter: "blur(0.4px)",
                              boxShadow: "0 0 8px #f59e0b88",
                            }}
                          />
                        ))}
                        <div
                          className="pointer-events-none absolute z-10"
                          style={{
                            left: `${leftPct}%`,
                            bottom: `${bottomPct}%`,
                            transform: `translate(-50%, 50%) rotate(${phase === "busted" ? 118 : tilt}deg)`,
                            transition: "transform 120ms linear",
                            filter: phase === "busted" ? "grayscale(0.7) brightness(0.75)" : undefined,
                          }}
                        >
                          <div className="relative h-11 w-11">
                            <span
                              className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full"
                              style={{
                                background:
                                  phase === "busted"
                                    ? "radial-gradient(circle, #ef444455, transparent 70%)"
                                    : "radial-gradient(circle, #f5c24b40, transparent 70%)",
                              }}
                            />
                            {phase === "running" && (
                              <svg viewBox="0 0 48 48" className="crash-flame absolute left-1/2 top-[74%] h-6 w-6 -translate-x-1/2">
                                <defs>
                                  <linearGradient id="crash-flame-g" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#fef3c7" />
                                    <stop offset="45%" stopColor="#f5c24b" />
                                    <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
                                  </linearGradient>
                                </defs>
                                <path d="M24 46 C10 34 8 22 14 12 C17 7 20 3 24 0 C28 3 31 7 34 12 C40 22 38 34 24 46 Z" fill="url(#crash-flame-g)" />
                              </svg>
                            )}
                            <svg viewBox="0 0 48 48" className="relative h-11 w-11 drop-shadow-[0_4px_10px_rgba(124,92,255,0.45)]">
                              <path d="M24 2 C31 9 34 17 34 27 L14 27 C14 17 17 9 24 2 Z" fill="#f4f1ea" />
                              <path d="M24 2 C28 6 31 11 32.5 17 L15.5 17 C17 11 20 6 24 2 Z" fill="#7c5cff" />
                              <circle cx="24" cy="21" r="4.6" fill="#171225" />
                              <circle cx="24" cy="21" r="3.2" fill="#22d3ee" />
                              <path d="M14 24 C9 28 6 34 6 40 L14 36 Z" fill="#d8404a" />
                              <path d="M34 24 C39 28 42 34 42 40 L34 36 Z" fill="#d8404a" />
                              <rect x="17" y="33" width="14" height="4" rx="2" fill="#f5c24b" />
                            </svg>
                          </div>
                        </div>
                        {phase === "busted" && (
                          <svg
                            viewBox="0 0 100 100"
                            className="crash-boom pointer-events-none absolute z-20 h-24 w-24"
                            style={{ left: `${leftPct}%`, bottom: `${bottomPct}%`, transform: "translate(-50%, 50%)" }}
                          >
                            <polygon
                              points="50,2 60,32 90,18 68,42 98,50 68,58 90,82 60,68 50,98 40,68 10,82 32,58 2,50 32,42 10,18 40,32"
                              fill="#f97316"
                              opacity="0.9"
                            />
                            <polygon
                              points="50,16 57,38 78,30 62,46 82,52 62,57 74,74 56,63 50,84 44,63 26,74 38,57 18,52 38,46 22,30 43,38"
                              fill="#f5c24b"
                            />
                            <circle cx="50" cy="50" r="11" fill="#fff7ed" />
                          </svg>
                        )}
                      </>
                    );
                  })()}
                {gridDs.map((d) => (
                  <span
                    key={d}
                    className={`absolute left-0 text-[9px] font-bold tabular-nums ${
                      shown >= d ? (phase === "busted" ? "text-red-300" : "text-cyan") : "text-white/35"
                    }`}
                    style={{ bottom: `${((60 - yOf(d)) / 60) * 100}%`, transform: "translateY(50%)" }}
                  >
                    ×{d}
                  </span>
                ))}
                {/* CHANGED (Round 48): elapsed-time axis, like the reference charts */}
                {[0.25, 0.5, 0.75, 1].map((f) => (
                  <span
                    key={f}
                    className="absolute text-[8px] tabular-nums text-white/40"
                    style={{ left: `${f * 100}%`, bottom: -13, transform: "translateX(-50%)" }}
                  >
                    {(t0 + f * 26).toFixed(0)}s
                  </span>
                ))}
              </div>
            );
          })()}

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
                    { label: th ? "โตต่อวินาที" : "growth / sec", value: `+${((1 / (1 - edge / 100) - 1) * 100).toFixed(1)}%` },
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
                    phase === "busted"
                      ? "text-red-400"
                      : phase === "cashed"
                        ? "text-emerald-300"
                        : shown >= 5
                          ? "text-gold"
                          : shown >= 2
                            ? "text-violet-300"
                            : "text-cyan"
                  } ${phase === "busted" ? "crash-bust" : ""} ${phase === "running" ? "crash-live rounded-2xl px-4" : ""}`}
                  style={
                    phase === "running"
                      ? { textShadow: shown >= 5 ? "0 0 38px rgba(245,194,75,0.5)" : shown >= 2 ? "0 0 34px rgba(167,139,250,0.5)" : "0 0 32px rgba(34,211,238,0.45)" }
                      : undefined
                  }
                >
                  ×{shown.toFixed(2)}
                </div>

                {phase === "running" && (
                  <>
                    <div className="mt-4 w-full max-w-xs">
                      <div className="h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full bg-gradient-to-r from-cyan to-violet transition-all duration-500" style={{ width: `${progress}%` }} />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[9.5px] tabular-nums text-white/55">
                        <span>{th ? "เวลา" : "time"} {elapsedSec}s</span>
                        <span>{th ? "ถัดไป" : "next"} ×{Math.max(0, nextMultiplier - 1).toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="mt-4 w-full max-w-xs rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] px-3 py-2">
                      <div className="text-[9px] uppercase tracking-wider text-emerald-200/50">
                        {th ? "ถอนตอนนี้ได้ (ประมาณการ)" : "cash out now (estimate)"}
                      </div>
                      <div className="font-display text-xl font-extrabold tabular-nums text-emerald-300">
                        ≈ {fmt(potential)}
                      </div>
                      <div className="mt-0.5 text-[9px] leading-3 text-emerald-200/45">
                        {th
                          ? "ยอดจริงคิดจากเวลาที่เซิร์ฟเวอร์ได้รับคำขอ อาจต่างไม่เกิน 1%"
                          : "Final amount uses the server's clock at request time, within ~1%"}
                      </div>
                    </div>
                    {nextMilestone !== undefined && (
                      <div className="mt-2 text-[10px] tabular-nums text-white/50">
                        {th
                          ? `อีก ×${(nextMilestone - shown).toFixed(2)} ถึงเป้า ×${nextMilestone}`
                          : `×${(nextMilestone - shown).toFixed(2)} more to ×${nextMilestone}`}
                      </div>
                    )}
                  </>
                )}

                {phase === "busted" && (
                  <div className="mt-4">
                    <p className="font-display text-base font-bold text-red-300">
                      {th ? "แตกที่" : "Busted at"} ×{Math.max(0, multiplier - 1).toFixed(2)}
                    </p>
                    <p className="mt-1 text-xs text-white/55">
                      {th ? "เสียเดิมพัน" : "Stake lost"} {fmt(round?.stake_value ?? 0)} {th ? "พอยต์" : "pts"}
                    </p>
                    {/* CHANGED: no "play again" button — the board resets itself (drain bar) */}
                    <div className="mx-auto mt-4 w-44">
                      <div className="h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="reset-drain h-full bg-red-400/70" />
                      </div>
                      <p className="mt-1.5 text-[9.5px] text-white/55">
                        {th ? "เริ่มรอบใหม่ได้ในอีกครู่…" : "New round in a moment…"}
                      </p>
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
                      {th ? "จาก" : "from"} {fmt(cashed.stake_value)} × {Math.max(0, cashed.multiplier - 1).toFixed(2)}
                      {peak > cashed.multiplier && (
                        <span className="ml-2 text-white/55">({th ? "สูงสุดที่ไปถึง" : "peak"} ×{Math.max(0, peak - 1).toFixed(2)})</span>
                      )}
                    </p>
                    {!demo && (
                      <p className="mt-1 text-[9.5px] leading-4 text-emerald-200/50">
                        {th
                          ? "ยอดนี้คือผลตัดสินจริงจากเซิร์ฟเวอร์ ตามเวลาที่คำขอถอนไปถึง"
                          : "Settled by the server at the time the cash-out arrived"}
                      </p>
                    )}
                    {/* CHANGED: no "play again" button — the board resets itself (drain bar) */}
                    <div className="mx-auto mt-3 w-44">
                      <div className="h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="reset-drain h-full bg-emerald-400/70" />
                      </div>
                      <p className="mt-1.5 text-[9.5px] text-white/55">
                        {th ? "เริ่มรอบใหม่ได้ในอีกครู่…" : "New round in a moment…"}
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          {/* CHANGED (Round 51): the previous-rounds chips now live in a results strip
              fused to the bottom of the stage instead of floating above it */}
          {(demo ? demoRounds : history).length > 0 && (
            <div className="relative flex items-center gap-2 border-t border-white/[0.07] bg-black/35 px-4 py-2">
              <span className="flex shrink-0 items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/40">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan/70" />
                {th ? "รอบก่อนหน้า" : "Previous"}
              </span>
              <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                {(demo ? demoRounds : history).slice(0, 14).map((row, i) => {
                  const m = Number(row.detail?.multiplier);
                  if (!m) return null;
                  return (
                    <span
                      key={`${row.created_at}-${i}`}
                      className={`shrink-0 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        row.won
                          ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                          : "border-red-400/20 bg-red-400/[0.07] text-red-300/80"
                      }`}
                    >
                      ×{Math.max(0, m - 1).toFixed(2)}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
        </div>

        {/* ── bet panel ─────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3">
          <Card className="p-3">
            {/* CHANGED (Round 49): Manual/Auto tabs like the reference sites. The stake
                field is shared; the Auto tab is where the auto cash-out target lives. */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-black/30 p-1">
              {(
                [
                  { id: "manual" as const, icon: Hand, label: th ? "เดิมพันเอง" : "Manual" },
                  { id: "auto" as const, icon: Zap, label: th ? "อัตโนมัติ" : "Auto" },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={panelTab === tab.id}
                  onClick={() => setPanelTab(tab.id)}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition ${
                    panelTab === tab.id
                      ? "bg-gradient-to-r from-cyan/25 to-violet/20 text-white ring-1 ring-cyan/40"
                      : "text-white/50 hover:text-white/80"
                  }`}
                >
                  <tab.icon className="h-3 w-3" />
                  {tab.label}
                  {tab.id === "auto" && autoCashAt !== null && (
                    <span className="rounded bg-emerald-400/20 px-1 text-[9px] font-bold tabular-nums text-emerald-300">
                      ×{autoCashAt.toFixed(2)}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* CHANGED (Round 49): BC-style amount control replaces the +/− chip rows */}
            <div className="mt-3">
              <StakeAmountInput
                label={th ? "เดิมพัน (พอยต์)" : "Stake (points)"}
                value={pointsText}
                onChange={setPointsText}
                disabled={phase === "running" || busy}
                th={th}
                accent="#22d3ee"
                min={config.min_points}
                max={Math.min(maxStake, effectiveBalance ?? maxStake)}
                // CHANGED (item 4): Crash had no way to clear the stake — every other game
                // has ½ / 2× / MAX but this one only had a field. Only this board passes it.
                onClear={() => setPointsText("")}
              />
            </div>

            {panelTab === "auto" ? (
              <div className="mt-3">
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
                  {[0.5, 1, 2, 4].map((at) => (
                    <button
                      key={at}
                      type="button"
                      disabled={busy || at > Number(config.crash_max_multiplier || 25) - 1}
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
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="shrink-0 text-[9px] text-white/45">{th ? "ตั้งเอง" : "Custom"}</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    inputMode="decimal"
                    placeholder="×0.00"
                    disabled={busy}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setAutoCashAt(Number.isFinite(v) && v > 0 ? v : null);
                    }}
                    className="h-7 w-24 rounded-lg border border-white/10 bg-white/[0.03] px-2 text-[11px] tabular-nums text-white/80 outline-none focus:border-emerald-400/40 disabled:opacity-40"
                  />
                  <span className="text-[9px] leading-3 text-white/40">{th ? "ตั้งระหว่างรอบวิ่งก็ได้ มีผลทันที" : "applies instantly, even mid-round"}</span>
                </div>
                <p className="mt-1 text-[9px] leading-3 text-white/55">
                  {autoCashAt === null
                    ? th
                      ? "กดถอนเองเมื่อไหร่ก็ได้ — ใช้ปุ่มนี้ถ้าไม่ทัน"
                      : "Press cash out yourself any time — use these if you cannot watch it"
                    : th
                      ? `จะถอนให้เองที่ ×${autoCashAt.toFixed(2)} · โอกาสไปถึง ~${((100 - edge) / (autoCashAt + 1)).toFixed(1)}%`
                      : `Cashes out at ×${autoCashAt.toFixed(2)} · chance to reach it ~${((100 - edge) / (autoCashAt + 1)).toFixed(1)}%`}
                </p>
              </div>
            ) : (
              autoCashAt !== null && (
                <div className="mt-2.5 flex items-center justify-between rounded-lg border border-emerald-400/20 bg-emerald-400/[0.05] px-2.5 py-1.5 text-[10px]">
                  <span className="text-emerald-200/70">
                    {th ? `ถอนอัตโนมัติที่ ×${autoCashAt.toFixed(2)}` : `Auto cash-out at ×${autoCashAt.toFixed(2)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAutoCashAt(null)}
                    className="font-semibold text-emerald-200/80 underline decoration-emerald-300/30 underline-offset-2 hover:text-emerald-100"
                  >
                    {th ? "ปิด" : "off"}
                  </button>
                </div>
              )
            )}
            {(tooSmall || tooBig) && (
              <p className="mt-1.5 text-[10px] text-amber-200/80">
                {tooSmall
                  ? th ? `ขั้นต่ำ ${config.min_points} พอยต์` : `Minimum ${config.min_points} points`
                  : th
                    ? `สูงสุด ${fmt(Math.min(maxStake, effectiveBalance ?? maxStake))}`
                    : `Maximum ${fmt(Math.min(maxStake, effectiveBalance ?? maxStake))}`}
              </p>
            )}

            {phase === "running" ? (
              <Button className="mt-2 w-full" variant="gold" size="lg" loading={busy} onClick={() => void cashOut()}>
                {th ? "ถอน" : "Cash out"} <span className="font-mono">×{shown.toFixed(2)}</span>
              </Button>
            ) : (
              <Button className="mt-2 w-full" variant="primary" size="lg" loading={busy} disabled={!canStart} onClick={() => void start()}>
                <TrendingUp className="h-4 w-4" /> {th ? "เริ่มรอบ" : "Start round"}
              </Button>
            )}
            {!profile && !demo && (
              <Link
                href="/login"
                className="mt-2 flex h-10 items-center justify-center rounded-[10px] border border-white/12 text-xs font-semibold text-white/70 transition hover:bg-white/5"
              >
                {th ? "เข้าสู่ระบบเพื่อเล่น" : "Sign in to play"}
              </Link>
            )}
            {!demo && profile && wallet !== null && wallet < config.min_points && (
              <div className="mt-2 rounded-lg border border-amber-300/20 bg-amber-300/[0.05] p-2 text-[10px] leading-4 text-amber-100/75">
                {th ? "พอยต์ไม่พอ — ขายการ์ดในคลังเป็นพอยต์ได้" : "Not enough points — sell cards from your vault"}
                <Link href="/account/vault" className="ml-1 font-semibold underline underline-offset-2">
                  {th ? "ไปขายการ์ด" : "Sell cards"}
                </Link>
              </div>
            )}
          </Card>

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
              ? `ตัวคูณวิ่งตามเวลาจริง (10 ขั้น/วินาที) · รอบมีโอกาส ${edge.toFixed(0)}% แตกทันทีตอนเริ่ม ส่วนที่เหลือโอกาสรอดถึงตัวคูณ M คือ ${100 - edge}/M — RTP รวม ${100 - edge}%`
              : `The multiplier runs on real time (10 steps/sec) · ${edge.toFixed(0)}% of rounds bust on entry; beyond that, survival to M is ${100 - edge}/M — total RTP ${100 - edge}%`}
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
