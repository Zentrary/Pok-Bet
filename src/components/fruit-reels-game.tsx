"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Coins, Info, Plus, Sparkles } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import {
  FRUIT_BY_ID,
  FRUIT_COINS,
  FRUIT_LINES,
  FRUIT_MAX_LINES,
  FRUIT_RTP,
  FRUIT_SYMBOLS,
  fruitCell,
  fruitLineCells,
  fruitLinePoints,
  type FruitSpinResult,
  type FruitSymbol,
} from "@/lib/fruit-reels";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

const START_GRID: FruitSymbol["id"][] = [
  "orange", "pear", "watermelon",
  "cherry", "seven", "bell",
  "coconut", "orange", "bar",
];

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Count-up is presentation only; the authoritative value is the RPC's total_win. */
function useCountUp(target: number, ms = 650) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (target === from.current) {
      setShown(target);
      return;
    }
    const started = performance.now();
    const start = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(start + (target - start) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

/**
 * Fruit Reels — a 3×3, five-line classic cabinet.
 *
 * The browser never chooses an outcome or a payout. It sends coin + line count + an
 * idempotency key to tcg_fruit_reels_spin and animates the grid the server returns. The
 * only random-looking client sequence is a decorative reel-spin blur shown while waiting;
 * it is discarded before the authoritative cells land.
 */
export function FruitReelsGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("fruit-reels", profile?.id ?? null);

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [coin, setCoin] = useState<number>(25);
  const [lines, setLines] = useState(5);
  const [grid, setGrid] = useState<FruitSymbol["id"][]>(START_GRID);
  const [preview, setPreview] = useState<FruitSymbol["id"][]>(START_GRID);
  const [phase, setPhase] = useState<"idle" | "spinning" | "settle">("idle");
  const [landed, setLanded] = useState(3);
  const [result, setResult] = useState<FruitSpinResult | null>(null);
  const [displayWin, setDisplayWin] = useState(0);
  const [rulesOpen, setRulesOpen] = useState(false);

  const lockRef = useRef(false);
  const operationKey = useRef<string | null>(null);
  const runRef = useRef(0);

  useEffect(() => {
    let alive = true;
    void supabase.rpc("tcg_fruit_reels_public_info").then(({ data, error }) => {
      if (!alive) return;
      // The server guard remains authoritative; a failed settings read must not brick the UI.
      setEnabled(error ? true : Boolean((data as { enabled?: boolean } | null)?.enabled ?? true));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      runRef.current += 1;
    };
  }, []);

  // CHANGED: decorative cycling only. It never feeds the RPC, the grid, or the win display.
  useEffect(() => {
    if (phase === "idle") return;
    const id = window.setInterval(() => {
      setPreview((current) =>
        current.map((_, index) => FRUIT_SYMBOLS[(index * 3 + Math.floor(Math.random() * 8)) % FRUIT_SYMBOLS.length].id),
      );
    }, 85);
    return () => window.clearInterval(id);
  }, [phase]);

  const cost = coin * lines;
  const balance = wallet ?? (profile ? null : 0);
  const canSpin =
    Boolean(profile) &&
    enabled !== false &&
    phase === "idle" &&
    (wallet === null || wallet >= cost);
  const shownWin = useCountUp(displayWin);

  const winningCells = useMemo(() => {
    if (!result || phase !== "idle") return new Set<string>();
    return new Set(result.hits.flatMap((hit) => fruitLineCells(hit)));
  }, [phase, result]);

  const spin = useCallback(async () => {
    if (!canSpin || lockRef.current) return;
    lockRef.current = true;
    const run = ++runRef.current;
    setPhase("spinning");
    setLanded(0);
    setResult(null);
    setDisplayWin(0);
    setRulesOpen(false);
    setPreview(grid);
    sfx.bet();

    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const started = Date.now();
    const { data, error } = await supabase.rpc("tcg_fruit_reels_spin", {
      p_coin: coin,
      p_lines: lines,
      p_idem: idem,
    });

    if (run !== runRef.current) return;
    if (error) {
      // Keep the key: a network failure may have reached the server, so retrying must be
      // idempotent rather than risking a second debit.
      lockRef.current = false;
      setPhase("idle");
      setLanded(3);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }

    operationKey.current = null;
    const payload = data as FruitSpinResult;
    const remaining = Math.max(0, 650 - (Date.now() - started));
    if (remaining) await sleep(remaining);
    if (run !== runRef.current) return;

    setGrid(payload.grid);
    setResult(payload);
    setPhase("settle");

    for (let column = 1; column <= 3; column += 1) {
      await sleep(170);
      if (run !== runRef.current) return;
      setLanded(column);
      sfx.spinTick();
    }
    // Let the third reel's landing animation finish before the result takes over.
    await sleep(220);
    if (run !== runRef.current) return;

    setDisplayWin(payload.total_win);
    if (typeof payload.balance === "number") setWallet(payload.balance);
    if (payload.total_win > 0) {
      payload.hits.slice(0, 5).forEach((_, index) => window.setTimeout(() => sfx.line(index), index * 90));
      if (payload.won) sfx.win(payload.total_win >= payload.cost * 10);
      else sfx.coin();
    } else {
      sfx.lose();
    }
    setPhase("idle");
    lockRef.current = false;
    void reloadHistory({ keepOnEmpty: true });
  }, [canSpin, coin, grid, lines, push, reloadHistory, setWallet, th]);

  // Space is the cabinet's physical spin button, except while typing or using a control.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
      event.preventDefault();
      void spin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spin]);

  const status =
    phase === "spinning"
      ? th ? "กำลังหมุน…" : "Spinning…"
      : phase === "settle"
        ? th ? "รีลกำลังหยุด" : "Reels stopping"
        : result
          ? result.total_win > 0
            ? th ? `ชนะ ${fmt(result.total_win)} พอยต์` : `Won ${fmt(result.total_win)} points`
            : th ? "รอบนี้ยังไม่中รางวัล — ลองใหม่อีกครั้ง" : "No win this spin — try again"
          : th ? "เลือกเหรียญและจำนวนเส้น แล้วกดหมุน" : "Choose coin and lines, then spin";

  return (
    <ArcadeLayout
      title={th ? "ฟรุต รีลส์" : "Fruit Reels"}
      sub={
        th
          ? "สล็อตคลาสสิก 3×3 · 5 เพย์ไลน์ · BAR ไวลด์ · เชอร์รีจ่ายตั้งแต่ 1 ตัว"
          : "Classic 3×3 · 5 paylines · BAR wilds · cherries pay from one"
      }
      stage={
        <div className="relative overflow-hidden px-3 py-6 sm:px-8 sm:py-8">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(90% 65% at 50% -10%, rgba(34,211,238,.15), transparent 62%), radial-gradient(80% 60% at 50% 115%, rgba(245,194,75,.13), transparent 65%)",
            }}
          />
          <div className="relative mx-auto w-full max-w-[570px]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <div className="font-display text-sm font-black uppercase tracking-[0.2em] text-gold">
                  Fruit Reels
                </div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/30">
                  3×3 · {lines} {th ? "ไลน์ที่เปิด" : lines === 1 ? "active line" : "active lines"}
                </div>
              </div>
              <div className="rounded-xl border border-gold/25 bg-black/35 px-3 py-1.5 text-right">
                <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/35">
                  {th ? "เดิมพันรอบนี้" : "Total bet"}
                </div>
                <div className="font-mono text-sm font-extrabold tabular-nums text-gold">{fmt(cost)}</div>
              </div>
            </div>

            <div
              className={cn(
                "relative rounded-[26px] border border-gold/25 bg-gradient-to-b from-[#27301f] via-[#141a15] to-[#090d0b] p-2 shadow-[0_30px_80px_-30px_rgba(0,0,0,.95)]",
                result && phase === "idle" && result.total_win >= cost * 10 && "fruit-win-glow",
              )}
            >
              <div className="relative grid aspect-[10/7] grid-cols-3 grid-rows-3 overflow-hidden rounded-[19px] border border-black/60 bg-[#0b100d]">
                {Array.from({ length: 9 }, (_, index) => {
                  const reel = index % 3;
                  const row = Math.floor(index / 3);
                  const columnSpinning = phase === "spinning" || (phase === "settle" && reel >= landed);
                  const symbolId = columnSpinning ? preview[index] : fruitCell(grid, reel, row);
                  const symbol = FRUIT_BY_ID[symbolId];
                  const cellKey = `${reel}-${row}`;
                  const winning = winningCells.has(cellKey);
                  return (
                    <div key={cellKey} className="relative min-h-0 min-w-0 p-1 sm:p-1.5">
                      <div
                        className={cn(
                          "relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border bg-gradient-to-b from-[#fff8dc] to-[#e8d9ad] shadow-[inset_0_2px_8px_rgba(0,0,0,.2)] transition",
                          winning
                            ? "border-gold shadow-[0_0_20px_rgba(245,194,75,.6),inset_0_0_0_2px_#f5c24b]"
                            : "border-[#6d5a31]/70",
                          columnSpinning && "fruit-reel-spinning",
                          !columnSpinning && phase === "settle" && "fruit-cell-land",
                        )}
                      >
                        <div className="pointer-events-none absolute inset-x-1 top-0 h-1/3 rounded-b-[50%] bg-white/35" />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={symbol.image}
                          alt={th ? symbol.th : symbol.en}
                          draggable={false}
                          className="relative h-full w-full object-contain p-1.5 sm:p-2"
                          style={{ imageRendering: "pixelated" }}
                        />
                      </div>
                    </div>
                  );
                })}

                <svg
                  aria-hidden
                  viewBox="0 0 300 210"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  {FRUIT_LINES.slice(0, lines).map((line, index) => {
                    const hit = result?.hits.find((item) => item.line === index + 1);
                    const active = phase === "idle" && Boolean(hit);
                    return (
                      <polyline
                        key={line.en}
                        points={fruitLinePoints(index)}
                        fill="none"
                        stroke={line.color}
                        strokeWidth={active ? 5 : 2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                        opacity={active ? 0.95 : 0.12}
                        className={active ? "fruit-line-hit" : undefined}
                      />
                    );
                  })}
                </svg>
              </div>
            </div>

            <div className="mt-3 flex min-h-8 items-center justify-center text-center">
              {result && phase === "idle" && result.total_win > 0 ? (
                <div className="fruit-result-pop flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-4 py-1.5">
                  <Sparkles className="h-4 w-4 text-gold" />
                  <span className="font-display text-sm font-extrabold text-gold">
                    {th ? "ชนะ" : "Win"} {fmt(shownWin)}
                  </span>
                  <span className="text-xs text-white/45">
                    {result.hits.length} {th ? "ไลน์" : result.hits.length === 1 ? "line" : "lines"}
                  </span>
                </div>
              ) : (
                <p className={cn("text-xs", phase === "idle" ? "text-white/40" : "text-cyan")}>{status}</p>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
              {FRUIT_LINES.map((line, index) => (
                <span
                  key={line.en}
                  className={cn(
                    "inline-flex items-center gap-1 text-[10px] font-medium transition",
                    index < lines ? "text-white/55" : "text-white/20",
                  )}
                >
                  <span
                    className="h-1.5 w-4 rounded-full"
                    style={{ backgroundColor: line.color, opacity: index < lines ? 0.9 : 0.2 }}
                  />
                  {index + 1} {th ? line.th : line.en}
                </span>
              ))}
            </div>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex items-stretch gap-2">
              <div className="min-w-0 flex-1">
                <BalanceLine balance={balance} demo={false} th={th} />
              </div>
              <Link
                href="/account/topup"
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-gold/25 bg-gold/10 px-3 text-xs font-bold text-gold transition hover:bg-gold/20"
              >
                <Plus className="h-3.5 w-3.5" />
                {th ? "เติม" : "Top up"}
              </Link>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span>{th ? "เหรียญต่อเส้น" : "Coin per line"}</span>
                <span className="font-mono text-sm font-bold text-gold">{fmt(coin)}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {FRUIT_COINS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={phase !== "idle"}
                    aria-pressed={coin === value}
                    onClick={() => {
                      sfx.click();
                      setCoin(value);
                    }}
                    className={cn(
                      "rounded-lg border py-1.5 font-mono text-xs font-bold transition disabled:opacity-40",
                      coin === value
                        ? "border-gold/60 bg-gold/15 text-gold"
                        : "border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    {fmt(value)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span>{th ? "เพย์ไลน์" : "Paylines"}</span>
                <span className="font-mono text-sm font-bold text-cyan">{lines} / {FRUIT_MAX_LINES}</span>
              </div>
              <div className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  disabled={phase !== "idle" || lines <= 1}
                  onClick={() => {
                    sfx.click();
                    setLines((value) => Math.max(1, value - 1));
                  }}
                  aria-label={th ? "ลดเพย์ไลน์" : "Fewer paylines"}
                  className="flex h-10 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-35"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
                <div className="grid flex-1 grid-cols-5 gap-1 rounded-xl border border-white/[0.07] bg-black/25 p-1">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={phase !== "idle"}
                      aria-pressed={lines === value}
                      onClick={() => {
                        sfx.click();
                        setLines(value);
                      }}
                      className={cn(
                        "rounded-lg py-1.5 font-mono text-xs font-bold transition disabled:opacity-40",
                        lines === value ? "bg-cyan text-ink" : "text-white/45 hover:bg-white/[0.07] hover:text-white",
                      )}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={phase !== "idle" || lines >= FRUIT_MAX_LINES}
                  onClick={() => {
                    sfx.click();
                    setLines((value) => Math.min(FRUIT_MAX_LINES, value + 1));
                  }}
                  aria-label={th ? "เพิ่มเพย์ไลน์" : "More paylines"}
                  className="flex h-10 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-35"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 text-xs">
              <span className="text-white/40">{th ? "รวมเดิมพัน" : "Total bet"}</span>
              <span className="flex items-center gap-1 font-mono font-bold text-white">
                <Coins className="h-3.5 w-3.5 text-gold" />
                {fmt(cost)}
              </span>
            </div>

            {!profile ? (
              <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3 text-center">
                <p className="text-sm text-white/55">
                  {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง" : "Sign in to play with real points"}
                </p>
                <Link href="/login" className="mt-3 inline-flex">
                  <Button size="sm">{th ? "เข้าสู่ระบบ" : "Sign in"}</Button>
                </Link>
              </div>
            ) : (
              <Button
                variant="gold"
                size="lg"
                className="w-full font-display text-base font-black uppercase tracking-[0.12em]"
                onClick={() => void spin()}
                disabled={!canSpin}
                loading={phase !== "idle"}
              >
                {phase === "spinning"
                  ? th ? "กำลังหมุน…" : "Spinning…"
                  : phase === "settle"
                    ? th ? "รีลหยุด…" : "Stopping…"
                    : th ? "หมุน" : "Spin"}
              </Button>
            )}

            {profile && wallet !== null && wallet < cost && phase === "idle" && (
              <p className="text-center text-xs text-red-300/80">
                {th ? "พอยต์ไม่พอสำหรับเดิมพันนี้" : "Not enough points for this bet"}
              </p>
            )}
            {enabled === false && (
              <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-center text-xs text-amber-200">
                {th ? "สล็อตนี้ปิดปรับปรุงชั่วคราว" : "This slot is temporarily closed"}
              </p>
            )}

            <button
              type="button"
              onClick={() => setRulesOpen((open) => !open)}
              aria-expanded={rulesOpen}
              className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-white/45 transition hover:text-white"
            >
              <Info className="h-3.5 w-3.5" />
              {th ? "ตารางจ่ายและกติกา" : "Paytable & rules"}
              <ChevronDown className={cn("h-3.5 w-3.5 transition", rulesOpen && "rotate-180")} />
            </button>

            {rulesOpen && (
              <div className="space-y-3 border-t border-white/[0.07] pt-3">
                <div className="grid grid-cols-2 gap-1.5">
                  {FRUIT_SYMBOLS.map((symbol) => (
                    <div key={symbol.id} className="flex items-center gap-2 rounded-lg bg-black/25 p-1.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={symbol.image}
                        alt=""
                        className="h-7 w-9 shrink-0 object-contain"
                        style={{ imageRendering: "pixelated" }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[10px] text-white/50">{th ? symbol.th : symbol.en}</div>
                        <div className="font-mono text-[10px] font-bold text-gold">
                          {symbol.id === "cherry"
                            ? `1/2/3 = ${symbol.pay1}/${symbol.pay2}/${symbol.pay3}×`
                            : `3 = ${symbol.pay3}×`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] leading-4 text-white/35">
                  {th
                    ? `จ่ายจากซ้ายไปขวาบนไลน์ที่เปิด · BAR แทนสัญลักษณ์อื่นได้ · เชอร์รีจ่าย 1–3 ตัว · RTP เชิงทฤษฎี ${FRUIT_RTP}% · ผลตัดสินบนเซิร์ฟเวอร์ · พอยต์ในเกมเท่านั้น`
                    : `Left-to-right on active lines · BAR substitutes · cherries pay 1–3 · theoretical RTP ${FRUIT_RTP}% · server-authoritative · game points only`}
                </p>
                <p className="text-[9px] leading-4 text-white/25">
                  {th ? "ภาพสัญลักษณ์:" : "Artwork:"}{" "}
                  <a
                    href="https://opengameart.org/content/pixel-art-slot-machine"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-white/20 underline-offset-2 hover:text-white/50"
                  >
                    Vircon32 (Carra)
                  </a>
                  {" · "}
                  <a
                    href="https://creativecommons.org/licenses/by/4.0/"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-white/20 underline-offset-2 hover:text-white/50"
                  >
                    CC-BY 4.0
                  </a>
                  {" · "}
                  <a
                    href="https://github.com/JohannesL2/slot-game"
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-white/20 underline-offset-2 hover:text-white/50"
                  >
                    MIT source
                  </a>
                </p>
              </div>
            )}
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row: RoundRow) => {
              const detail = row.detail as { coin?: number; lines?: number; hits?: unknown[] } | null;
              if (!detail?.coin || !detail.lines) return `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
              return `${detail.lines}L × ${fmt(detail.coin)} · ${detail.hits?.length ?? 0} ${th ? "ฮิต" : "hits"}`;
            }}
          />
        </>
      }
    />
  );
}