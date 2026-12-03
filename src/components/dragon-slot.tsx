"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Coins, Info, Sparkles, Wand2, Zap } from "lucide-react";
import { ArcadeHistory, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/components/page-title";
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
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useRoundHistory } from "@/lib/use-game-config";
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
  const { rows, reload } = useRoundHistory("slot", profile?.id ?? null);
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
  useEffect(() => {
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
    reload();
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
        reload();
      }
    }
  };

  /** how far the collected multiplier has climbed, against the biggest frame value ×100 */
  const ladderMax = 100;
  const meterPct = Math.min(100, Math.round((Math.max(1, chainMult) / ladderMax) * 100));

  return (
    <div className="mx-auto w-full max-w-6xl px-2 pb-24 pt-5 sm:px-6 sm:pt-8 lg:pb-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Link
            href="/games"
            aria-label={th ? "กลับหน้าเกม" : "Back to games"}
            className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">
              {th ? SLOT_META.nameTh : SLOT_META.nameEn}
            </h1>
            <p className="mt-0.5 text-sm text-white/40">
              {th
                ? `สล็อต 5×3 · ${SLOT_META.lines} เพย์ไลน์ · น้ำตก + ตัวคูณไต่ขั้น · RTP ${SLOT_META.rtp.toFixed(1)}% · สูงสุด ${fmt(SLOT_META.maxWinX)} เท่า`
                : `5×3 · ${SLOT_META.lines} lines · cascades + multiplier ladder · RTP ${SLOT_META.rtp.toFixed(1)}% · max ${fmt(SLOT_META.maxWinX)}×`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowInfo((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <Info className="h-3.5 w-3.5" />
          {th ? "กติกาและอัตราจ่าย" : "Rules & paytable"}
        </button>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* ── machine ── */}
        <Card
          className={cn(
            "relative overflow-hidden p-0",
            shake && "animate-[slotshake_520ms_ease-in-out]",
          )}
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 0%, rgba(220,38,38,0.18), transparent 55%), radial-gradient(circle at 50% 120%, rgba(245,194,75,0.10), transparent 55%)",
            }}
          />

          {/* top strip: feature counter + multiplier ladder + running win */}
          <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
              <Sparkles className="h-3.5 w-3.5 text-gold/70" />
              {phase === "free"
                ? `${th ? "ฟรีสปิน" : "Free spins"} ${fsIndex}/${fsTotal}`
                : th
                  ? "มังกรทองคำ"
                  : "Golden Dragon"}
            </div>
            <div className="flex items-center gap-2">
              {scatterCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/25 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold">
                  {scatterCount}/3 {th ? "ฆ้อง" : "gongs"}
                </span>
              )}
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition",
                  cascadeIdx > 0 ? "bg-gold text-ink" : "bg-white/[0.06] text-white/40",
                )}
                title={th ? "ตัวคูณน้ำตก" : "cascade multiplier"}
              >
                ×{chainMult}
                <span className="text-[9px] font-semibold opacity-70">
                  {cascadeIdx > 0 ? `/ ${ladderMax}` : ""}
                </span>
              </span>
              <div
                className={cn(
                  "font-mono font-extrabold tabular-nums text-gold transition-all duration-300",
                  (phase === "free" ? fsRunning : shownWin) > 0 ? "text-base drop-shadow-[0_0_10px_rgba(245,194,75,0.55)]" : "text-sm opacity-50",
                )}
                title={th ? "รางวัลรอบนี้" : "this round"}
              >
                {fmt(phase === "free" ? fsRunning : shownWin)}
              </div>
            </div>
          </div>

          {/* ladder meter: how far up the chain we are, and the cap for this mode */}
          <div className="relative flex items-center gap-2 border-b border-white/[0.05] bg-black/20 px-3 py-1.5">
            <span className="text-[9px] font-bold uppercase tracking-wider text-white/25">
              {th ? "ตัวคูณที่เก็บได้" : "collected"}
            </span>
            <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-gold shadow-[0_0_8px_rgba(245,194,75,0.6)] transition-all duration-500"
                style={{ width: `${meterPct}%` }}
              />
            </div>
            <span className="font-mono text-[10px] font-bold tabular-nums text-gold/80">
              ×{chainMult}
            </span>
          </div>

          {burst && (
            <span
              key={burst.id}
              className="pointer-events-none absolute left-1/2 top-14 z-30 -translate-x-1/2 rounded-full border border-gold/60 bg-gold px-2 py-0.5 font-mono text-[11px] font-extrabold text-ink shadow-[0_0_18px_rgba(245,194,75,0.8)]"
              style={{ animation: "coinpop 900ms ease-out forwards" }}
            >
              +×{burst.n}
            </span>
          )}

          {/* cascade counter */}
          {(phase === "reveal" || phase === "free" || phase === "settle") && cascadeIdx > 0 && (
            <div className="relative flex items-center justify-center gap-2 border-b border-white/[0.05] bg-black/25 px-3 py-1 text-[10px] text-white/35">
              <span className="font-semibold text-gold/80">
                {th ? `น้ำตกเทิร์น ${cascadeIdx}` : `cascade ${cascadeIdx}`}
              </span>
              <span>·</span>
              <span>{th ? `ตัวคูณ ×${chainMult}` : `multiplier ×${chainMult}`}</span>
              <span>·</span>
              <span>{th ? `เพดาน ×${ladderMax}` : `cap ×${ladderMax}`}</span>
            </div>
          )}

          <div className="relative px-2 py-3 sm:px-5 sm:py-5">
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0a0b10] p-1.5 sm:p-2">
              {anticipating && (
                <div className="pointer-events-none absolute inset-0 z-20 animate-pulse rounded-2xl ring-2 ring-inset ring-gold/60" />
              )}

              {fsIntro && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden rounded-2xl bg-black/80 backdrop-blur-[2px]">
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

              <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                {Array.from({ length: 5 }).map((_, reel) => (
                  <div key={reel} className="flex flex-col gap-1 sm:gap-1.5">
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
                            "relative aspect-square overflow-hidden rounded-lg border transition-all duration-300",
                            lit
                              ? "border-gold/70 bg-gold/10 shadow-[0_0_24px_-6px_rgba(245,194,75,0.85)]"
                              : "border-white/[0.06] bg-black/50",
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
                                lit && "scale-[1.06]",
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

            <div className="mt-3 flex min-h-[1.5rem] items-center justify-center text-center text-[12px] text-white/45">
              {phase === "idle" && !result && (th ? "กดหมุนเพื่อเริ่ม" : "Press spin to start")}
              {phase === "idle" && result && receipt && receipt.win > 0 && (
                <>
                  <span className="flex items-center gap-1.5 text-gold">
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold/50">
                      {th ? "รอบนี้" : "this spin"}
                    </span>
                    <span className="font-mono text-base font-extrabold tabular-nums">
                      {fmt(receipt.win)}
                    </span>
                    <span className="text-[11px] text-gold/70">{th ? "พอยต์" : "pts"}</span>
                    <span className="rounded bg-gold/10 px-1.5 py-[1px] font-mono text-[10px] font-bold leading-relaxed text-gold/80">
                      ×{receipt.mult < 10 ? receipt.mult.toFixed(1) : Math.round(receipt.mult)}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center justify-center gap-x-1.5 text-[11px] text-white/40">
                    <span>{th ? `น้ำตก ${receipt.cascades} ขั้น` : `${receipt.cascades} cascade${receipt.cascades === 1 ? "" : "s"}`}</span>
                    <span className="text-white/15">·</span>
                    <span>{th ? `${receipt.lines} ไลน์` : `${receipt.lines} line${receipt.lines === 1 ? "" : "s"}`}</span>
                    {receipt.fsSpins > 0 && (
                      <>
                        <span className="text-white/15">·</span>
                        <span className="text-gold/60">
                          {th ? `ฟรีสปิน ${receipt.fsSpins}` : `${receipt.fsSpins} free spins`}
                        </span>
                      </>
                    )}
                  </span>
                </>
              )}
              {phase === "idle" && result && receipt && receipt.win === 0 && (
                <span>{th ? "ไม่ได้รางวัลรอบนี้" : "No win this time"}</span>
              )}
              {phase === "spinning" && (th ? "กำลังหมุน…" : "Spinning…")}
              {(phase === "reveal" || phase === "settle") && (
                <span>{th ? "น้ำตกกำลังไหล…" : "Cascading…"}</span>
              )}
              {winLines.length > 1 && (phase === "reveal" || phase === "free") && (
                <span className="font-mono text-[11px] text-gold/70">
                  {th ? "เพย์ไลน์" : "line"} {activeLine + 1}/{winLines.length}
                </span>
              )}
              {phase === "free" && (
                <span className="inline-flex items-center gap-2 text-gold">
                  <Wand2 className="h-3.5 w-3.5" />
                  {th ? `ฟรีสปิน ×${chainMult}` : `Free spin ×${chainMult}`}
                </span>
              )}
            </div>
          </div>

          {phase !== "idle" && (
            <button
              type="button"
              onClick={stop}
              className="absolute bottom-2 right-2 z-30 rounded-lg border border-white/15 bg-black/70 px-3 py-1.5 text-[11px] font-semibold text-white/80 transition hover:bg-black/90"
            >
              {th ? "ข้าม" : "Skip"}
            </button>
          )}
        </Card>

        {/* ── bet panel ── */}
        <div className="flex flex-col gap-3">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
              <Coins className="h-3.5 w-3.5 text-gold/70" />
              {th ? "ยอดพอยต์" : "Balance"}
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 lg:hidden">
              {SLOT_META.stakes.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setStake(v)}
                  disabled={busy}
                  aria-pressed={stake === v}
                  className={cn(
                    "min-h-9 rounded-lg px-1 py-1.5 font-mono text-[10px] font-bold transition disabled:opacity-50",
                    stake === v ? "bg-violet text-white" : "text-white/50",
                  )}
                >
                  {fmt(v)}
                </button>
              ))}
            </div>
            <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-white">
              {typeof balance === "number" ? fmt(balance) : "—"}
            </div>

            <div className="mt-3 hidden text-[11px] font-semibold uppercase tracking-wider text-white/35 lg:block">
              {th ? "เดิมพันต่อหมุน" : "Stake per spin"}
            </div>
            <div className="mt-1.5 hidden grid-cols-5 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 lg:grid">
              {SLOT_META.stakes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStake(s)}
                  disabled={busy}
                  aria-pressed={stake === s}
                  className={cn(
                    "rounded-lg px-1 py-2 font-mono text-[11px] font-bold transition disabled:opacity-50 max-sm:min-h-11",
                    stake === s ? "bg-violet text-white" : "text-white/50 hover:bg-white/5 hover:text-white",
                  )}
                >
                  {fmt(s)}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAnte((v) => !v)}
              aria-pressed={ante}
              className={cn(
                "mt-3 hidden w-full items-center justify-between rounded-xl border px-3 py-2 text-[11px] font-bold transition lg:flex",
                ante
                  ? "border-gold/40 bg-gold/[0.12] text-gold"
                  : "border-white/10 bg-black/30 text-white/45 hover:text-white",
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                {th ? "เดิมพันแบบ Ante (+26%)" : "Ante bet (+26%)"}
              </span>
              <span className="font-mono text-[10px]">
                {ante ? `${fmt(spinCost)}` : `${th ? "ฆ้อง +32%" : "gongs +32%"}`}
              </span>
            </button>
            <Button onClick={() => spin(false)} disabled={!canSpin} className="mt-3 hidden w-full lg:flex">
              {busy
                ? th
                  ? "กำลังเล่น…"
                  : "In play…"
                : `${th ? "หมุน" : "Spin"} · ${fmt(spinCost)} ${th ? "พอยต์" : "pts"}`}
            </Button>

            <button
              type="button"
              onClick={() => spin(true)}
              disabled={!canBuy}
              className="mt-2 hidden w-full items-center justify-center gap-2 rounded-xl border border-gold/30 lg:flex bg-gold/[0.08] px-3 py-2.5 text-xs font-bold text-gold transition hover:bg-gold/[0.14] disabled:opacity-40"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {th
                ? `ซื้อฟรีสปิน ${SLOT_META.buyCostX} เท่า · ${fmt(stake * SLOT_META.buyCostX)}`
                : `Buy free spins ${SLOT_META.buyCostX}× · ${fmt(stake * SLOT_META.buyCostX)}`}
            </button>

            <div className="mt-3 hidden grid-cols-[1fr_auto] items-center gap-2 lg:grid">
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                {auto > 0 ? (
                  <button
                    type="button"
                    onClick={stop}
                    className="w-full rounded-lg bg-red-500/15 px-2 py-1.5 text-[11px] font-bold text-red-300"
                  >
                    {th ? `หยุด (เหลือ ${auto})` : `Stop (${auto} left)`}
                  </button>
                ) : (
                  [10, 25, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => startAuto(n)}
                      disabled={!canSpin}
                      className="flex-1 rounded-lg px-1 py-1.5 font-mono text-[11px] font-bold text-white/45 transition hover:bg-white/5 hover:text-white disabled:opacity-40"
                    >
                      ×{n}
                    </button>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => setTurbo((v) => !v)}
                aria-pressed={turbo}
                className={cn(
                  "inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition",
                  turbo
                    ? "border-gold/40 bg-gold/15 text-gold"
                    : "border-white/10 bg-black/30 text-white/45 hover:text-white",
                )}
              >
                <Zap className="h-3.5 w-3.5" />
                {th ? "เร็ว" : "Turbo"}
              </button>
            </div>

            {!profile && (
              <p className="mt-3 rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 text-center text-xs text-white/50">
                {th ? "เข้าสู่ระบบเพื่อเล่นสล็อตด้วยพอยต์จริง" : "Sign in to play the slot with real points"}
              </p>
            )}
            {enabled === false && (
              <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/[0.07] px-3 py-2 text-center text-xs text-amber-200/85">
                {th ? "สล็อตปิดปรับปรุงชั่วคราว" : "The slot is paused"}
              </p>
            )}
            <p className="mt-3 text-center text-[11px] leading-relaxed text-white/30">
              {th
                ? `พอยต์ในเกมล้วน ไม่มีการจัดส่งของจริง · ผลทุกหมุนตัดสินบนเซิร์ฟเวอร์ · RTP ออกแบบ ${SLOT_META.rtp.toFixed(1)}% · วัดจริง ${SLOT_META.measured.rtp.toFixed(1)}% จาก ${fmt(SLOT_META.measured.spins)} สปิน`
                : `Game points only — nothing is shipped · every spin settles server-side · RTP ${SLOT_META.rtp.toFixed(1)}% designed · ${SLOT_META.measured.rtp.toFixed(1)}% measured over ${fmt(SLOT_META.measured.spins)} spins`}
            </p>
          </Card>

          <ArcadeHistory
            rows={rows}
            th={th}
            detail={(row) => {
              const d = row.detail as { total_win?: number } | null;
              return `${fmt(Number(row.stake_value))} → ${fmt(Number(d?.total_win ?? row.payout_value ?? 0))}`;
            }}
          />
        </div>
      </div>

      {/* phones: stake, buy feature and spin live within thumb reach */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0a0b12]/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-md items-center gap-2">
          <button
            type="button"
            onClick={() => spin(true)}
            disabled={!canBuy}
            aria-label={th ? "ซื้อฟรีสปิน" : "Buy free spins"}
            className="flex h-12 shrink-0 flex-col items-center justify-center rounded-xl border border-gold/30 bg-gold/[0.08] px-3 leading-none text-gold transition disabled:opacity-40"
          >
            <Wand2 className="h-4 w-4" />
            <span className="mt-0.5 font-mono text-[9px] font-bold">×{SLOT_META.buyCostX}</span>
          </button>
          <button
            type="button"
            onClick={() => spin(false)}
            disabled={!canSpin}
            className="h-12 flex-1 rounded-xl bg-violet font-display text-sm font-extrabold text-white shadow-[0_6px_20px_-6px_rgba(124,92,255,0.8)] transition active:scale-[0.98] disabled:opacity-40"
          >
            {busy ? (th ? "กำลังเล่น…" : "In play…") : `${th ? "หมุน" : "Spin"} · ${fmt(spinCost)}`}
          </button>
          <button
            type="button"
            onClick={() => setAnte((v) => !v)}
            aria-pressed={ante}
            aria-label={th ? "เดิมพัน Ante" : "Ante bet"}
            className={cn(
              "flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-xl border font-mono text-[9px] font-bold leading-none transition",
              ante ? "border-gold/40 bg-gold/15 text-gold" : "border-white/10 bg-black/40 text-white/45",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="mt-0.5">1.26</span>
          </button>
          <button
            type="button"
            onClick={() => setTurbo((v) => !v)}
            aria-label={th ? "โหมดเร็ว" : "Turbo"}
            aria-pressed={turbo}
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition",
              turbo
                ? "border-gold/40 bg-gold/15 text-gold"
                : "border-white/10 bg-black/40 text-white/45",
            )}
          >
            <Zap className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => (auto > 0 ? stop() : startAuto(25))}
            disabled={!canSpin && auto === 0}
            aria-label={th ? "อัตโนมัติ" : "Autoplay"}
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border font-mono text-[10px] font-bold transition disabled:opacity-40",
              auto > 0
                ? "border-red-400/40 bg-red-500/15 text-red-300"
                : "border-white/10 bg-black/40 text-white/45",
            )}
          >
            {auto > 0 ? auto : "A"}
          </button>
        </div>
      </div>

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
          className="fixed inset-0 z-40 flex cursor-pointer items-center justify-center"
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

      {showInfo && (
        <Card className="mt-4 p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold">
              {th ? "อัตราจ่าย (เท่าของเดิมพัน)" : "Paytable (× stake)"}
            </h2>
            <span className="text-[11px] text-white/35">
              {th
                ? `${SLOT_META.lines} เพย์ไลน์ · ไวลด์แทนได้ทุกสัญลักษณ์ยกเว้นฆ้อง`
                : `${SLOT_META.lines} lines · wild substitutes all but the gong`}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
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

          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                th: "น้ำตก (cascade)",
                en: "Cascading reels",
                body: th
                  ? "สัญลักษณ์ที่ชนะถูกเก็บออก ตัวที่เหลือตกลงมาและเติมใหม่ แล้วตรวจซ้ำจนกว่าจะไม่ชนะ"
                  : "Winning symbols are removed, the rest drop and refill, and the grid is checked again.",
              },
              {
                th: "ตัวคูณบนกรอบทอง",
                en: "Frame multipliers",
                body: th
                  ? `กรอบทองอาจพกตัวคูณ ×2 ถึง ×100 · เก็บเมื่อกรอบทองนั้นติดรางวัล แล้วรวมกันคูณกับยอดทั้งสปินตอนจบ`
                  : `A frame can carry ×2–×100 · its value is collected only when that framed symbol wins, then the summed multiplier is applied to the whole spin at the end.`,
              },
              {
                th: "กรอบทอง",
                en: "Gold frames",
                body: th
                  ? "รีล 2–4 มีกรอบทอง ถ้ากรอบทองติดรางวัลจะกลายเป็นไวลด์แล้วอยู่ต่อ ไม่ถูกลบ"
                  : "Reels 2–4 can land gold-framed; a framed symbol that wins turns wild and stays on the grid.",
              },
              {
                th: "ซื้อฟรีสปิน",
                en: "Buy the feature",
                body: th
                  ? `จ่าย ${SLOT_META.buyCostX} เท่าของเดิมพัน เข้าฟรีสปินทันที`
                  : `Pay ${SLOT_META.buyCostX}× the stake to enter free spins immediately.`,
              },
            ].map((f) => (
              <div key={f.en} className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
                <div className="text-[11px] font-bold text-gold/90">{th ? f.th : f.en}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-white/40">{f.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/25 p-3">
            <div className="text-[11px] font-bold text-white/60">{th ? "เพย์ไลน์ทั้ง 20" : "All 20 paylines"}</div>
            <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-10">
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
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-white/35">
            {th
              ? `ฆ้อง 3/4/5 ตัว → ฟรีสปิน 15/17/19 หมุน และได้เพิ่ม 2 หมุนต่อฆ้องที่เกินมา · ระหว่างฟีเจอร์ได้ฆ้องอีกครั้งรับเพิ่มสูงสุด 40 หมุน · ตัวคูณที่เก็บได้ไม่รีเซ็ตจนจบฟีเจอร์ · กำไรสูงสุด ${fmt(SLOT_META.maxWinX)} เท่าของเดิมพัน`
              : `Feature lands on ${SLOT_META.measured.fsRate.toFixed(2)}% of spins · any win ${SLOT_META.measured.hitRate.toFixed(0)}% · 3/4/5 gongs → 15/17/19 free spins, +2 per extra gong · retriggers up to 40 spins · collected multipliers never reset inside the feature · wins are capped at ${fmt(SLOT_META.maxWinX)}× stake`}
          </p>
        </Card>
      )}
    </div>
  );
}
