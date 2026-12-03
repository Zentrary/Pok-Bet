"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Coins, Info, Sparkles, Volume2, VolumeX, Wand2, X, Zap } from "lucide-react";
import { arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";

import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/components/page-title";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import {
  SLOT_BY_CODE,
  frameMult,
  SLOT_LINES,
  SLOT_META,
  SLOT_SYMBOLS,
  cellAt,
  isFramed,
  lineCells,
  symOf,
  type SlotLineHit,
  type SlotSpinResult,
  type SlotStep,
} from "@/lib/slot";
import { isSoundEnabled, setSoundEnabled, sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * The slot board — a cascade ("tumble") cabinet.
 *
 * Every outcome is settled in Postgres before the first frame moves; this file replays it:
 *
 *   * a spin arrives as a *chain* of grids (one per cascade), so the tumble is animating a list
 *     the server already paid, not rolling its own dice;
 *   * free spins arrive as finished chains too, with the multiplier that carried in and out;
 *   * gold-framed cells (`symbol*`) are only decoration until a step's own grid shows them
 *     transformed into wilds — the server decides that, the board just has to show it.
 */

/**
 * Every beat in the cabinet, in milliseconds. A real machine never resolves a spin instantly:
 * the reels stop one at a time, the grid is allowed to sit still before wins light up, each
 * winning line is shown in turn, the winners explode, the survivors fall, and only then does the
 * next cascade begin. Turbo shortens the beats — it does not remove them.
 */
const PACE = {
  reelFirst: 320,
  reelGap: 300,
  anticipation: 950,
  settle: 480,
  line: 640,
  stepHold: 540,
  bust: 320,
  drop: 300,
  chainPause: 260,
  reelTurn: 1100,
  fsSpin: 380,
  fsPause: 420,
  intro: 1500,
  summary: 2000,
  spinFloor: 1500,
} as const;

const TURBO_SCALE = 0.62;

/** the rungs printed on the cabinet — the meter reads against these, not a raw number */
const ladderStops = [1, 2, 5, 8, 10, 25, 50, 100];

type Phase = "idle" | "spinning" | "reveal" | "free" | "settle";

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function RandomCell() {
  const [code, setCode] = useState(() => SLOT_SYMBOLS[Math.floor(Math.random() * 9)].code);
  useEffect(() => {
    const id = window.setInterval(
      () => setCode(SLOT_SYMBOLS[Math.floor(Math.random() * 9)].code),
      90,
    );
    return () => window.clearInterval(id);
  }, []);
  return <CellImage code={code} dim />;
}

function CellImage({
  code,
  framed,
  dim,
  glowing,
}: {
  code: string;
  framed?: boolean;
  dim?: boolean;
  glowing?: boolean;
}) {
  const sym = SLOT_BY_CODE[symOf(code)];
  const mult = frameMult(code);
  if (!sym) return null;
  return (
    <div className="relative h-full w-full">
      {framed && (
        <span className="pointer-events-none absolute inset-0 z-10 rounded-md ring-2 ring-gold/80 shadow-[inset_0_0_14px_rgba(245,194,75,0.55)]" />
      )}
      {mult > 0 && (
        <span className="pointer-events-none absolute bottom-0.5 right-0.5 z-20 rounded bg-gold px-1 font-mono text-[9px] font-extrabold leading-4 text-ink shadow-[0_0_10px_rgba(245,194,75,0.9)] sm:text-[10px]">
          ×{mult}
        </span>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={sym.image}
        alt={sym.th}
        draggable={false}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        className={cn(
          "h-full w-full select-none object-contain transition duration-300",
          dim && "opacity-70",
          glowing && "drop-shadow-[0_0_18px_rgba(245,194,75,0.9)]",
        )}
      />
    </div>
  );
}

function useSlotEnabled() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("tcg_slot_public_info").then(({ data }) => {
      if (!alive) return;
      const row = data as { enabled?: boolean } | null;
      setEnabled(row?.enabled ?? true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
}

function useCountUp(target: number, ms = 800) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (target === from.current) {
      setShown(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(a + (target - a) * eased));
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

export function DragonSlot() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const enabled = useSlotEnabled();
  usePageTitle(th ? SLOT_META.nameTh : SLOT_META.nameEn);

  const [stake, setStake] = useState(100);
  const [phase, setPhase] = useState<Phase>("idle");
  const [grid, setGrid] = useState<string[]>(() => Array.from({ length: 15 }, () => "coin"));
  const [landed, setLanded] = useState<Set<number>>(new Set([0, 1, 2, 3, 4]));
  const [popping, setPopping] = useState(false);
  const [winLines, setWinLines] = useState<SlotLineHit[]>([]);
  const [chainMult, setChainMult] = useState(1);
  const [cascadeIdx, setCascadeIdx] = useState(0);
  const [displayWin, setDisplayWin] = useState(0);
  const [fsIndex, setFsIndex] = useState(0);
  const [fsTotal, setFsTotal] = useState(0);
  const [fsRunning, setFsRunning] = useState(0);
  const [scatterCount, setScatterCount] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [confirmBuy, setConfirmBuy] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  useDeferredEffect(() => setSoundOn(isSoundEnabled()), []);
  const [turbo, setTurbo] = useState(false);
  const [ante, setAnte] = useState(false);
  const [auto, setAuto] = useState(0);
  const [tier, setTier] = useState<{ th: string; en: string; accent: string; mult: number } | null>(null);
  const [result, setResult] = useState<SlotSpinResult | null>(null);
  const [anticipating, setAnticipating] = useState(false);
  const [fsIntro, setFsIntro] = useState(false);
  const [shake, setShake] = useState(false);
  const [coins, setCoins] = useState<{ id: number; x: number; d: number; s: number }[]>([]);
  /** the value a frame just dropped into the meter, so it can fly up the screen */
  const [burst, setBurst] = useState<{ n: number; id: number } | null>(null);
  /** the feature's own total, shown once before the board settles back to idle */
  const [fsSummary, setFsSummary] = useState<number | null>(null);
  const prevCollected = useRef(0);

  const run = useRef(0);
  const autoRef = useRef(0);
  /** the big-win card holds the board until the player has actually seen it */
  const tierTimer = useRef<number | null>(null);
  const spinRef = useRef<(buy: boolean) => void>(() => {});
  const turboRef = useRef(false);
  turboRef.current = turbo;

  // the fast toggle is a preference, not a per-visit choice — a player who plays fast keeps it
  useDeferredEffect(() => {
    if (window.localStorage.getItem("tcg_slot_turbo") === "1") setTurbo(true);
  }, []);
  useEffect(() => {
    window.localStorage.setItem("tcg_slot_turbo", turbo ? "1" : "0");
  }, [turbo]);

  const busy = phase !== "idle";
  const ms = useCallback(
    (n: number) => Math.round(n * (turboRef.current ? TURBO_SCALE : 1)),
    [],
  );
  const balance = wallet ?? (profile ? null : 0);
  /** ante pays +26% per spin for a fatter scatter reel — buy ignores it, the feature is guaranteed */
  const anteX = 1.26;
  const spinCost = ante ? Math.ceil(stake * anteX) : stake;
  const canSpin = !!profile && !busy && (balance === null || balance >= spinCost);
  const canBuy = !!profile && !busy && (balance === null || balance >= stake * SLOT_META.buyCostX);
  const shownWin = useCountUp(displayWin);

  /**
   * The spin's own receipt: how much, out of how many cascades and how many lines.
   * A player who can name the reason stops guessing whether the number was fair.
   */
  const receipt = useMemo(() => {
    if (!result) return null;
    const baseSteps = result.base?.steps ?? [];
    const fsSpins = result.free_spins ?? [];
    const cascades =
      baseSteps.length + fsSpins.reduce((a, sp) => a + (sp.steps?.length ?? 0), 0);
    const lines =
      baseSteps.reduce((a, st) => a + (st.lines?.length ?? 0), 0) +
      fsSpins.reduce(
        (a, sp) => a + (sp.steps ?? []).reduce((b, st) => b + (st.lines?.length ?? 0), 0),
        0,
      );
    const win = Number(result.total_win ?? 0);
    return {
      cascades,
      lines,
      fsSpins: fsSpins.length,
      win,
      mult: win / Math.max(1, Number(result.stake) || 1),
    };
  }, [result]);

  const [activeLine, setActiveLine] = useState(0);

  /** the cascade itself is audible: each step lands a little brighter than the last */
  useEffect(() => {
    if (cascadeIdx > 1) sfx.cascade(cascadeIdx);
  }, [cascadeIdx]);

  const litCells = useMemo(() => {
    if (winLines.length === 0) return new Set<string>();
    return new Set(lineCells(winLines[activeLine] ?? winLines[0]));
  }, [winLines, activeLine]);

  const activeHit = winLines[activeLine];

  /** start the next autoplay spin, if the player still has spins queued */
  const autoNext = useCallback(() => {
    if (autoRef.current > 0) {
      autoRef.current -= 1;
      setAuto(autoRef.current);
      window.setTimeout(() => {
        if (autoRef.current >= 0) spinRef.current(false);
      }, 380);
    }
  }, []);

  /** the celebration card is the player's to close — tap, key, or just wait it out */
  const dismissCelebration = useCallback(() => {
    if (tierTimer.current) {
      window.clearTimeout(tierTimer.current);
      tierTimer.current = null;
    }
    setTier(null);
    autoNext();
  }, [autoNext]);

  /** Play one paid spin: base chain, then (if it triggered) the free-spin chains. */
  const playResult = useCallback(
    async (res: SlotSpinResult) => {
      const my = ++run.current;
      const alive = () => my === run.current;

      const playChain = async (
        steps: SlotStep[],
        scatter: number,
        opts: { free: boolean; startMult: number },
      ) => {
        let acc = 0;
        if (steps.length === 0) {
          // a chain with no win: still show the grid it landed on
          setCascadeIdx(0);
          setChainMult(opts.startMult);
          setWinLines([]);
          setScatterCount(scatter);
          return 0;
        }
        for (let i = 0; i < steps.length; i++) {
          if (!alive()) return acc;
          const step = steps[i];
          const stepWin = (step.lines ?? []).reduce((a, l) => a + Number(l.win || 0), 0);
          const collectedNow = Math.max(1, Number(step.collected ?? 1));
          if (collectedNow > prevCollected.current) {
            setBurst({ n: collectedNow - prevCollected.current, id: Date.now() });
            window.setTimeout(() => setBurst(null), 950);
          }
          prevCollected.current = collectedNow;
          setCascadeIdx(i + 1);
          setChainMult(collectedNow);
          setGrid(step.grid);
          setLanded(new Set([0, 1, 2, 3, 4]));
          setPopping(false);
          setWinLines([]);
          setScatterCount(scatter);
          setDisplayWin(acc);

          // free spins run brisker so the feature doesn't drag, but the player can still
          // switch on the fast toggle and skip the ceremony entirely
          const pace = opts.free ? (turboRef.current ? 0.34 : 0.62) : 1;
          // let the new grid sit still for a beat: the eye needs a moment to read what landed
          await sleep(ms(PACE.settle * pace));
          if (!alive()) return acc;

          // then walk the winning lines one at a time, so it is clear *what* paid
          const lines = step.lines ?? [];
          if (lines.length > 0) {
            const perLine = ms((lines.length > 2 ? 560 : PACE.line) * pace);
            setWinLines(lines);
            // the counter climbs line by line, so every point that lands has a cause on screen
            let shown = 0;
            setActiveLine(0);
            sfx.line(0);
            shown += Number(lines[0].win || 0);
            setDisplayWin(acc + shown);
            await sleep(perLine);
            if (!alive()) return acc;
            for (let li = 1; li < lines.length; li++) {
              setActiveLine(li);
              sfx.line(li);
              shown += Number(lines[li].win || 0);
              setDisplayWin(acc + shown);
              await sleep(perLine);
              if (!alive()) return acc;
            }
          }

          // only now does the counter roll up to include this step
          setDisplayWin(acc + stepWin);
          acc += stepWin;
          if (stepWin > 0) sfx.win();
          await sleep(ms(PACE.stepHold * pace));
          if (!alive()) return acc;

          if (i < steps.length - 1) {
            // bust the winning cells, let the survivors drop, then breathe before the next step
            setPopping(true);
            await sleep(ms(PACE.bust));
            if (!alive()) return acc;
            setPopping(false);
            setWinLines([]);
            setLanded(new Set());
            await sleep(ms(PACE.drop));
            if (!alive()) return acc;
            setLanded(new Set([0, 1, 2, 3, 4]));
            await sleep(ms(PACE.chainPause));
            if (!alive()) return acc;
          }
        }
        return acc;
      };

      setWinLines([]);
      prevCollected.current = 0;
      setFsTotal(0);
      setFsRunning(0);
      setFsIndex(0);
      setTier(null);
      // the reels were already blurring while the result came back; keep them turning a
      // beat longer so the spin reads as a spin instead of a snap-to-answer
      await sleep(ms(PACE.reelTurn));
      if (!alive()) return;
      setPhase("reveal");
      setGrid(res.base_grid);
      setLanded(new Set());
      setDisplayWin(0);
      const gongs = res.base_grid.filter((c) => symOf(c) === "gong").length;
      for (let reel = 0; reel < 5; reel++) {
        if (!alive()) return;
        if (reel >= 3 && gongs >= 2) {
          setAnticipating(true);
          sfx.tick();
          await sleep(ms(PACE.anticipation));
          if (!alive()) return;
        }
        setLanded((prev) => new Set(prev).add(reel));
        if (reel < 4) sfx.tick();
        await sleep(reel === 0 ? ms(PACE.reelFirst) : ms(PACE.reelGap));
      }
      setAnticipating(false);
      if (!alive()) return;

      const baseSteps = res.base?.steps ?? [];
      const baseWin = await playChain(baseSteps, Number(res.base?.scatter ?? 0), {
        free: false,
        startMult: Math.max(1, Number(res.base?.collected ?? 0)),
      });
      if (!alive()) return;
      setDisplayWin(baseWin);
      await sleep(ms(PACE.settle));
      if (!alive()) return;

      const spins = res.free_spins ?? [];
      if (spins.length === 0) {
        finish(res, baseWin);
        return;
      }

      if (autoRef.current > 0) {
        autoRef.current = 0;
        setAuto(0);
      }
      setPhase("free");
      setFsIntro(true);
      setFsTotal(spins.length);
      setCoins(
        Array.from({ length: 16 }, (_, i) => ({
          id: i,
          x: Math.round(Math.random() * 100),
          d: Math.round(Math.random() * 500),
          s: 0.6 + Math.random() * 0.9,
        })),
      );
      sfx.win(true);
      await sleep(ms(PACE.intro));
      if (!alive()) return;
      setFsIntro(false);
      setFsRunning(baseWin);
      let total = baseWin;
      for (let i = 0; i < spins.length; i++) {
        if (!alive()) return;
        const spin = spins[i];
        setFsIndex(i + 1);
        setWinLines([]);
        setPopping(false);
        setLanded(new Set());
        setPhase("spinning");
        await sleep(ms(PACE.fsSpin));
        if (!alive()) return;
        setPhase("free");
        const spinWin = await playChain(spin.steps ?? [], Number(spin.scatter ?? 0), {
          free: true,
          startMult: Math.max(1, Number(spin.run_mult ?? 1)),
        });
        if (!alive()) return;
        total += spinWin;
        setFsRunning(total);
        await sleep(ms(PACE.fsPause));
      }
      if (!alive()) return;
      setPhase("settle");
      setFsSummary(Math.max(0, total - baseWin));
      await sleep(ms(PACE.summary));
      if (!alive()) return;
      setFsSummary(null);
      await sleep(ms(200));
      if (!alive()) return;
      finish(res, Number(res.total_win ?? 0));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ms],
  );

  const finish = (res: SlotSpinResult, total: number) => {
    setPhase("idle");
    setResult(res);
    setGrid(res.base_grid);
    setWinLines([]);
    setPopping(false);
    setDisplayWin(total);
    if (typeof res.balance === "number") setWallet(res.balance);
    const mult = total / Math.max(1, res.stake);
    const hit = SLOT_META.tiers.find((t) => mult >= t.at);
    if (hit) {
      // a win worth naming gets the board to itself: the card stays up until the player
      // dismisses it (or ~3.4s passes), and only then does autoplay move on
      if (tierTimer.current) window.clearTimeout(tierTimer.current);
      setTier({ ...hit, mult });
      setShake(true);
      window.setTimeout(() => setShake(false), 520);
      sfx.win(true);
      // BIG is common enough that it gets a shorter hold than MEGA/EPIC
      tierTimer.current = window.setTimeout(() => {
        tierTimer.current = null;
        setTier(null);
        autoNext();
      }, ms(hit.at >= 30 ? 3400 : 2200));
      return;
    }
    autoNext();
  };

  const spin = useCallback(
    async (buy: boolean) => {
      if (!profile || busy) return;
      const price = buy ? stake * SLOT_META.buyCostX : ante ? Math.ceil(stake * anteX) : stake;
      if (typeof balance === "number" && balance < price) {
        push(th ? "พอยต์ไม่พอสำหรับเดิมพันนี้" : "Not enough points for this stake", "error");
        autoRef.current = 0;
        setAuto(0);
        return;
      }
      setShowInfo(false);
      setTier(null);
      setPopping(false);
      setCascadeIdx(0);
      setWinLines([]);
      setDisplayWin(0);
      setPhase("spinning");
      const idem = `${buy ? "b" : "s"}-${uid()}`;
      const started = Date.now();
      const { data, error } = await supabase.rpc("tcg_slot_spin", {
        p_stake: stake,
        p_idem: idem,
        p_buy: buy,
        p_ante: ante && !buy,
      });
      if (error) {
        setPhase("idle");
        autoRef.current = 0;
        setAuto(0);
        push(arcadeError(error, th), "error");
        sfx.error();
        return;
      }
      const res = data as SlotSpinResult;
      setResult(res);
      const wait = Math.max(0, ms(PACE.spinFloor) - (Date.now() - started));
      await sleep(wait);
      void playResult(res);
    },
    [ante, balance, busy, ms, playResult, profile, push, stake, th],
  );

  spinRef.current = (buy: boolean) => void spin(buy);

  useEffect(() => {
    return () => {
      run.current += 1;
      autoRef.current = 0;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      e.preventDefault();
      if (phase === "idle" && profile) void spin(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, profile, spin]);

  const startAuto = (n: number) => {
    if (busy) return;
    autoRef.current = n;
    setAuto(n);
    void spin(false);
  };

  const stop = () => {
    autoRef.current = 0;
    setAuto(0);
    if (phase !== "idle") {
      run.current += 1;
      setPopping(false);
      setLanded(new Set([0, 1, 2, 3, 4]));
      setPhase("idle");
      const res = result;
      if (res) {
        setGrid(res.base_grid);
        setDisplayWin(Number(res.total_win ?? 0));
        setWinLines([]);
        if (typeof res.balance === "number") setWallet(res.balance);
      }
    }
  };

  /** how far the collected multiplier has climbed, against the biggest frame value ×100 */
  const ladderMax = 100;
  const meterPct = Math.min(100, Math.round((Math.max(1, chainMult) / ladderMax) * 100));

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#05060a] text-white overscroll-none">
      {/* ambient light: warm fire from the cabinet, cold night behind it */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 70% at 50% -10%, rgba(190,45,30,0.30), transparent 60%), radial-gradient(90% 60% at 50% 115%, rgba(245,194,75,0.16), transparent 62%)",
        }}
      />

      {/* ── top bar: out, who am I, what am I worth, rules ── */}
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-2 px-2.5 sm:px-4">
        <Link
          href="/games"
          aria-label={th ? "กลับหน้าเกม" : "Back to games"}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[15px] font-extrabold leading-tight sm:text-base">
            {th ? SLOT_META.nameTh : SLOT_META.nameEn}
          </div>
          <div className="truncate text-[10px] leading-tight text-white/35">
            5×3 · {SLOT_META.lines} {th ? "ไลน์" : "lines"} · RTP {SLOT_META.rtp.toFixed(1)}%
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-gold/25 bg-black/40 px-2.5 py-1.5">
          <Coins className="h-3.5 w-3.5 text-gold/80" />
          <span className="font-mono text-[13px] font-extrabold tabular-nums text-gold">
            {typeof balance === "number" ? fmt(balance) : "—"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSoundOn((v) => {
            const next = !v;
            setSoundEnabled(next);
            return next;
          })}
          aria-label={th ? "เสียง" : "Sound"}
          aria-pressed={soundOn}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setShowInfo(true)}
          aria-label={th ? "กติกาและอัตราจ่าย" : "Rules & paytable"}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-2.5 text-[11px] font-bold text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <Info className="h-4 w-4" />
          <span className="hidden sm:inline">{th ? "กติกา" : "Rules"}</span>
        </button>
      </header>

      {/* ── the cabinet ── */}
      <main className="relative z-10 flex min-h-0 flex-1 items-center justify-center gap-4 px-2 pb-1">
        {/* desktop wings: the facts a cabinet would print on its side panels */}
        <aside className="hidden w-52 shrink-0 flex-col gap-2 self-center xl:flex">
          {[
            { k: th ? "เพดานรางวัล" : "Max win", v: `${fmt(SLOT_META.maxWinX)}×` },
            { k: th ? "อัตราฟีเจอร์" : "Feature rate", v: `1 / ${Math.round(100 / Math.max(0.01, SLOT_META.measured.fsRate))}` },
            { k: th ? "อัตราการชนะ" : "Hit rate", v: `${SLOT_META.measured.hitRate.toFixed(1)}%` },
            { k: th ? "RTP วัดจริง" : "Measured RTP", v: `${SLOT_META.measured.rtp.toFixed(1)}%` },
          ].map((row) => (
            <div key={row.k} className="rounded-xl border border-white/[0.07] bg-black/35 px-3 py-2">
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/30">{row.k}</div>
              <div className="font-mono text-sm font-extrabold text-gold/85">{row.v}</div>
            </div>
          ))}
        </aside>
        <div
          className={cn(
            "flex h-full w-full max-w-[560px] flex-col overflow-hidden rounded-[26px] border border-gold/20 bg-gradient-to-b from-[#2a1710] via-[#150d09] to-[#0a0706] p-[3px] shadow-[0_36px_90px_-32px_rgba(0,0,0,0.95)] sm:max-w-[620px]",
            shake && "animate-[slotshake_520ms_ease-in-out]",
          )}
        >
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[23px] bg-[#080604]">
            {/* firelight inside the cabinet */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(90% 55% at 50% -10%, rgba(220,60,40,0.22), transparent 60%), radial-gradient(70% 50% at 50% 110%, rgba(245,194,75,0.10), transparent 65%)",
              }}
            />

            {/* marquee: the plate over the glass */}
            <div className="relative flex shrink-0 flex-col items-center gap-0.5 px-3 pb-1 pt-2.5">
              <div className="font-display text-[13px] font-black uppercase tracking-[0.22em] text-gold/80 drop-shadow-[0_0_14px_rgba(245,194,75,0.35)]">
                {th ? "มังกรทองคำ" : "Golden Dragon"}
              </div>
              <div className="text-[9px] font-semibold uppercase tracking-[0.3em] text-white/25">
                5×3 · {SLOT_META.lines} {th ? "ไลน์" : "lines"} · 5,000×
              </div>
            </div>

            {/* HUD: what the machine is doing, and what it owes you */}
            <div className="relative flex shrink-0 items-center justify-between gap-2 px-3 pb-1 pt-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="inline-flex h-5 items-center gap-1 rounded-md bg-gold/12 px-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-gold/90">
                  {phase === "free" ? `${th ? "ฟรี" : "FS"} ${fsIndex}/${fsTotal}` : th ? "น้ำตก" : "CASCADE"}
                </span>
                {scatterCount > 0 && (
                  <span className="inline-flex h-5 items-center gap-1 rounded-md border border-gold/25 px-1.5 text-[9px] font-bold text-gold/80">
                    {scatterCount}/3 {th ? "ฆ้อง" : "gong"}
                  </span>
                )}
                {cascadeIdx > 0 && (
                  <span className="inline-flex h-5 items-center rounded-md bg-white/[0.06] px-1.5 text-[9px] font-bold text-white/55">
                    {th ? `น้ำตก ${cascadeIdx}` : `×${cascadeIdx}`}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-baseline gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[10px] font-extrabold transition",
                    cascadeIdx > 0 ? "bg-gold text-ink" : "bg-white/[0.07] text-white/45",
                  )}
                  title={th ? "ตัวคูณที่เก็บได้" : "collected multiplier"}
                >
                  ×{chainMult}
                  <span className="ml-0.5 text-[8px] font-bold opacity-70">/{ladderMax}</span>
                </span>
                <span
                  className={cn(
                    "font-mono font-black tabular-nums transition-all duration-300",
                    (phase === "free" ? fsRunning : shownWin) > 0
                      ? "text-lg text-gold drop-shadow-[0_0_12px_rgba(245,194,75,0.6)] sm:text-xl"
                      : "text-sm text-white/25",
                  )}
                >
                  {fmt(phase === "free" ? fsRunning : shownWin)}
                </span>
              </div>
            </div>

            {/* the ladder the whole mechanic rides on */}
            <div className="relative flex shrink-0 items-center gap-1.5 px-3 pb-1.5">
              <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-gold/60 to-gold shadow-[0_0_10px_rgba(245,194,75,0.7)] transition-all duration-500"
                  style={{ width: `${meterPct}%` }}
                />
              </div>
              {winLines.length > 1 && (phase === "reveal" || phase === "free") && (
                <span className="font-mono text-[9px] font-bold text-gold/70">
                  {th ? "ไลน์" : "line"} {activeLine + 1}/{winLines.length}
                </span>
              )}
            </div>

            {/* reels: a glass window the grid floats inside */}
            <div className="relative flex min-h-0 flex-1 flex-col px-2">
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black/55 ring-1 ring-inset ring-gold/15">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 opacity-[0.10]"
                  style={{
                    background:
                      "radial-gradient(60% 50% at 50% 50%, rgba(245,194,75,0.9), transparent 70%)",
                  }}
                />
                <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.04]">
                  <div className="h-[70%] w-[70%]">
                    <CellImage code="dragon" />
                  </div>
                </div>

                {/* what this window is worth, and what to look for in it */}
                <div className="pointer-events-none absolute inset-x-2 top-2 z-10 hidden items-center justify-center [@media(min-height:640px)]:flex">
                  {(phase === "free" ? fsRunning : shownWin) > 0 ? (
                    <span className="rounded-full border border-gold/30 bg-black/60 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-gold shadow-[0_0_18px_-4px_rgba(245,194,75,0.7)]">
                      {fmt(phase === "free" ? fsRunning : shownWin)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.18em] text-white/25">
                      {th ? `เพดาน ${fmt(SLOT_META.maxWinX)} เท่า` : `max ${fmt(SLOT_META.maxWinX)}×`}
                    </span>
                  )}
                </div>
                <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 hidden flex-wrap items-center justify-center gap-1 [@media(min-height:640px)]:flex">
                  <span className="rounded-md bg-black/45 px-1.5 py-0.5 text-[9px] font-semibold text-white/35">
                    {th ? "ฆ้อง 3 ตัว → ฟรีสปิน 15" : "3 gongs → 15 free spins"}
                  </span>
                  <span className="rounded-md bg-black/45 px-1.5 py-0.5 text-[9px] font-semibold text-white/35">
                    {th ? "กรอบทอง = ไวลด์ + ตัวคูณ" : "gold frame = wild + multiplier"}
                  </span>
                </div>
                <div className="relative w-full rounded-lg bg-black/25 p-1 ring-1 ring-inset ring-gold/[0.09]" style={{ aspectRatio: "5 / 3" }}>
                {anticipating && (
                  <div className="pointer-events-none absolute inset-0 z-20 animate-pulse rounded-2xl ring-2 ring-inset ring-gold/70" />
                )}

                {fsIntro && (
                  <div className="absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden rounded-2xl bg-black/85 backdrop-blur-[2px]">
                    {coins.map((c) => (
                      <span
                        key={c.id}
                        className="pointer-events-none absolute bottom-0 h-6 w-6 rounded-full bg-gold/80 blur-[0.5px]"
                        style={{
                          left: `${c.x}%`,
                          animation: `coinpop 1100ms ease-out ${c.d}ms forwards`,
                          transform: `scale(${c.s})`,
                        }}
                      />
                    ))}
                    <div className="relative animate-[pulse_900ms_ease-in-out_infinite] text-center">
                      <div className="font-display text-3xl font-black tracking-tight text-gold drop-shadow-[0_0_30px_rgba(245,194,75,0.6)] sm:text-5xl">
                        {th ? "ฟรีสปิน!" : "FREE SPINS!"}
                      </div>
                      <div className="mt-1 font-mono text-lg font-extrabold text-white sm:text-2xl">
                        {fsTotal} {th ? "หมุน" : "spins"}
                      </div>
                      <div className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">
                        {th ? "ตัวคูณที่เก็บได้สะสมจนจบฟีเจอร์" : "collected multipliers stack until the end"}
                      </div>
                    </div>
                  </div>
                )}

                {activeHit && !popping && (
                  <svg
                    viewBox="0 0 500 300"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                  >
                    <polyline
                      points={lineCells(activeHit)
                        .map((c) => {
                          const [r, row] = c.split("-").map(Number);
                          return `${((r + 0.5) / 5) * 500},${((row + 0.5) / 3) * 300}`;
                        })
                        .join(" ")}
                      fill="none"
                      stroke="rgba(245,194,75,0.95)"
                      strokeWidth={5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ filter: "drop-shadow(0 0 6px rgba(245,194,75,0.75))" }}
                    />
                  </svg>
                )}

                <div className="grid aspect-[5/3] w-full grid-cols-5 gap-1">
                  {Array.from({ length: 5 }).map((_, reel) => (
                    <div key={reel} className="flex flex-col gap-1">
                      {Array.from({ length: 3 }).map((__, row) => {
                        const spinning = phase === "spinning";
                        const isLanded = landed.has(reel) || phase === "free" || phase === "settle";
                        const cell = cellAt(grid, reel, row);
                        const lit = phase !== "spinning" && !popping && litCells.has(`${reel}-${row}`);
                        const bust = popping && litCells.has(`${reel}-${row}`);
                        return (
                          <div
                            key={row}
                            className={cn(
                              "relative aspect-square overflow-hidden rounded-[10px] border transition-all duration-300",
                              lit
                                ? "border-gold/70 bg-gold/[0.12] shadow-[0_0_26px_-6px_rgba(245,194,75,0.9)]"
                                : "border-white/[0.05] bg-black/55",
                              bust && "scale-75 opacity-0",
                              spinning && "-translate-y-0.5",
                            )}
                          >
                            {spinning || !isLanded ? (
                              <RandomCell />
                            ) : (
                              <div
                                className={cn(
                                  "h-full w-full p-1 transition-transform duration-200",
                                  lit && "scale-[1.05]",
                                  !popping && "animate-[slotdrop_260ms_ease-out]",
                                )}
                              >
                                <CellImage code={cell} framed={isFramed(cell)} glowing={lit} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                </div>
              </div>

              {/* the ladder the multiplier rides up — read it, don't guess it */}
              <div className="mt-1.5 shrink-0 rounded-xl border border-white/[0.06] bg-black/40 px-2 py-1.5">
                <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-[0.16em] text-white/30">
                  <span>{th ? "ตัวคูณที่เก็บได้" : "collected"}</span>
                  <span className="text-gold/60">
                    {th ? "เพดาน" : "cap"} ×{ladderMax}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1">
                  {[1, 2, 5, 8, 10, 25, 50, 100].map((v) => {
                    const on = chainMult >= v;
                    const now = v === ladderStops.filter((n) => n <= chainMult).pop();
                    return (
                      <span
                        key={v}
                        className={cn(
                          "flex h-5 flex-1 items-center justify-center rounded-md font-mono text-[9px] font-extrabold transition",
                          now
                            ? "bg-gold text-ink shadow-[0_0_12px_rgba(245,194,75,0.55)]"
                            : on
                              ? "bg-gold/20 text-gold/80"
                              : "bg-white/[0.05] text-white/25",
                        )}
                      >
                        ×{v}
                      </span>
                    );
                  })}
                </div>
              </div>

              {burst && (
                <span
                  key={burst.id}
                  className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-full border border-gold/60 bg-gold px-2 py-0.5 font-mono text-[11px] font-extrabold text-ink shadow-[0_0_18px_rgba(245,194,75,0.8)]"
                  style={{ animation: "coinpop 900ms ease-out forwards" }}
                >
                  +×{burst.n}
                </span>
              )}

            </div>

            {/* what just happened, and why */}
            <div className="relative flex min-h-[38px] shrink-0 items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-center">
              {phase !== "idle" && (
                <button
                  type="button"
                  onClick={stop}
                  className="absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded-md border border-white/15 bg-black/60 px-2 py-0.5 text-[9px] font-semibold text-white/65 transition hover:bg-black/85 hover:text-white"
                >
                  {th ? "ข้าม" : "skip"}
                </button>
              )}
              {phase === "idle" && !result && (
                <span className="text-[11px] text-white/35">
                  {th ? "กดหมุนเพื่อเริ่ม" : "Press spin to start"}
                </span>
              )}
              {phase === "idle" && result && receipt && receipt.win > 0 && (
                <div className="flex flex-col items-center leading-tight">
                  <span className="flex items-center gap-1.5 text-gold">
                    <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-gold/50">
                      {th ? "รอบนี้" : "this spin"}
                    </span>
                    <span className="font-mono text-[15px] font-black tabular-nums">{fmt(receipt.win)}</span>
                    <span className="rounded bg-gold/10 px-1 font-mono text-[9px] font-bold text-gold/80">
                      ×{receipt.mult < 10 ? receipt.mult.toFixed(1) : Math.round(receipt.mult)}
                    </span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 text-[10px] text-white/35">
                    <span>{th ? `น้ำตก ${receipt.cascades}` : `${receipt.cascades} cascades`}</span>
                    <span className="text-white/15">·</span>
                    <span>{th ? `${receipt.lines} ไลน์` : `${receipt.lines} lines`}</span>
                    {receipt.fsSpins > 0 && (
                      <>
                        <span className="text-white/15">·</span>
                        <span className="text-gold/60">{th ? `ฟรีสปิน ${receipt.fsSpins}` : `${receipt.fsSpins} FS`}</span>
                      </>
                    )}
                  </span>
                </div>
              )}
              {phase === "idle" && result && receipt && receipt.win === 0 && (
                <span className="text-[11px] text-white/35">{th ? "ไม่ได้รางวัลรอบนี้" : "No win this time"}</span>
              )}
              {phase === "spinning" && (
                <span className="text-[11px] text-white/45">{th ? "กำลังหมุน…" : "Spinning…"}</span>
              )}
              {(phase === "reveal" || phase === "settle") && (
                <span className="text-[11px] text-white/45">{th ? "น้ำตกกำลังไหล…" : "Cascading…"}</span>
              )}
              {phase === "free" && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-gold">
                  <Wand2 className="h-3.5 w-3.5" />
                  {th ? `ฟรีสปิน ×${chainMult}` : `Free spin ×${chainMult}`}
                </span>
              )}
            </div>
          </div>
        </div>

        <aside className="hidden w-52 shrink-0 flex-col gap-2 self-center xl:flex">
          <div className="rounded-xl border border-white/[0.07] bg-black/35 p-3">
            <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-gold/70">
              {th ? "วิธีเล่น" : "How it plays"}
            </div>
            <ul className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed text-white/45">
              <li>{th ? "ชนะแล้วสัญลักษณ์แตก · ตัวที่เหลือตกลงมาเติมใหม่" : "Wins burst, survivors drop, the grid refills."}</li>
              <li>{th ? "กรอบทองติดรางวัล = ไวลด์ + เก็บตัวคูณ" : "A winning gold frame turns wild and banks its multiplier."}</li>
              <li>{th ? "ตัวคูณที่เก็บได้คูณยอดทั้งสปินตอนจบ" : "Collected multipliers apply to the whole spin at the end."}</li>
              <li>{th ? "ฆ้อง 3 ตัวเปิดฟรีสปิน 15 หมุน" : "3 gongs open 15 free spins."}</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setShowInfo(true)}
            className="rounded-xl border border-gold/25 bg-gold/[0.07] px-3 py-2 text-[11px] font-bold text-gold transition hover:bg-gold/[0.14]"
          >
            {th ? "ดูกติกาและอัตราจ่ายทั้งหมด" : "Full rules & paytable"}
          </button>
        </aside>
      </main>

      {/* ── the dock: stake, buy, spin, and the three toggles ── */}
      <footer className="relative z-20 shrink-0 border-t border-white/[0.07] bg-[#080a10]/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[560px] flex-col gap-1.5 px-2.5 sm:max-w-[620px] sm:px-0">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.16em] text-white/30">
              {th ? "เดิมพัน" : "stake"}
            </span>
            <div className="flex flex-1 items-center gap-1">
              {SLOT_META.stakes.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setStake(v)}
                  disabled={busy}
                  aria-pressed={stake === v}
                  className={cn(
                    "min-h-8 flex-1 rounded-lg border font-mono text-[10px] font-bold transition disabled:opacity-40",
                    stake === v
                      ? "border-gold/60 bg-gold/15 text-gold"
                      : "border-white/[0.07] bg-black/40 text-white/45 hover:text-white",
                  )}
                >
                  {fmt(v)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmBuy(true)}
              disabled={!canBuy}
              className="flex h-14 w-[68px] shrink-0 flex-col items-center justify-center rounded-xl border border-gold/35 bg-gold/[0.09] leading-none text-gold transition hover:bg-gold/[0.16] disabled:opacity-35"
            >
              <Wand2 className="h-4 w-4" />
              <span className="mt-1 text-[9px] font-bold">{th ? "ซื้อฟรีสปิน" : "Buy FS"}</span>
              <span className="mt-0.5 font-mono text-[9px] font-bold opacity-80">
                {fmt(stake * SLOT_META.buyCostX)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => spin(false)}
              disabled={!canSpin}
              className="flex h-14 flex-1 flex-col items-center justify-center rounded-xl bg-gradient-to-b from-[#ffdc7a] via-[#f0b73f] to-[#cf8c1d] font-display leading-none text-[#2a1608] shadow-[0_12px_30px_-12px_rgba(245,194,75,0.9)] transition active:scale-[0.985] disabled:opacity-40"
            >
              <span className="text-[17px] font-black tracking-tight">
                {busy ? (th ? "กำลังเล่น…" : "In play…") : th ? "หมุน" : "SPIN"}
              </span>
              <span className="mt-0.5 font-mono text-[10px] font-bold opacity-70">
                {fmt(spinCost)} {th ? "พอยต์" : "pts"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAnte((v) => !v)}
              disabled={busy || auto > 0}
              aria-pressed={ante}
              aria-label={th ? "เดิมพัน Ante +26%" : "Ante bet +26%"}
              className={cn(
                "flex h-14 w-11 shrink-0 flex-col items-center justify-center rounded-xl border leading-none transition disabled:opacity-40",
                ante ? "border-gold/50 bg-gold/15 text-gold" : "border-white/10 bg-black/40 text-white/40",
              )}
            >
              <Sparkles className="h-4 w-4" />
              <span className="mt-1 font-mono text-[9px] font-bold">1.26</span>
            </button>

            <button
              type="button"
              onClick={() => setTurbo((v) => !v)}
              aria-pressed={turbo}
              aria-label={th ? "โหมดเร็ว" : "Turbo"}
              className={cn(
                "flex h-14 w-11 shrink-0 flex-col items-center justify-center rounded-xl border leading-none transition",
                turbo ? "border-gold/50 bg-gold/15 text-gold" : "border-white/10 bg-black/40 text-white/40",
              )}
            >
              <Zap className="h-4 w-4" />
              <span className="mt-1 text-[8px] font-bold">{th ? "เร็ว" : "fast"}</span>
            </button>

            <button
              type="button"
              onClick={() => (auto > 0 ? stop() : startAuto(25))}
              disabled={!canSpin && auto === 0}
              aria-label={th ? "อัตโนมัติ" : "Autoplay"}
              className={cn(
                "flex h-14 w-11 shrink-0 flex-col items-center justify-center rounded-xl border leading-none transition disabled:opacity-40",
                auto > 0 ? "border-red-400/40 bg-red-500/15 text-red-300" : "border-white/10 bg-black/40 text-white/40",
              )}
            >
              <span className="font-mono text-[13px] font-black leading-none">{auto > 0 ? auto : "25"}</span>
              <span className="mt-1 text-[8px] font-bold">{th ? "ออโต้" : "auto"}</span>
            </button>
          </div>

          {!profile && (
            <p className="rounded-lg border border-white/[0.07] bg-black/30 px-2 py-1 text-center text-[10px] text-white/45">
              {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง" : "Sign in to play with real points"}
            </p>
          )}
          {enabled === false && (
            <p className="rounded-lg border border-amber-300/25 bg-amber-400/[0.07] px-2 py-1 text-center text-[10px] text-amber-200/85">
              {th ? "สล็อตปิดปรับปรุงชั่วคราว" : "The slot is paused"}
            </p>
          )}
        </div>
      </footer>

      {/* ── buy confirmation: no purchase without a yes ── */}
      {confirmBuy && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-gold/25 bg-[#101219] shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3">
              <Wand2 className="h-4 w-4 text-gold" />
              <h2 className="font-display text-sm font-extrabold">{th ? "ซื้อฟรีสปิน" : "Buy free spins"}</h2>
            </div>
            <div className="px-4 py-3 text-[12px] leading-relaxed text-white/65">
              {th ? (
                <>
                  จ่าย <b className="text-gold">{fmt(stake * SLOT_META.buyCostX)} พอยต์</b> ({SLOT_META.buyCostX} เท่าของเดิมพัน{" "}
                  {fmt(stake)}) เพื่อเข้าฟรีสปินทันที <b className="text-white/85">อย่างน้อย 15 หมุน</b> · ฆ้องเพิ่มอีก 2 หมุนต่อตัว ·
                  ตัวคูณที่เก็บได้ไม่รีเซ็ตจนจบฟีเจอร์
                </>
              ) : (
                <>
                  Pay <b className="text-gold">{fmt(stake * SLOT_META.buyCostX)} points</b> ({SLOT_META.buyCostX}× the{" "}
                  {fmt(stake)} stake) to enter free spins now — <b className="text-white/85">at least 15 spins</b>, +2 per extra gong,
                  collected multipliers never reset.
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 px-4 pb-2 text-[11px]">
              <div className="rounded-lg bg-black/40 px-2.5 py-1.5">
                <div className="text-[9px] uppercase tracking-wider text-white/30">{th ? "ราคา" : "price"}</div>
                <div className="font-mono font-bold text-white/85">{fmt(stake * SLOT_META.buyCostX)}</div>
              </div>
              <div className="rounded-lg bg-black/40 px-2.5 py-1.5">
                <div className="text-[9px] uppercase tracking-wider text-white/30">{th ? "คงเหลือหลังซื้อ" : "after"}</div>
                <div className="font-mono font-bold text-white/85">
                  {typeof balance === "number" ? fmt(Math.max(0, balance - stake * SLOT_META.buyCostX)) : "—"}
                </div>
              </div>
            </div>
            <div className="flex gap-2 p-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmBuy(false)}
                className="h-11 flex-1 rounded-xl border border-white/12 bg-white/[0.04] text-[12px] font-bold text-white/70 transition hover:bg-white/10"
              >
                {th ? "ยกเลิก" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmBuy(false);
                  void spin(true);
                }}
                className="h-11 flex-1 rounded-xl bg-gradient-to-b from-[#ffdc7a] via-[#f0b73f] to-[#cf8c1d] font-display text-[13px] font-black text-[#2a1608] transition active:scale-[0.985]"
              >
                {th ? "ยืนยันซื้อ" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {fsSummary !== null && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-[2px]">
          <div className="text-center">
            <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-white/45">
              {th ? "จบฟีเจอร์" : "feature complete"}
            </div>
            <div className="mt-2 font-display text-4xl font-black text-gold drop-shadow-[0_0_30px_rgba(245,194,75,0.55)] sm:text-6xl">
              {fmt(fsSummary)}
            </div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.25em] text-white/50">
              {th ? "จากฟรีสปิน" : "from free spins"}
            </div>
          </div>
        </div>
      )}

      {tier && (
        <div
          role="button"
          tabIndex={0}
          aria-label={th ? "ปิดการฉลองรางวัล" : "Dismiss the win"}
          onClick={dismissCelebration}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " " || e.key === "Escape") dismissCelebration();
          }}
          className="fixed inset-0 z-[60] flex cursor-pointer items-center justify-center"
        >
          <div className="absolute inset-0 bg-black/82 backdrop-blur-[3px]" />
          <div
            className="absolute h-[22rem] w-[22rem] rounded-full blur-[80px] sm:h-[30rem] sm:w-[30rem]"
            style={{ background: tier.accent, animation: "tierglow 1.8s ease-in-out infinite" }}
          />
          <div className="relative rounded-3xl border border-white/10 bg-black/45 px-8 py-7 text-center shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] backdrop-blur-sm sm:px-14 sm:py-10">
            <div
              className="font-display text-6xl font-black tracking-tight sm:text-8xl"
              style={{
                color: tier.accent,
                animation: "tierpop 620ms cubic-bezier(.2,1.4,.4,1) both",
                textShadow: `0 0 48px ${tier.accent}80`,
              }}
            >
              {th ? tier.th : tier.en}
            </div>
            <div className="mt-4 font-mono text-4xl font-extrabold tabular-nums text-white sm:text-6xl">
              {fmt(shownWin)}
            </div>
            <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
              {th ? "พอยต์" : "pts"} · ×{Math.round(tier.mult * 10) / 10} {th ? "ของเดิมพัน" : "stake"}
            </div>
            <div className="mt-7 text-[11px] font-semibold text-white/60">
              {th ? "แตะเพื่อไปต่อ" : "tap to continue"}
            </div>
          </div>
        </div>
      )}

      {/* ── rules sheet ── */}
      {showInfo && (
        <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center">
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#0b0d13] sm:rounded-3xl">
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div>
                <h2 className="font-display text-sm font-extrabold">
                  {th ? "กติกาและอัตราจ่าย" : "Rules & paytable"}
                </h2>
                <p className="text-[10px] text-white/35">
                  {th
                    ? `${SLOT_META.lines} เพย์ไลน์ · ไวลด์แทนได้ทุกสัญลักษณ์ยกเว้นฆ้อง`
                    : `${SLOT_META.lines} lines · wild substitutes everything but the gong`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label={th ? "ปิด" : "Close"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-white/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
              {/* how to read the cabinet */}
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  {
                    th: "น้ำตก (cascade)",
                    en: "Cascading reels",
                    body: th
                      ? "สัญลักษณ์ที่ชนะถูกเก็บออก ตัวที่เหลือตกลงมาและเติมใหม่ แล้วตรวจซ้ำจนกว่าจะไม่ชนะ"
                      : "Winning symbols are removed, the rest drop and refill, and the grid is checked again.",
                  },
                  {
                    th: "กรอบทอง + ตัวคูณ",
                    en: "Gold frames",
                    body: th
                      ? "รีล 2–4 มีกรอบทอง ×2 ถึง ×100 · กรอบทองที่ติดรางวัลจะกลายเป็นไวลด์และเก็บตัวคูณเข้ารวมทั้งสปิน"
                      : "Reels 2–4 can land gold-framed, ×2–×100; a framed symbol that wins turns wild and its multiplier is collected for the whole spin.",
                  },
                  {
                    th: "ซื้อฟรีสปิน",
                    en: "Buy free spins",
                    body: th
                      ? `จ่าย ${SLOT_META.buyCostX} เท่าของเดิมพัน เข้าฟรีสปินทันทีอย่างน้อย 15 หมุน · มีกล่องยืนยันก่อนตัดพอยต์ทุกครั้ง`
                      : `Pay ${SLOT_META.buyCostX}× the stake for at least 15 free spins — always behind a confirmation.`,
                  },
                  {
                    th: "เดิมพัน Ante (+26%)",
                    en: "Ante bet (+26%)",
                    body: th
                      ? "จ่ายเพิ่ม 26% ต่อหมุน เพื่อให้ฆ้องออกบ่อยขึ้นราว 32% — คุ้มก็ต่อเมื่อตามหาฟีเจอร์"
                      : "Pay 26% more per spin for roughly 32% more gongs — worth it only if you are hunting the feature.",
                  },
                  {
                    th: "ออโต้ 25",
                    en: "Autoplay",
                    body: th
                      ? "กดครั้งแรกเริ่ม 25 หมุนอัตโนมัติ กดอีกครั้งเพื่อหยุด · รางวัลใหญ่จะหยุดรอให้ดูจนจบ"
                      : "One tap runs 25 spins, tap again to stop; a big win pauses the run until you dismiss it.",
                  },
                  {
                    th: "โหมดเร็ว",
                    en: "Turbo",
                    body: th
                      ? "ย่นเวลาทุกจังหวะลงเหลือราว 62% — ค่าที่ตั้งไว้จะถูกจำไว้ครั้งต่อไป"
                      : "Compresses every beat to about 62%; the setting is remembered next visit.",
                  },
                ].map((f) => (
                  <div key={f.en} className="rounded-xl border border-white/[0.07] bg-black/30 p-2.5">
                    <div className="text-[11px] font-bold text-gold/90">{th ? f.th : f.en}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/45">{f.body}</p>
                  </div>
                ))}
              </div>

              <h3 className="mt-4 text-[11px] font-bold uppercase tracking-wider text-white/40">
                {th ? "อัตราจ่าย (เท่าของเดิมพัน)" : "Paytable (× stake)"}
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SLOT_SYMBOLS.map((s) => (
                  <div key={s.code} className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-black/25 p-2">
                    <div className="h-9 w-9 shrink-0 rounded-md bg-black/50 p-0.5">
                      <CellImage code={s.code} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-white/80">{th ? s.th : s.en}</div>
                      <div className="font-mono text-[10px] tabular-nums text-white/40">
                        {s.pays.map((p) => `${p}×`).join(" · ")}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="mt-4 text-[11px] font-bold uppercase tracking-wider text-white/40">
                {th ? "เพย์ไลน์ทั้ง 20" : "All 20 paylines"}
              </h3>
              <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-5">
                {SLOT_LINES.map((line, i) => (
                  <svg key={i} viewBox="0 0 50 30" className="h-8 w-full rounded bg-black/40 p-0.5">
                    <polyline
                      points={line
                        .split("")
                        .map((row, r) => `${5 + r * 10},${5 + (Number(row) - 1) * 10}`)
                        .join(" ")}
                      fill="none"
                      stroke="rgba(245,194,75,0.75)"
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                  </svg>
                ))}
              </div>

              <p className="mt-3 text-[10px] leading-relaxed text-white/30">
                {th
                  ? `ฆ้อง 3/4/5 ตัว → ฟรีสปิน 15/17/19 หมุน (+2 ต่อฆ้องที่เกินมา) · ระหว่างฟีเจอร์รับเพิ่มได้ถึง 40 หมุน · กำไรสูงสุด ${fmt(SLOT_META.maxWinX)} เท่าของเดิมพัน · พอยต์ในเกมล้วน ไม่มีการจัดส่งของจริง · ผลทุกหมุนตัดสินบนเซิร์ฟเวอร์ · RTP ออกแบบ ${SLOT_META.rtp.toFixed(1)}% วัดจริง ${SLOT_META.measured.rtp.toFixed(1)}% จาก ${fmt(SLOT_META.measured.spins)} สปิน`
                  : `3/4/5 gongs → 15/17/19 free spins (+2 per extra) · retriggers up to 40 · wins capped at ${fmt(SLOT_META.maxWinX)}× stake · game points only, nothing is shipped · every spin settles server-side · RTP ${SLOT_META.rtp.toFixed(1)}% designed, ${SLOT_META.measured.rtp.toFixed(1)}% measured over ${fmt(SLOT_META.measured.spins)} spins`}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
