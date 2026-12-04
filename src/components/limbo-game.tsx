"use client";

import { useRef, useState } from "react";
import { Crosshair, Gauge } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Limbo (Round 52): set a target multiplier, one tap draws a result from the Crash
 * distribution P(result ≥ t) = (1 − edge) / t. Reach the target and the stake pays
 * ×target. The big counter climbs in log space so a ×10,000 moonshot still reads.
 */

function fmtMult(n: number) {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 100) return n.toFixed(1);
  return n.toFixed(2);
}

export function LimboGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("limbo", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [targetText, setTargetText] = useState("2");
  const [busy, setBusy] = useState(false);
  const [display, setDisplay] = useState(1);
  const [climbing, setClimbing] = useState(false);
  const [outcome, setOutcome] = useState<boolean | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const rafRef = useRef<number | null>(null);
  const operationKey = useRef<string | null>(null);
  // Spam-click lock (same pattern as Dice): flipped synchronously so a burst
  // of clicks in one tick cannot stack rounds; released only when the climb
  // animation settles.
  const lockRef = useRef(false);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const target = Math.max(0, Math.floor((Number(targetText) || 0) * 100) / 100);
  const maxStake = Number(config.limbo_max_stake || 20000);
  const maxTarget = Number(config.limbo_max_target || 10000);
  const edge = Number(config.limbo_edge_percent || 3);
  const balance = demo ? demoWallet.balance : wallet;
  const targetValid = target >= 1.01 && target <= maxTarget;
  const chance = targetValid ? Math.min(99.99, (100 - edge) / target) : 0;
  const canPlay =
    config.limbo_enabled &&
    !configLoading &&
    !busy &&
    targetValid &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const animateTo = (result: number, won: boolean, payout: number, stakeValue: number, balanceAfter?: number) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setClimbing(true);
    setOutcome(null);
    const started = performance.now();
    const duration = 950;
    const from = Math.log(1);
    const to = Math.log(Math.max(1, result));
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.exp(from + (to - from) * eased));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      setDisplay(result);
      setClimbing(false);
      setBusy(false);
      lockRef.current = false;
      setOutcome(won);
      if (won) {
        sfx.land(true);
        setBanner({ won: true, text: `×${fmtMult(result)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}` });
      } else {
        sfx.land(false);
        setBanner({ won: false, text: `×${fmtMult(result)}`, sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}` });
      }
      if (demo) {
        if (payout > 0) demoWallet.gain(payout);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won,
              stake_value: stakeValue,
              payout_value: payout,
              detail: { target, result },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof balanceAfter === "number") setWallet(balanceAfter);
        void reloadHistory();
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const play = async () => {
    // One round in flight at a time — locked from the tap until the climb
    // settles (it used to unlock as soon as the RPC answered).
    if (!canPlay || lockRef.current) return;
    lockRef.current = true;
    setBanner(null);
    setOutcome(null);
    setBusy(true);
    sfx.bet();
    if (demo) {
      demoWallet.spend(points);
      const u = Math.max(Math.random(), 1e-9);
      const result = Math.min(1_000_000, Math.floor(((1 - edge / 100) / u) * 100) / 100);
      const won = result >= target;
      const payout = won ? Math.floor(points * target) : 0;
      animateTo(result, won, payout, points);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_limbo_play", {
      p_points: points,
      p_target: target,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setBusy(false);
      lockRef.current = false;
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as { result: number; won: boolean; payout_points: number; balance?: number };
    // The balance lands with the result, not with the tap: applying it while the
    // multiplier is still climbing gives the outcome away early.
    animateTo(Number(payload.result), payload.won, Number(payload.payout_points), points, payload.balance);
  };

  const passedTarget = display >= target;

  return (
    <ArcadeLayout
      title={th ? "ลิมโบ" : "Limbo"}
      sub={th ? "ตั้งเป้าตัวคูณ กดครั้งเดียวรู้ผล ยิ่งเป้าสูงยิ่งจ่ายหนัก" : "Set a target multiplier — one draw decides it"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center justify-center overflow-hidden px-4 py-10">
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                outcome === false
                  ? "radial-gradient(circle at 50% 60%, #ef44441c, transparent 60%)"
                  : "radial-gradient(circle at 50% 60%, #7c5cff1a, transparent 60%)",
            }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
            <Gauge className="h-4 w-4 text-violet" />
            {th ? "ตัวคูณที่ออก" : "Result multiplier"}
          </div>
          <div
            className={cn(
              "mt-3 font-display text-7xl font-black tabular-nums leading-none transition-colors sm:text-8xl",
              outcome === null ? (passedTarget && climbing ? "text-emerald-300" : "text-white") : outcome ? "text-emerald-300" : "text-red-400",
            )}
            style={{ textShadow: outcome ? undefined : "0 0 60px #7c5cff55" }}
          >
            ×{fmtMult(display)}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {[1.5, 2, 3, 5, 10, 50, 100].map((t) => (
              <button
                key={t}
                type="button"
                disabled={busy || climbing}
                onClick={() => setTargetText(String(t))}
                className={cn(
                  "rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition",
                  target === t
                    ? "border-violet/60 bg-violet/20 text-white"
                    : "border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white",
                )}
              >
                ×{t}
              </button>
            ))}
          </div>
          <div className="mt-8 grid w-full max-w-md grid-cols-3 gap-2 text-center">
            {[
              { label: th ? "เป้าของคุณ" : "Target", value: `×${fmtMult(target)}` },
              { label: th ? "โอกาสชนะ" : "Win chance", value: `${chance.toFixed(2)}%` },
              { label: th ? "ชนะได้" : "Payout", value: fmt(Math.floor(points * target)) },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-white/[0.07] bg-black/25 px-2 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/35">{s.label}</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-white">{s.value}</div>
              </div>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={busy} />
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <Crosshair className="h-3.5 w-3.5" />
                {th ? "เป้าตัวคูณ (ชนะถ้าออกเท่ากับหรือสูงกว่า)" : "Target multiplier"}
              </div>
              <input
                value={targetText}
                onChange={(e) => setTargetText(e.target.value.replace(/[^0-9.]/g, ""))}
                inputMode="decimal"
                disabled={busy}
                className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 font-mono text-lg font-bold tabular-nums text-white outline-none transition focus:border-violet/60"
                placeholder="2.00"
              />
              {!targetValid && targetText !== "" && (
                <p className="mt-1 text-xs text-red-300">
                  {th ? `ตั้งเป้าได้ ×1.01 – ×${fmtMult(maxTarget)}` : `Target must be ×1.01 – ×${fmtMult(maxTarget)}`}
                </p>
              )}
            </div>
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {busy || climbing ? (th ? "กำลังสุ่ม…" : "Drawing…") : th ? "สุ่มตัวคูณ" : "Draw"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { target?: number; result?: number } | null;
              return d?.target
                ? `${th ? "เป้า" : "Target"} ×${fmtMult(Number(d.target))} → ×${fmtMult(Number(d.result ?? 0))}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
