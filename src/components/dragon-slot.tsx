"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Coins, Info, Sparkles, Wand2 } from "lucide-react";
import { ArcadeHistory, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/components/page-title";
import {
  SLOT_BY_CODE,
  SLOT_META,
  SLOT_SYMBOLS,
  cellAt,
  type SlotSpinResult,
} from "@/lib/slot";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useRoundHistory } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

const REVEAL_MS = 1300; // reels clatter, then lock one column at a time
const FS_STEP_MS = 620;

type Phase = "idle" | "spinning" | "reveal" | "free" | "settle";

function RandomCell() {
  // the "clatter" frame: a cheap random glyph, no state, no timers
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
        glowing && "drop-shadow-[0_0_18px_rgba(245,194,75,0.85)]",
      )}
    />
  );
}

/** Ticks a number up so a win reads as it lands instead of snapping. */
function useCountUp(target: number, ms = 520) {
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

/** Operator switch, read once from the maths schema (fails open: the RPC is the real gate). */
function useSlotEnabled() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase
      .rpc("tcg_slot_public_info")
      .then(({ data }) => {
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
  const [result, setResult] = useState<SlotSpinResult | null>(null);
  const [displayWin, setDisplayWin] = useState(0);
  const [fsIndex, setFsIndex] = useState(0);
  const [fsTotal, setFsTotal] = useState(0);
  const [fsRunningWin, setFsRunningWin] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [landedRows, setLandedRows] = useState<Set<number>>(new Set());
  const [bigWin, setBigWin] = useState(0);

  const skipRef = useRef(false);
  const timers = useRef<number[]>([]);
  const operationKey = useRef<string | null>(null);

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const busy = phase !== "idle";
  const cost = stake * (phase === "idle" ? 1 : 1);
  const balance = wallet ?? (profile ? null : 0);
  const canSpin = !!profile && !busy && (balance === null || balance >= stake);
  const canBuy = !!profile && !busy && (balance === null || balance >= stake * SLOT_META.buyCostX);

  /** Highlight the cells the winning lines pass through. */
  const highlight = useMemo(() => {
    const lines = result?.base?.lines ?? [];
    const cells = new Set<string>();
    lines.forEach((l) => {
      const pattern = LINES[l.line - 1] ?? "";
      for (let r = 0; r < l.count && r < 5; r++) {
        const row = Number(pattern[r] ?? "1") - 1;
        cells.add(`${r}-${row}`);
      }
    });
    return cells;
  }, [result]);

  const revealBase = useCallback(
    (res: SlotSpinResult) => {
      setPhase("reveal");
      setGrid(res.base_grid);
      // cascade the columns in so the grid reads as a reels-stop, not a jump cut
      for (let c = 0; c < 5; c++) {
        timers.current.push(
          window.setTimeout(() => {
            setLandedRows((prev) => new Set(prev).add(c));
            sfx.tick();
          }, c * 130),
        );
      }
      const baseWin = Number(res.base?.win ?? 0);
      timers.current.push(
        window.setTimeout(() => {
          setDisplayWin(baseWin);
          if (baseWin > 0) sfx.win();
        }, 5 * 130 + 120),
      );

      const spins = res.free_spins ?? [];
      if (spins.length === 0) {
        timers.current.push(
          window.setTimeout(() => {
            setPhase("idle");
            if (typeof res.balance === "number") setWallet(res.balance);
            if (baseWin >= res.stake * 20) {
              setBigWin(baseWin);
              sfx.win(true);
              window.setTimeout(() => setBigWin(0), 2600);
            }
            reload();
          }, 5 * 130 + 520),
        );
        return;
      }

      // free spins: play them one by one from the sequence the server already settled
      timers.current.push(
        window.setTimeout(() => {
          setPhase("free");
          setFsTotal(spins.length);
          setFsRunningWin(baseWin);
          setFsIndex(0);
          skipRef.current = false;
          spins.forEach((spin, i) => {
            timers.current.push(
              window.setTimeout(() => {
                setFsIndex(i + 1);
                setGrid(spin.grid);
                setLandedRows(new Set());
                setDisplayWin(Number(spin.win ?? 0));
                if (Number(spin.win ?? 0) > 0) sfx.win();
                setFsRunningWin((prev) => prev + Number(spin.win ?? 0));
                if (i === spins.length - 1) {
                  timers.current.push(
                    window.setTimeout(() => {
                      setPhase("settle");
                      timers.current.push(
                        window.setTimeout(() => {
                          setPhase("idle");
                          setResult(res);
                          setGrid(res.base_grid);
                          setDisplayWin(Number(res.total_win ?? 0));
                          if (typeof res.balance === "number") setWallet(res.balance);
                          if (Number(res.total_win) >= res.stake * 20) {
                            setBigWin(Number(res.total_win));
                            sfx.win(true);
                            window.setTimeout(() => setBigWin(0), 2600);
                          }
                          reload();
                        }, 900),
                      );
                    }, 500),
                  );
                }
              }, 260 + i * FS_STEP_MS),
            );
          });
        }, 5 * 130 + 460),
      );
    },
    [reload, setWallet],
  );

  const spin = useCallback(
    async (buy: boolean) => {
      if (!profile || busy) return;
      const price = buy ? stake * SLOT_META.buyCostX : stake;
      if (typeof balance === "number" && balance < price) {
        push(th ? "พอยต์ไม่พอสำหรับเดิมพันนี้" : "Not enough points for this stake", "error");
        return;
      }
      clearTimers();
      setShowInfo(false);
      setResult(null);
      setDisplayWin(0);
      setFsTotal(0);
      setFsRunningWin(0);
      setFsIndex(0);
      setLandedRows(new Set());
      setBigWin(0);
      setPhase("spinning");

      const idem = operationKey.current ?? `${buy ? "b" : "s"}-${uid()}`;
      operationKey.current = idem;
      const started = Date.now();
      const { data, error } = await supabase.rpc("tcg_slot_spin", {
        p_stake: stake,
        p_idem: idem,
        p_buy: buy,
      });
      if (error) {
        operationKey.current = null;
        setPhase("idle");
        push(arcadeError(error, th), "error");
        sfx.error();
        return;
      }
      operationKey.current = null;
      const res = data as SlotSpinResult;
      setResult(res);

      // let the reels clatter for a beat even if the RPC came back instantly
      const wait = Math.max(0, REVEAL_MS - (Date.now() - started));
      timers.current.push(window.setTimeout(() => revealBase(res), wait));
    },
    [balance, busy, clearTimers, profile, push, revealBase, stake, th],
  );

  const skip = () => {
    if (!result) return;
    skipRef.current = true;
    clearTimers();
    // jump straight to the settled outcome the server already paid
    setGrid(result.base_grid);
    setPhase("idle");
    setFsTotal(0);
    setDisplayWin(Number(result.total_win ?? 0));
    if (typeof result.balance === "number") setWallet(result.balance);
    reload();
  };

  const shownWin = useCountUp(displayWin);
  const activeGrid = grid;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* header */}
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
          {th ? "อัตราจ่าย" : "Paytable"}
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

          {/* marquee: free-spin counter or the current win */}
          <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
              <Sparkles className="h-3.5 w-3.5 text-gold/70" />
              {phase === "free"
                ? `${th ? "ฟรีสปิน" : "Free spins"} ${fsIndex}/${fsTotal} · ×${SLOT_META.fsMultiplier}`
                : th
                  ? "มังกรทองคำ"
                  : "Golden Dragon"}
            </div>
            <div className="font-mono text-sm font-bold tabular-nums text-gold">
              {fmt(phase === "free" || phase === "settle" ? fsRunningWin : shownWin)}
            </div>
          </div>

          {/* the 5×3 field */}
          <div className="relative px-3 py-4 sm:px-5 sm:py-5">
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0a0b10] p-1.5 sm:p-2">
              <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-[2px] -translate-x-1/2 bg-gradient-to-b from-transparent via-gold/40 to-transparent" />
              <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                {Array.from({ length: 5 }).map((_, reel) => (
                  <div key={reel} className="flex flex-col gap-1 sm:gap-1.5">
                    {Array.from({ length: 3 }).map((__, row) => {
                      const isSpinning = phase === "spinning";
                      const landed = landedRows.has(reel) || phase === "free" || phase === "settle";
                      const lit = phase !== "spinning" && highlight.has(`${reel}-${row}`);
                      return (
                        <div
                          key={row}
                          className={cn(
                            "relative aspect-square overflow-hidden rounded-lg border transition-all duration-300",
                            lit ? "border-gold/70 bg-gold/10 shadow-[0_0_24px_-6px_rgba(245,194,75,0.8)]" : "border-white/[0.06] bg-black/50",
                            isSpinning && "-translate-y-0.5",
                          )}
                        >
                          {isSpinning || !landed ? (
                            <RandomCell />
                          ) : (
                            <div className={cn("h-full w-full p-1", lit && "scale-[1.06]")}>
                              <CellImage code={cellAt(activeGrid, reel, row)} glowing={lit} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* status line */}
            <div className="mt-3 flex min-h-[1.5rem] items-center justify-center text-center text-[12px] text-white/45">
              {phase === "idle" && !result && (th ? "กดหมุนเพื่อเริ่ม" : "Press spin to start")}
              {phase === "idle" && result && (Number(result.total_win) > 0
                ? th
                  ? `ได้ ${fmt(Number(result.total_win))} พอยต์`
                  : `Won ${fmt(Number(result.total_win))} points`
                : th
                  ? "ไม่ได้รางวัลรอบนี้"
                  : "No win this time")}
              {phase === "spinning" && (th ? "กำลังหมุน…" : "Spinning…")}
              {phase === "free" && (
                <span className="inline-flex items-center gap-2 text-gold">
                  <Wand2 className="h-3.5 w-3.5" />
                  {th ? `ฟรีสปิน ×${SLOT_META.fsMultiplier} กำลังเล่น…` : `Free spins ×${SLOT_META.fsMultiplier}…`}
                </span>
              )}
              {phase === "settle" && (th ? "สรุปผล…" : "Settling…")}
            </div>
          </div>

          {/* skip button while free spins play */}
          {phase === "free" && (
            <button
              type="button"
              onClick={skip}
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

            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-white/50">
              <span>{th ? "ต่อหมุน" : "Per spin"}</span>
              <span className="font-mono font-bold tabular-nums text-gold">{fmt(stake)}</span>
            </div>

            <Button onClick={() => spin(false)} disabled={!canSpin} className="mt-3 w-full">
              {busy ? (th ? "กำลังเล่น…" : "In play…") : `${th ? "หมุน" : "Spin"} · ${fmt(stake)} ${th ? "พอยต์" : "pts"}`}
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
              const d = row.detail as { total_win?: number; stake?: number; buy?: boolean } | null;
              return `${fmt(Number(row.stake_value))} → ${fmt(Number(d?.total_win ?? row.payout_value ?? 0))}`;
            }}
          />
        </div>
      </div>

      {/* big-win curtain: a round that paid 20× the stake or more gets its own beat */}
      {bigWin > 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
          <div className="relative animate-[pulse_1.6s_ease-in-out_infinite] text-center">
            <div className="font-display text-5xl font-black tracking-tight text-gold drop-shadow-[0_0_40px_rgba(245,194,75,0.55)] sm:text-7xl">
              {th ? "ชนะใหญ่" : "BIG WIN"}
            </div>
            <div className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-white sm:text-4xl">
              {fmt(bigWin)} {th ? "พอยต์" : "pts"}
            </div>
            <div className="mt-1 text-xs font-semibold uppercase tracking-[0.25em] text-gold/70">
              ×{Math.round((bigWin / Math.max(1, stake)) * 10) / 10} {th ? "ของเดิมพัน" : "stake"}
            </div>
          </div>
        </div>
      )}

      {/* paytable */}
      {showInfo && (
        <Card className="mt-4 p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-extrabold">{th ? "อัตราจ่าย (เท่าของเดิมพัน)" : "Paytable (× stake)"}</h2>
            <span className="text-[11px] text-white/35">
              {th ? `${SLOT_META.lines} เพย์ไลน์ · ไวลด์แทนได้ทุกสัญลักษณ์ยกเว้นฆ้อง` : `${SLOT_META.lines} lines · wild substitutes all but the gong`}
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
          <p className="mt-3 text-[11px] leading-relaxed text-white/35">
            {th
              ? `ฆ้อง 3/4/5 ตัวที่ไหนก็ได้ → ฟรีสปิน 10/15/20 หมุน ทุกหมุนคูณ ×${SLOT_META.fsMultiplier}, ระหว่างฟรีสปินได้ฆ้องครบ 3 อีกครั้งรับเพิ่ม 5 หมุน (สูงสุด 40) · กำไรสูงสุด ${fmt(SLOT_META.maxWinX)} เท่าของเดิมพัน`
              : `3/4/5 gongs anywhere → 10/15/20 free spins at ×${SLOT_META.fsMultiplier}; 3 gongs during the feature adds 5 more (max 40) · wins are capped at ${fmt(SLOT_META.maxWinX)}× stake`}
          </p>
        </Card>
      )}
    </div>
  );
}

/** must match public.tcg_slot_lines() in Postgres */
const LINES = [
  "11111", "22222", "33333", "12121", "32323", "21212", "23232", "11211", "33233", "22122",
  "12221", "21312", "12321", "31313", "13131", "21112", "23332", "12221", "32223", "21232",
];
