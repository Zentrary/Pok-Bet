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
  SLOT_LINES,
  SLOT_META,
  SLOT_SYMBOLS,
  cellAt,
  lineCells,
  multiplierForSpin,
  type SlotGridResult,
  type SlotSpinResult,
} from "@/lib/slot";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useRoundHistory } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * The slot board.
 *
 * Everything that decides money happens in Postgres — this file only performs the round the
 * server already settled. Three things follow from that:
 *
 *   1. the free-spin sequence arrives as a finished list, so the board replays it instead of
 *      asking for spin after spin (a refresh cannot lose or duplicate part of a feature);
 *   2. an interrupted animation is never an interrupted round — the round is committed with the
 *      first request, and the idempotency key is only cleared once the result is on screen;
 *   3. presentation cannot change the outcome, so the animation is free to be as loud as it likes.
 */

const TURBO = 0.55;

type Phase = "idle" | "spinning" | "reveal" | "free" | "settle";

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** the "clatter" frame: a cheap random glyph, no state, no timers to clean up */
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

function CellImage({ code, dim, glowing }: { code: string; dim?: boolean; glowing?: boolean }) {
  const sym = SLOT_BY_CODE[code];
  if (!sym) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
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
  );
}

/** Operator switch, read once from the maths schema (fails open: the RPC is the real gate). */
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

/** Ticks a number up so a win reads as it lands instead of snapping. */
function useCountUp(target: number, ms = 480) {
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

/** Counting gongs on the reels the player can already see — the anticipation cue. */
function scatterReels(grid: string[]) {
  const reels: number[] = [];
  for (let r = 0; r < 5; r++) {
    if (grid[r * 3] === "gong" || grid[r * 3 + 1] === "gong" || grid[r * 3 + 2] === "gong") reels.push(r);
  }
  return reels;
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
  const [winLines, setWinLines] = useState<SlotGridResult["lines"]>([]);
  const [expanded, setExpanded] = useState<number[]>([]);
  const [theme, setTheme] = useState<SlotGridResult>({ win: 0, scatter: 0, lines: [] });
  const [displayWin, setDisplayWin] = useState(0);
  const [fsIndex, setFsIndex] = useState(0);
  const [fsTotal, setFsTotal] = useState(0);
  const [fsMult, setFsMult] = useState<number>(SLOT_META.ladder.start);
  const [fsRunning, setFsRunning] = useState(0);
  const [scatterCount, setScatterCount] = useState(0);
  const [anticipating, setAnticipating] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const [auto, setAuto] = useState(0);
  const [tier, setTier] = useState<{ th: string; en: string; accent: string; mult: number } | null>(null);
  const [result, setResult] = useState<SlotSpinResult | null>(null);

  const run = useRef(0);
  const autoRef = useRef(0);
  const spinRef = useRef<(buy: boolean) => void>(() => {});
  const turboRef = useRef(false);
  turboRef.current = turbo;

  const busy = phase !== "idle";
  const ms = useCallback((n: number) => Math.round(n * (turboRef.current ? TURBO : 1)), []);
  const balance = wallet ?? (profile ? null : 0);
  const canSpin = !!profile && !busy && (balance === null || balance >= stake);
  const canBuy = !!profile && !busy && (balance === null || balance >= stake * SLOT_META.buyCostX);
  const shownWin = useCountUp(displayWin);

  /** one line at a time, so the eye can follow the trace */
  const [activeLine, setActiveLine] = useState(0);
  useEffect(() => {
    if (winLines.length <= 1) {
      setActiveLine(0);
      return;
    }
    const id = window.setInterval(() => setActiveLine((i) => (i + 1) % winLines.length), 780);
    return () => window.clearInterval(id);
  }, [winLines]);

  const litCells = useMemo(() => {
    if (winLines.length === 0) return new Set<string>();
    const hit = winLines[activeLine] ?? winLines[0];
    return new Set(lineCells(hit));
  }, [winLines, activeLine, activeLine]);

  const activeHit = winLines[activeLine];

  const playResult = useCallback(
    async (res: SlotSpinResult) => {
      const my = ++run.current;
      const alive = () => my === run.current;
      const buy = res.buy;

      setWinLines([]);
      setExpanded([]);
      setScatterCount(0);
      setFsTotal(0);
      setFsRunning(0);
      setFsIndex(0);
      setFsMult(res.ladder?.start ?? SLOT_META.ladder.start);

      // ── base spin ──
      setPhase("reveal");
      setGrid(res.base_grid);
      setLanded(new Set());
      const seen = scatterReels(res.base_grid);
      const anticipation = !buy && seen.length === 2 && seen[3] !== 0 && seen[4] !== 0;
      for (let reel = 0; reel < 5; reel++) {
        if (!alive()) return;
        if (reel === 4 && anticipation) {
          setAnticipating(true);
          sfx.tick();
          await sleep(ms(1000));
          setAnticipating(false);
          if (!alive()) return;
        }
        setLanded((prev) => new Set(prev).add(reel));
        if (reel < 4) sfx.tick();
        await sleep(ms(115));
      }
      if (!alive()) return;
      const baseWin = Number(res.base?.win ?? 0);
      setTheme(res.base);
      setWinLines(res.base?.lines ?? []);
      setScatterCount(Number(res.base?.scatter ?? 0));
      setDisplayWin(baseWin);
      if (baseWin > 0) sfx.win();
      await sleep(ms(760));
      if (!alive()) return;

      const spins = res.free_spins ?? [];
      if (spins.length === 0) {
        finish(res, baseWin);
        return;
      }

      // ── free spins: the server already played them ──
      setPhase("free");
      setFsTotal(spins.length);
      setFsRunning(baseWin);
      let acc = baseWin;
      for (let i = 0; i < spins.length; i++) {
        if (!alive()) return;
        const spin = spins[i];
        setFsIndex(i + 1);
        setFsMult(Number(spin.mult ?? multiplierForSpin(i)));
        setGrid(spin.grid);
        setLanded(new Set([0, 1, 2, 3, 4]));
        setExpanded((spin.wild_reels ?? []).map((r) => r - 1));
        setWinLines(spin.lines ?? []);
        setScatterCount(Number(spin.scatter ?? 0));
        setDisplayWin(Number(spin.win ?? 0));
        if (Number(spin.win ?? 0) > 0) sfx.win();
        acc += Number(spin.win ?? 0);
        setFsRunning(acc);
        await sleep(ms(660));
      }
      if (!alive()) return;
      setPhase("settle");
      await sleep(ms(360));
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
    setExpanded([]);
    setDisplayWin(total);
    if (typeof res.balance === "number") setWallet(res.balance);
    const mult = total / Math.max(1, res.stake);
    const hit = SLOT_META.tiers.find((t) => mult >= t.at);
    if (hit) {
      setTier({ ...hit, mult });
      sfx.win(true);
      window.setTimeout(() => setTier(null), 2600);
    }
    reload();
    // autoplay: fire the next round once this one has fully settled
    if (autoRef.current > 0) {
      autoRef.current -= 1;
      setAuto(autoRef.current);
      window.setTimeout(() => {
        if (autoRef.current >= 0) spinRef.current(false);
      }, 420);
    }
  };

  const spin = useCallback(
    async (buy: boolean) => {
      if (!profile || busy) return;
      const price = buy ? stake * SLOT_META.buyCostX : stake;
      if (typeof balance === "number" && balance < price) {
        push(th ? "พอยต์ไม่พอสำหรับเดิมพันนี้" : "Not enough points for this stake", "error");
        autoRef.current = 0;
        setAuto(0);
        return;
      }
      setShowInfo(false);
      setDisplayWin(0);
      setTier(null);
      setPhase("spinning");
      const idem = `${buy ? "b" : "s"}-${uid()}`;
      const started = Date.now();
      const { data, error } = await supabase.rpc("tcg_slot_spin", {
        p_stake: stake,
        p_idem: idem,
        p_buy: buy,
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
      // keep the whole settled round in state before the animation starts: the free-spin HUD
      // reads each spin's win from it, and a mid-animation stop still has the real numbers
      setResult(res);
      const wait = Math.max(0, ms(1250) - (Date.now() - started));
      await sleep(wait);
      void playResult(res);
    },
    [balance, busy, ms, playResult, profile, push, stake, th],
  );

  spinRef.current = (buy: boolean) => void spin(buy);

  // stop everything on unmount so a route change cannot leave a loop running
  useEffect(() => {
    return () => {
      run.current += 1;
      autoRef.current = 0;
    };
  }, []);

  const startAuto = (n: number) => {
    if (busy) return;
    autoRef.current = n;
    setAuto(n);
    void spin(false);
  };

  const stop = () => {
    autoRef.current = 0;
    setAuto(0);
    if (phase === "free" || phase === "reveal" || phase === "settle") {
      run.current += 1;
      const res = result;
      setPhase("idle");
      setAnticipating(false);
      setLanded(new Set([0, 1, 2, 3, 4]));
      if (res) {
        setGrid(res.base_grid);
        setDisplayWin(Number(res.total_win ?? 0));
        if (typeof res.balance === "number") setWallet(res.balance);
        reload();
      }
    }
  };

  const ladderSteps = useMemo(() => {
    const out: number[] = [];
    for (let m = SLOT_META.ladder.start; m <= SLOT_META.ladder.cap; m++) out.push(m);
    return out;
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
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
                ? `สล็อต 5×3 · ${SLOT_META.lines} เพย์ไลน์ · RTP ${SLOT_META.rtp.toFixed(1)}% · สูงสุด ${fmt(SLOT_META.maxWinX)} เท่า`
                : `5×3 slot · ${SLOT_META.lines} lines · RTP ${SLOT_META.rtp.toFixed(1)}% · max ${fmt(SLOT_META.maxWinX)}×`}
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
        <Card className="relative overflow-hidden p-0">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 0%, rgba(220,38,38,0.18), transparent 55%), radial-gradient(circle at 50% 120%, rgba(245,194,75,0.10), transparent 55%)",
            }}
          />

          <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
              <Sparkles className="h-3.5 w-3.5 text-gold/70" />
              {phase === "free"
                ? `${th ? "ฟรีสปิน" : "Free spins"} ${fsIndex}/${fsTotal}`
                : th
                  ? "มังกรทองคำ"
                  : "Golden Dragon"}
            </div>
            <div className="flex items-center gap-3">
              {scatterCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gold/25 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold">
                  {scatterCount}/3 {th ? "ฆ้อง" : "gongs"}
                </span>
              )}
              <div className="font-mono text-sm font-bold tabular-nums text-gold">
                {fmt(phase === "free" ? fsRunning : shownWin)}
              </div>
            </div>
          </div>

          {/* free-spin ladder */}
          {phase === "free" && (
            <div className="relative flex items-center justify-center gap-1.5 border-b border-white/[0.05] bg-black/25 px-3 py-1.5">
              {ladderSteps.map((m) => (
                <span
                  key={m}
                  className={cn(
                    "rounded-md px-2 py-0.5 font-mono text-[11px] font-bold transition",
                    m === fsMult ? "bg-gold text-ink shadow-[0_0_14px_-2px_rgba(245,194,75,0.8)]" : "text-white/30",
                  )}
                >
                  ×{m}
                </span>
              ))}
              <span className="ml-2 text-[10px] text-white/30">
                {th ? "ตัวคูณเพิ่มทุก 6 สปิน" : "goes up every 6 spins"}
              </span>
            </div>
          )}

          <div className="relative px-3 py-4 sm:px-5 sm:py-5">
            <div
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-[#0a0b10] p-1.5 transition-colors duration-300 sm:p-2",
                anticipating ? "border-gold/60 shadow-[0_0_40px_-10px_rgba(245,194,75,0.9)]" : "border-white/10",
              )}
            >
              {/* payline traces */}
              {activeHit && (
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
                {Array.from({ length: 5 }).map((_, reel) => {
                  const isWildReel = expanded.includes(reel);
                  return (
                    <div key={reel} className="flex flex-col gap-1 sm:gap-1.5">
                      {Array.from({ length: 3 }).map((__, row) => {
                        const spinning = phase === "spinning";
                        const isLanded = landed.has(reel) || phase === "free" || phase === "settle";
                        const lit = phase !== "spinning" && litCells.has(`${reel}-${row}`);
                        return (
                          <div
                            key={row}
                            className={cn(
                              "relative aspect-square overflow-hidden rounded-lg border transition-all duration-300",
                              lit
                                ? "border-gold/70 bg-gold/10 shadow-[0_0_24px_-6px_rgba(245,194,75,0.85)]"
                                : "border-white/[0.06] bg-black/50",
                              isWildReel && "border-gold/40 bg-gold/[0.06]",
                              spinning && "-translate-y-0.5",
                            )}
                          >
                            {spinning || !isLanded ? (
                              <RandomCell />
                            ) : (
                              <div className={cn("h-full w-full p-1", lit && "scale-[1.06]", isWildReel && "animate-pulse")}>
                                <CellImage code={cellAt(grid, reel, row)} glowing={lit || isWildReel} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-3 flex min-h-[1.5rem] items-center justify-center text-center text-[12px] text-white/45">
              {phase === "idle" && !result && (th ? "กดหมุนเพื่อเริ่ม" : "Press spin to start")}
              {phase === "idle" && result && (
                Number(result.total_win) > 0 ? (
                  <span className="text-gold">
                    {th ? `ได้ ${fmt(Number(result.total_win))} พอยต์` : `Won ${fmt(Number(result.total_win))} points`}
                  </span>
                ) : (
                  <span>{th ? "ไม่ได้รางวัลรอบนี้" : "No win this time"}</span>
                )
              )}
              {phase === "spinning" && (th ? "กำลังหมุน…" : "Spinning…")}
              {(phase === "reveal" || phase === "settle") && !anticipating && (th ? "…" : "…")}
              {anticipating && <span className="text-gold">{th ? "ลุ้นอยู่…" : "Anticipation…"}</span>}
              {phase === "free" && (
                <span className="inline-flex items-center gap-2 text-gold">
                  <Wand2 className="h-3.5 w-3.5" />
                  {th
                    ? `ฟรีสปิน ×${fsMult} · ${fmt(Number(result?.free_spins?.[fsIndex - 1]?.win ?? 0))}`
                    : `Free spin ×${fsMult} · ${fmt(Number(result?.free_spins?.[fsIndex - 1]?.win ?? 0))}`}
                </span>
              )}
            </div>
          </div>

          {(phase === "free" || phase === "reveal") && (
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
            <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-white">
              {typeof balance === "number" ? fmt(balance) : "—"}
            </div>

            <div className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-white/35">
              {th ? "เดิมพันต่อหมุน" : "Stake per spin"}
            </div>
            <div className="mt-1.5 grid grid-cols-5 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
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

            <Button onClick={() => spin(false)} disabled={!canSpin} className="mt-3 w-full">
              {busy
                ? th
                  ? "กำลังเล่น…"
                  : "In play…"
                : `${th ? "หมุน" : "Spin"} · ${fmt(stake)} ${th ? "พอยต์" : "pts"}`}
            </Button>

            <button
              type="button"
              onClick={() => spin(true)}
              disabled={!canBuy}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gold/30 bg-gold/[0.08] px-3 py-2.5 text-xs font-bold text-gold transition hover:bg-gold/[0.14] disabled:opacity-40"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {th
                ? `ซื้อฟรีสปิน ${SLOT_META.buyCostX} เท่า · ${fmt(stake * SLOT_META.buyCostX)}`
                : `Buy free spins ${SLOT_META.buyCostX}× · ${fmt(stake * SLOT_META.buyCostX)}`}
            </button>

            {/* autoplay + turbo */}
            <div className="mt-3 grid grid-cols-[1fr_auto] items-center gap-2">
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
                ? `พอยต์ในเกมล้วน ไม่มีการจัดส่งของจริง · ผลทุกหมุนตัดสินบนเซิร์ฟเวอร์ · RTP ${SLOT_META.rtp.toFixed(1)}%`
                : `Game points only — nothing is shipped · every spin settles server-side · RTP ${SLOT_META.rtp.toFixed(1)}%`}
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

      {/* win curtain */}
      {tier && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" />
          <div className="relative animate-[pulse_1.6s_ease-in-out_infinite] text-center">
            <div
              className="font-display text-5xl font-black tracking-tight drop-shadow-[0_0_40px_rgba(245,194,75,0.55)] sm:text-7xl"
              style={{ color: tier.accent }}
            >
              {th ? tier.th : tier.en}
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white sm:text-4xl">
              {fmt(displayWin)} {th ? "พอยต์" : "pts"}
            </div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.25em] text-gold/70">
              ×{Math.round(tier.mult * 10) / 10} {th ? "ของเดิมพัน" : "stake"}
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

          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {[
              {
                th: "ไวลด์ขยายกลางรีล",
                en: "Expanding wild",
                body: th
                  ? "ในฟรีสปิน ถ้าไวลด์ลงรีลกลาง รีลกลางทั้งรีลกลายเป็นไวลด์"
                  : "During free spins a wild on the middle reel expands to fill the whole reel.",
              },
              {
                th: "ตัวคูณไต่ขั้น",
                en: "Multiplier ladder",
                body: th
                  ? `ฟรีสปินเริ่มที่ ×${SLOT_META.ladder.start} และเพิ่มขึ้นทีละขั้นทุก ${SLOT_META.ladder.step} สปิน สูงสุด ×${SLOT_META.ladder.cap}`
                  : `Free spins start at ×${SLOT_META.ladder.start} and step up every ${SLOT_META.ladder.step} spins, up to ×${SLOT_META.ladder.cap}.`,
              },
              {
                th: "ซื้อฟรีสปิน",
                en: "Buy the feature",
                body: th
                  ? `จ่าย ${SLOT_META.buyCostX} เท่าของเดิมพันเพื่อเข้าฟรีสปินทันที (RTP ของโหมดซื้อ ≈ 96%)`
                  : `Pay ${SLOT_META.buyCostX}× the stake to enter free spins immediately (buy RTP ≈ 96%).`,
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
              ? `ฆ้อง 3/4/5 ตัวที่ไหนก็ได้ → ฟรีสปิน 10/15/20 หมุน · ระหว่างฟรีสปินได้ฆ้องครบ 3 อีกครั้งรับเพิ่ม 5 หมุน (สูงสุด 40) · กำไรสูงสุด ${fmt(SLOT_META.maxWinX)} เท่าของเดิมพัน`
              : `3/4/5 gongs anywhere → 10/15/20 free spins; 3 gongs during the feature adds 5 more (max 40) · wins are capped at ${fmt(SLOT_META.maxWinX)}× stake`}
          </p>
        </Card>
      )}
    </div>
  );
}
