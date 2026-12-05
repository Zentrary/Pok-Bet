"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleDot, Hand, Square, Zap } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, Seg, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { PLINKO_TABLES, type PlinkoRisk } from "@/lib/arcade-tables";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Plinko (Round 52): drop a ball through 8–16 peg rows; each row deflects it left
 * or right (server-committed path in tcg_plinko_play), and the landing bin pays
 * its table multiplier. Tables live in arcade-tables.ts and in SQL identically —
 * 95.3–97.1% return at all 27 row/risk combinations. Balls can be dropped while
 * others are still falling, like the big sites do it.
 */

const W = 640;
const TOP = 30;
const ROW_GAP = 31;
const BIN_H = 36;
const MAX_BALLS = 14;

type BallState = {
  id: string;
  pts: { x: number; y: number }[];
  bin: number;
  payout: number;
  stake: number;
  /** board shape at drop time (the panel can change while a ball is falling) */
  rows: number;
  risk: PlinkoRisk;
  mult: number;
  /** drop order — the balance is only ever applied from the newest landed ball */
  seq: number;
  /** real mode: the server's post-round balance, revealed when the ball lands */
  balanceAfter?: number;
};

function binColor(m: number) {
  if (m >= 50) return "#ec4899";
  if (m >= 10) return "#f5c24b";
  if (m >= 3) return "#a78bfa";
  if (m >= 1) return "#38bdf8";
  if (m >= 0.7) return "#3f4c63";
  return "#252c3f";
}

function fmtM(m: number) {
  return `×${Number.isInteger(m) ? m : m.toFixed(1)}`;
}

function Ball({ ball, onDone, onTick }: { ball: BallState; onDone: (b: BallState) => void; onTick: () => void }) {
  const [pos, setPos] = useState(ball.pts[0]);
  const stateRef = useRef({ done: false, seg: 0 });
  const cbRef = useRef({ onDone, onTick });
  useEffect(() => {
    cbRef.current = { onDone, onTick };
  });

  useEffect(() => {
    let raf = 0;
    const started = performance.now();
    const perRow = 105;
    const total = perRow * (ball.pts.length - 1);
    const tick = (now: number) => {
      // rAF timestamps are the frame's start time and can predate `started`
      // by a hair — an unclamped negative t indexed pts[-1] and crashed the fall.
      const t = Math.min(1, Math.max(0, (now - started) / total));
      const f = t * (ball.pts.length - 1);
      const seg = Math.min(ball.pts.length - 2, Math.floor(f));
      const local = f - seg;
      const a = ball.pts[seg];
      const b = ball.pts[seg + 1];
      setPos({
        x: a.x + (b.x - a.x) * local,
        y: a.y + (b.y - a.y) * local - Math.sin(local * Math.PI) * 5,
      });
      if (seg !== stateRef.current.seg) {
        stateRef.current.seg = seg;
        cbRef.current.onTick();
      }
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else if (!stateRef.current.done) {
        stateRef.current.done = true;
        cbRef.current.onDone(ball);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ball.id]);

  return (
    <g>
      <circle cx={pos.x} cy={pos.y} r="11" fill="#f5c24b" opacity="0.22" />
      <circle cx={pos.x} cy={pos.y} r="7" fill="url(#plinko-ball)" stroke="#8a5a0c" strokeWidth="1" />
    </g>
  );
}

export function PlinkoGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("plinko", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState<PlinkoRisk>("med");
  const [balls, setBalls] = useState<BallState[]>([]);
  const [flash, setFlash] = useState<{ bin: number; key: number } | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const lastTick = useRef(0);
  const seqRef = useRef(0);
  const appliedSeq = useRef(0);
  const inFlight = useRef(0);

  // Auto mode: drop N balls on a timer instead of tapping per ball. The runner
  // always calls the freshest drop() through a ref, and stops on its own when a
  // drop is refused (board full, balance short, game disabled) or on unmount.
  const [mode, setMode] = useState<"manual" | "auto">("manual");
  const [autoCountText, setAutoCountText] = useState("10");
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const autoStop = useRef(false);
  const dropRef = useRef<() => Promise<boolean>>(async () => false);
  useEffect(() => () => {
    autoStop.current = true;
  }, []);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.plinko_max_stake || 10000);
  const balance = demo ? demoWallet.balance : wallet;
  const table = PLINKO_TABLES[risk][rows];
  const height = TOP + rows * ROW_GAP + BIN_H + 16;
  const spacing = W / (rows + 1);
  const canDrop =
    config.plinko_enabled &&
    !configLoading &&
    balls.length < MAX_BALLS &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const pointsFor = useCallback(
    (path: number[]) => {
      const pts: { x: number; y: number }[] = [{ x: W / 2, y: 14 }];
      let k = 0;
      for (let d = 1; d <= rows; d++) {
        k += path[d - 1];
        pts.push({ x: W / 2 + (k - d / 2) * spacing, y: TOP + d * ROW_GAP });
      }
      pts.push({ x: W / 2 + (k - rows / 2) * spacing, y: TOP + rows * ROW_GAP + BIN_H / 2 + 6 });
      return pts;
    },
    [rows, spacing],
  );

  const onBallDone = useCallback((b: BallState) => {
    setBalls((cur) => cur.filter((x) => x.id !== b.id));
    setFlash({ bin: b.bin, key: Date.now() });
    const won = b.payout > b.stake;
    if (b.payout >= b.stake * 10) sfx.win(true);
    else sfx.land(won);
    const net = b.payout - b.stake;
    setBanner({
      won: net >= 0,
      text: `${th ? "ลูกล่าสุด" : "Last ball"} ${fmtM(b.mult)}`,
      sub: `${th ? "รับ" : "Return"} ${fmt(b.payout)} · ${th ? "สุทธิ" : "net"} ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    // The round only becomes visible — payout, balance, history — once the ball
    // has actually landed; dropping must never spoil the result early.
    if (demo) {
      if (b.payout > 0) demoWallet.gain(b.payout);
      setDemoRounds((r) =>
        [
          {
            created_at: new Date().toISOString(),
            won,
            stake_value: b.stake,
            payout_value: b.payout,
            detail: { rows: b.rows, risk: b.risk, bin: b.bin, multiplier: b.mult },
          } as RoundRow,
          ...r,
        ].slice(0, 8),
      );
    } else {
      if (typeof b.balanceAfter === "number" && b.seq > appliedSeq.current) {
        appliedSeq.current = b.seq;
        setWallet(b.balanceAfter);
      }
      inFlight.current = Math.max(0, inFlight.current - 1);
      if (inFlight.current === 0) void reloadHistory();
    }
  }, [demo, demoWallet, reloadHistory, setWallet, th]);

  const onTick = useCallback(() => {
    const now = performance.now();
    if (now - lastTick.current > 65) {
      lastTick.current = now;
      sfx.ball();
    }
  }, []);

  const drop = async (): Promise<boolean> => {
    if (!canDrop) return false;
    const stakeValue = points;
    if (demo) {
      const path: number[] = Array.from({ length: rows }, () => (Math.random() < 0.5 ? 1 : 0));
      const bin = path.reduce((a, b) => a + b, 0);
      const payout = Math.floor(stakeValue * table[bin]);
      demoWallet.spend(stakeValue);
      seqRef.current += 1;
      const ball: BallState = {
        id: uid(),
        pts: pointsFor(path),
        bin,
        payout,
        stake: stakeValue,
        rows,
        risk,
        mult: table[bin],
        seq: seqRef.current,
      };
      setBalls((cur) => [...cur, ball]);
      return true;
    }
    const { data, error } = await supabase.rpc("tcg_plinko_play", {
      p_points: stakeValue,
      p_rows: rows,
      p_risk: risk,
      p_idem: uid(),
      p_legal_confirmed: true,
    });
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return false;
    }
    const payload = data as { path: number[]; bin: number; payout_points: number; balance?: number };
    const path = (payload.path ?? []).map(Number);
    seqRef.current += 1;
    const landedBin = Number(payload.bin);
    const ball: BallState = {
      id: uid(),
      pts: pointsFor(path),
      bin: landedBin,
      payout: Number(payload.payout_points),
      stake: stakeValue,
      rows,
      risk,
      mult: table[landedBin] ?? 0,
      seq: seqRef.current,
      balanceAfter: typeof payload.balance === "number" ? payload.balance : undefined,
    };
    inFlight.current += 1;
    setBalls((cur) => [...cur, ball]);
    return true;
  };
  useEffect(() => {
    dropRef.current = drop;
  });

  const autoCount = Math.min(500, Math.max(1, Math.floor(Number(autoCountText) || 0)));

  const runAuto = async () => {
    if (autoRunning || !canDrop) return;
    autoStop.current = false;
    setAutoRunning(true);
    let left = autoCount;
    setAutoLeft(left);
    while (!autoStop.current && left > 0) {
      const ok = await dropRef.current();
      if (!ok) break;
      left -= 1;
      setAutoLeft(left);
      if (left > 0 && !autoStop.current) {
        await new Promise((r) => window.setTimeout(r, 380));
      }
    }
    setAutoRunning(false);
    setAutoLeft(0);
  };

  const stopAuto = () => {
    autoStop.current = true;
    sfx.click();
  };

  return (
    <ArcadeLayout
      title={th ? "พลิงโก้" : "Plinko"}
      sub={th ? "ปล่อยลูกบอลผ่านตะปู 8–16 แถว ช่องขอบจ่ายสูงสุด ×1,000" : "Drop through 8–16 peg rows — edge bins pay up to ×1,000"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center overflow-hidden px-3 py-5">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 0%, #22d3ee10, transparent 55%)" }}
          />
          {/* Reserve the result rail so landing balls never move the board. */}
          <div className="order-last mt-2 flex min-h-[5.5rem] w-full items-center justify-center lg:order-none lg:mt-0">
            {banner ? (
              <ResultBanner className="mb-0" won={banner.won} text={banner.text} sub={banner.sub} />
            ) : (
              <p className="text-xs text-white/50">{th ? "ผลลูกล่าสุดจะแสดงตรงนี้" : "The last ball's result appears here"}</p>
            )}
          </div>

          <svg viewBox={`0 0 ${W} ${height}`} className="w-full max-w-[620px]" role="img" aria-label="Plinko board">
            <defs>
              <radialGradient id="plinko-ball" cx="35%" cy="30%" r="80%">
                <stop offset="0%" stopColor="#ffe9a8" />
                <stop offset="55%" stopColor="#f5c24b" />
                <stop offset="100%" stopColor="#c07f10" />
              </radialGradient>
            </defs>

            {/* drop slot */}
            <path d={`M ${W / 2 - 13} 2 L ${W / 2} 16 L ${W / 2 + 13} 2`} fill="none" stroke="#f5c24b66" strokeWidth="2.5" strokeLinecap="round" />

            {/* pegs */}
            {Array.from({ length: rows }, (_, ri) => {
              const d = ri + 1;
              return Array.from({ length: d + 1 }, (_, k) => (
                <circle
                  key={`${d}-${k}`}
                  cx={W / 2 + (k - d / 2) * spacing}
                  cy={TOP + d * ROW_GAP}
                  r="3"
                  fill="#8b93a7"
                  opacity="0.75"
                />
              ));
            })}

            {/* bins */}
            {table.map((m, b) => {
              const x = W / 2 + (b - rows / 2) * spacing - spacing / 2 + 1.5;
              const y = TOP + rows * ROW_GAP + 8;
              const isFlash = flash?.bin === b;
              return (
                <g key={`${b}-${isFlash ? flash.key : "idle"}`}>
                  <rect
                    x={x}
                    y={y}
                    width={spacing - 3}
                    height={BIN_H - 6}
                    rx="5"
                    fill={binColor(m)}
                    stroke={isFlash ? "#ffffff" : "transparent"}
                    strokeWidth={isFlash ? 2 : 0}
                    style={isFlash ? { animation: "plinko-flash 0.5s ease-out" } : undefined}
                  />
                  <text
                    x={x + (spacing - 3) / 2}
                    y={y + (BIN_H - 6) / 2}
                    fill={m >= 10 && m < 50 ? "#231a04" : "#ffffff"}
                    fontSize={rows >= 14 ? 9.5 : 11}
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    style={{ fontFamily: "var(--font-mono, monospace)" }}
                  >
                    {fmtM(m)}
                  </text>
                </g>
              );
            })}

            {balls.map((b) => (
              <Ball key={b.id} ball={b} onDone={onBallDone} onTick={onTick} />
            ))}
          </svg>
          <style>{`@keyframes plinko-flash { 0% { filter: brightness(2.1); } 100% { filter: none; } }`}</style>

          <div className="mt-2 flex items-center gap-2 text-xs text-white/40">
            <CircleDot className="h-3.5 w-3.5 text-cyan-300" />
            {th ? "กดปล่อยรัวได้ ไม่ต้องรอลูกก่อนหน้า" : "Drop freely — no need to wait for falling balls"}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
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
                  aria-pressed={mode === tab.id}
                  disabled={autoRunning}
                  onClick={() => {
                    sfx.click();
                    setMode(tab.id);
                  }}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-40 ${
                    mode === tab.id
                      ? "bg-gradient-to-r from-cyan/25 to-violet/20 text-white ring-1 ring-cyan/40"
                      : "text-white/50 hover:text-white/80"
                  }`}
                >
                  <tab.icon className="h-3 w-3" />
                  {tab.label}
                  {tab.id === "auto" && autoRunning && (
                    <span className="rounded bg-emerald-400/20 px-1 font-mono text-[9px] font-bold tabular-nums text-emerald-300">
                      {autoLeft}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={autoRunning} />
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span>{th ? "จำนวนแถว" : "Rows"}</span>
                <span className="font-mono text-sm font-bold text-cyan-300">{rows}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: 9 }, (_, i) => i + 8).map((r) => (
                  <button
                    key={r}
                    type="button"
                    disabled={autoRunning}
                    onClick={() => setRows(r)}
                    className={cn(
                      "min-w-[2rem] flex-1 rounded-lg border px-1 py-1.5 font-mono text-xs font-bold transition",
                      rows === r
                        ? "border-cyan-300/50 bg-cyan-300/15 text-cyan-200"
                        : "border-white/10 bg-white/[0.04] text-white/50 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "ระดับความเสี่ยง" : "Risk"}
              </div>
              <Seg
                value={risk}
                onChange={setRisk}
                disabled={autoRunning}
                options={[
                  { value: "low", label: th ? "ต่ำ" : "Low" },
                  { value: "med", label: th ? "กลาง" : "Medium" },
                  { value: "high", label: th ? "สูง" : "High" },
                ]}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 font-mono text-xs tabular-nums text-white/55">
              <span>{th ? "ช่องสูงสุด" : "Top bin"}</span>
              <span className="font-bold text-pink-300">{fmtM(Math.max(...table))}</span>
              <span>{th ? "ช่องกลาง" : "Middle"}</span>
              <span className="font-bold text-white">{fmtM(table[Math.floor(table.length / 2)])}</span>
            </div>
            <ResultSummary result={banner} className="lg:hidden" />
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : mode === "manual" ? (
              <Button onClick={() => void drop()} disabled={!canDrop} className="w-full">
                {th ? "ปล่อยบอล" : "Drop ball"}
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                    <span>{th ? "จำนวนลูก" : "Number of balls"}</span>
                    <span className="font-mono text-sm font-bold text-cyan-300">
                      {autoRunning ? `${autoLeft} / ${autoCount}` : autoCount}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    {[10, 25, 50, 100].map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={autoRunning}
                        onClick={() => {
                          sfx.click();
                          setAutoCountText(String(n));
                        }}
                        className={cn(
                          "flex-1 rounded-lg border py-1.5 font-mono text-xs font-bold transition disabled:opacity-40",
                          autoCount === n && !autoRunning
                            ? "border-cyan-300/50 bg-cyan-300/15 text-cyan-200"
                            : "border-white/10 bg-white/[0.04] text-white/50 hover:bg-white/10 hover:text-white",
                        )}
                      >
                        {n}
                      </button>
                    ))}
                    <input
                      inputMode="numeric"
                      aria-label={th ? "จำนวนลูก" : "Number of balls"}
                      disabled={autoRunning}
                      value={autoCountText}
                      onChange={(e) => setAutoCountText(e.target.value.replace(/[^0-9]/g, ""))}
                      className="h-auto w-16 min-w-0 rounded-lg border border-white/10 bg-black/40 px-2 text-center font-mono text-xs font-bold text-white outline-none transition focus:border-cyan-300/60 disabled:opacity-40"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-white/35">
                    {th
                      ? `ใช้ทั้งหมด ${fmt(autoCount * points)} พอยต์ · หยุดเองเมื่อเงินไม่พอ`
                      : `${fmt(autoCount * points)} points total · stops when the balance runs short`}
                  </p>
                </div>
                {autoRunning ? (
                  <Button onClick={stopAuto} variant="outline" className="w-full">
                    <Square className="mr-1.5 h-3.5 w-3.5" />
                    {th ? `หยุด · เหลือ ${autoLeft} ลูก` : `Stop · ${autoLeft} left`}
                  </Button>
                ) : (
                  <Button onClick={() => void runAuto()} disabled={!canDrop} className="w-full">
                    <Zap className="mr-1.5 h-4 w-4" />
                    {th ? `เริ่มปล่อยอัตโนมัติ ${autoCount} ลูก` : `Auto-drop ${autoCount} balls`}
                  </Button>
                )}
              </div>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { rows?: number; bin?: number; multiplier?: number } | null;
              return d?.multiplier !== undefined
                ? `${d.rows} ${th ? "แถว" : "rows"} · ${th ? "ช่อง" : "bin"} ${d.bin} · ×${d.multiplier}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
