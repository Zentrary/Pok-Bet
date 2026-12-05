"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, Hash, Shuffle } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { KENO_TABLES } from "@/lib/arcade-tables";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Keno (Round 52): pick 1–10 numbers of 40, the server draws 10, hits pay from the
 * generated table (tcg_keno_table server-side; KENO_TABLES is the identical copy
 * for the demo and the on-screen paytable). Drawn balls reveal one by one so a
 * last-ball hit lands with weight.
 */

const MAX_PICKS = 10;
const DRAW_COUNT = 10;

export function KenoGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("keno", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [picks, setPicks] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [revealed, setRevealed] = useState(0);
  const [lastHits, setLastHits] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const timers = useRef<number[]>([]);
  const operationKey = useRef<string | null>(null);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.keno_max_stake || 10000);
  const balance = demo ? demoWallet.balance : wallet;
  const table = KENO_TABLES[picks.length] ?? [];
  const shownDrawn = drawn.slice(0, revealed);
  const canPlay =
    config.keno_enabled &&
    !configLoading &&
    !playing &&
    picks.length >= 1 &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const togglePick = (n: number) => {
    if (playing) return;
    setBanner(null);
    setDrawn([]);
    setRevealed(0);
    setLastHits(null);
    if (picks.includes(n)) sfx.click();
    else if (picks.length < MAX_PICKS) sfx.select();
    setPicks((cur) => {
      if (cur.includes(n)) return cur.filter((x) => x !== n);
      if (cur.length >= MAX_PICKS) return cur;
      return [...cur, n].sort((a, b) => a - b);
    });
  };

  const quickPick = () => {
    if (playing) return;
    const pool = Array.from({ length: 40 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setBanner(null);
    setDrawn([]);
    setRevealed(0);
    setLastHits(null);
    setPicks(pool.slice(0, MAX_PICKS).sort((a, b) => a - b));
    sfx.select();
  };

  const revealDraw = (draw: number[], hits: number, payout: number, stakeValue: number, myPicks: number[], balanceAfter?: number) => {
    setDrawn(draw);
    setRevealed(0);
    draw.forEach((n, i) => {
      timers.current.push(
        window.setTimeout(() => {
          setRevealed(i + 1);
          sfx.drawPop(myPicks.includes(n));
        }, 160 * (i + 1)),
      );
    });
    timers.current.push(
      window.setTimeout(() => {
        setPlaying(false);
        setLastHits(hits);
        const mult = (KENO_TABLES[myPicks.length] ?? [])[hits] ?? 0;
        if (payout > 0) {
          sfx.land(true);
          setBanner({
            won: true,
            text: `${hits} ${th ? "ตัวตรง" : "hits"} · ×${mult}`,
            sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}`,
          });
        } else {
          sfx.land(false);
          setBanner({ won: false, text: `${hits} ${th ? "ตัวตรง" : "hits"}`, sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}` });
        }
        if (demo) {
          if (payout > 0) demoWallet.gain(payout);
          setDemoRounds((r) =>
            [
              {
                created_at: new Date().toISOString(),
                won: payout > stakeValue,
                stake_value: stakeValue,
                payout_value: payout,
                detail: { picks: myPicks, draw, hits },
              } as RoundRow,
              ...r,
            ].slice(0, 8),
          );
        } else {
          if (typeof balanceAfter === "number") setWallet(balanceAfter);
          void reloadHistory();
        }
      }, 160 * draw.length + 350),
    );
  };

  const play = async () => {
    if (!canPlay) return;
    const myPicks = [...picks];
    setBanner(null);
    setLastHits(null);
    setPlaying(true);
    sfx.bet();
    if (demo) {
      demoWallet.spend(points);
      const pool = Array.from({ length: 40 }, (_, i) => i + 1);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const draw = pool.slice(0, DRAW_COUNT);
      const hits = myPicks.filter((n) => draw.includes(n)).length;
      const mult = (KENO_TABLES[myPicks.length] ?? [])[hits] ?? 0;
      const payout = Math.floor(points * mult);
      revealDraw(draw, hits, payout, points, myPicks);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_keno_play", {
      p_points: points,
      p_picks: myPicks,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setPlaying(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as { draw: number[]; hits: number; payout_points: number; balance?: number };
    // The balance lands with the result, not with the tap: applying it while the
    // numbers are still being drawn gives the outcome away early.
    revealDraw((payload.draw ?? []).map(Number), Number(payload.hits), Number(payload.payout_points), points, myPicks, payload.balance);
  };

  const payingRows = table
    .map((mult, hits) => ({ hits, mult }))
    .filter((r) => r.mult > 0)
    .sort((a, b) => b.hits - a.hits);

  return (
    <ArcadeLayout
      title={th ? "คีโน" : "Keno"}
      sub={th ? "เลือกเลข 1–10 ตัวจาก 40 สุ่มออก 10 ตัว ตรงเยอะจ่ายหนัก" : "Pick 1–10 of 40 — 10 are drawn, matches pay the table"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 0%, #f5c24b10, transparent 55%)" }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              <Hash className="h-4 w-4 text-gold" />
              {th ? "เลือกเลขของคุณ" : "Your numbers"}
              <span className="font-mono text-gold">{picks.length}/{MAX_PICKS}</span>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={quickPick}
                disabled={playing}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
              >
                <Shuffle className="h-3.5 w-3.5" />
                {th ? "สุ่มให้" : "Quick pick"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!playing) setPicks([]);
                }}
                disabled={playing}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
              >
                <Eraser className="h-3.5 w-3.5" />
                {th ? "ล้าง" : "Clear"}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-8 gap-1.5 sm:gap-2">
            {Array.from({ length: 40 }, (_, i) => i + 1).map((n) => {
              const picked = picks.includes(n);
              const isDrawn = shownDrawn.includes(n);
              const hit = picked && isDrawn;
              return (
                <button
                  key={n}
                  type="button"
                  disabled={playing}
                  onClick={() => togglePick(n)}
                  className={cn(
                    "aspect-square rounded-lg border font-mono text-sm font-bold tabular-nums transition sm:text-base",
                    hit
                      ? "border-gold bg-gold text-[#231a04] shadow-[0_0_18px_-2px_#f5c24b99]"
                      : picked
                        ? "border-violet bg-violet/80 text-white shadow-[0_0_14px_-4px_#7c5cff]"
                        : isDrawn
                          ? "border-white/40 bg-white/[0.13] text-white"
                          : "border-white/[0.08] bg-white/[0.03] text-white/60 hover:border-white/25 hover:bg-white/[0.07] hover:text-white",
                    playing && !hit && "cursor-default",
                  )}
                >
                  {n}
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex min-h-[3rem] flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
              {th ? "เลขที่ออก" : "Drawn"}
            </span>
            {shownDrawn.length === 0 && <span className="text-sm text-white/30">{th ? "กดสุ่มเลขเมื่อพร้อม" : "Press draw when ready"}</span>}
            {shownDrawn.map((n) => (
              <span
                key={n}
                className={cn(
                  "inline-flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-bold",
                  picks.includes(n)
                    ? "border-gold bg-gold text-[#231a04]"
                    : "border-white/20 bg-white/[0.07] text-white/75",
                )}
                style={{ animation: "keno-pop 0.25s ease-out" }}
              >
                {n}
              </span>
            ))}
            {lastHits !== null && (
              <span className="ml-2 font-mono text-sm font-bold text-gold">
                {lastHits} {th ? "ตัวตรง" : "hits"}
              </span>
            )}
          </div>
          <style>{`@keyframes keno-pop { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }`}</style>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={playing} />
            {picks.length === 0 && (
              <p className="text-xs text-white/40">{th ? "เลือกเลขอย่างน้อย 1 ตัวก่อนสุ่ม" : "Pick at least one number to play"}</p>
            )}
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {playing ? (th ? "กำลังออกเลข…" : "Drawing…") : th ? "สุ่มเลข" : "Draw"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>

          {picks.length > 0 && (
            <Card className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
                {th ? `ตารางจ่าย · เลือก ${picks.length} ตัว` : `Paytable · ${picks.length} spots`}
              </div>
              <div className="mt-2.5 flex flex-col divide-y divide-white/[0.05]">
                {payingRows.map((r) => (
                  <div
                    key={r.hits}
                    className={cn(
                      "flex items-center justify-between py-1.5 font-mono text-sm tabular-nums",
                      lastHits === r.hits ? "font-bold text-gold" : "text-white/60",
                    )}
                  >
                    <span>
                      {r.hits} {th ? "ตัวตรง" : "hits"}
                    </span>
                    <span>×{r.mult}</span>
                  </div>
                ))}
                {payingRows.length === 0 && <p className="py-1 text-sm text-white/40">—</p>}
              </div>
            </Card>
          )}

          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { hits?: number; picks?: number[] } | null;
              return d?.hits !== undefined
                ? `${th ? "ตรง" : "Hits"} ${d.hits}/${(d.picks ?? []).length}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
