"use client";

import { useRef, useState } from "react";
import { Dices } from "lucide-react";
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
 * Dice (Round 52): slide the win chance (1–95%), roll 0.00–99.99 under it to win
 * stake × (100 / chance) × (1 − edge). The bar fills to the chance line and the
 * roll marker slides to the drawn number.
 */

export function DiceGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("dice", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [chance, setChance] = useState(50);
  const [busy, setBusy] = useState(false);
  const [roll, setRoll] = useState<number | null>(null);
  const [displayRoll, setDisplayRoll] = useState(0);
  const [outcome, setOutcome] = useState<boolean | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const rafRef = useRef<number | null>(null);
  const operationKey = useRef<string | null>(null);
  // Spam-click lock: `busy` state only lands on the next render, so a burst of
  // clicks in the same tick could all pass the state check. This ref flips
  // synchronously and is the real gate — a new roll cannot start until the
  // previous round has fully settled (animation + payout + history).
  const lockRef = useRef(false);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.dice_max_stake || 20000);
  const edge = Number(config.dice_edge_percent || 3);
  const mult = Math.round((100 / chance) * (1 - edge / 100) * 10000) / 10000;
  const balance = demo ? demoWallet.balance : wallet;
  const canPlay =
    config.dice_enabled &&
    !configLoading &&
    !busy &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const animateRoll = (result: number, won: boolean, payout: number, stakeValue: number, balanceAfter?: number) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setOutcome(null);
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / 750);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayRoll(result * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      setDisplayRoll(result);
      setBusy(false);
      lockRef.current = false;
      setOutcome(won);
      if (won) {
        sfx.land(true);
        setBanner({ won: true, text: result.toFixed(2), sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}` });
      } else {
        sfx.land(false);
        setBanner({ won: false, text: result.toFixed(2), sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}` });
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
              detail: { chance, roll: result },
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
    // One round in flight at a time: the button stays locked from the tap
    // until the roll animation settles — it used to unlock the moment the RPC
    // answered, so spam-clicks could stack new rounds over the sweeping
    // marker and cancel the in-flight settle.
    if (!canPlay || lockRef.current) return;
    lockRef.current = true;
    setBanner(null);
    setOutcome(null);
    setBusy(true);
    sfx.dice();
    if (demo) {
      demoWallet.spend(points);
      const result = Math.floor(Math.random() * 10000) / 100;
      const won = result < chance;
      const payout = won ? Math.floor(points * mult) : 0;
      setRoll(result);
      animateRoll(result, won, payout, points);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_dice_play", {
      p_points: points,
      p_chance: chance,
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
    const payload = data as { roll: number; won: boolean; payout_points: number; balance?: number };
    // The balance lands with the result, not with the tap: applying it while the
    // roll is still counting up gives the outcome away early.
    setRoll(Number(payload.roll));
    animateRoll(Number(payload.roll), payload.won, Number(payload.payout_points), points, payload.balance);
  };

  const shownRoll = roll === null ? 0 : displayRoll;

  return (
    <ArcadeLayout
      title={th ? "ไดซ์" : "Dice"}
      sub={th ? "เลื่อนเลือกโอกาสชนะ ทอยให้ต่ำกว่าเส้นถึงจะได้เงิน" : "Slide your win chance — roll under the line to win"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center justify-center overflow-hidden px-5 py-10 sm:px-10">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 30%, #f5c24b12, transparent 55%)" }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
            <Dices className="h-4 w-4 text-gold" />
            {th ? "เลขที่ทอยได้" : "Your roll"}
          </div>
          <div
            className={cn(
              "mt-2 font-display text-7xl font-black tabular-nums leading-none sm:text-8xl",
              outcome === null ? "text-white" : outcome ? "text-emerald-300" : "text-red-400",
            )}
          >
            {roll === null ? "--.--" : shownRoll.toFixed(2)}
          </div>

          {/* roll bar: green zone is the win region, the marker is the roll */}
          <div className="relative mt-10 w-full max-w-xl">
            <div className="relative h-5 overflow-hidden rounded-full border border-white/10 bg-white/[0.05]">
              <div
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500/70 to-emerald-300/70 transition-[width] duration-300"
                style={{ width: `${chance}%` }}
              />
              <div className="absolute inset-y-0 right-0 bg-red-500/[0.13]" style={{ left: `${chance}%` }} />
            </div>
            {roll !== null && (
              <div
                className="absolute -top-2 h-9 w-[3px] rounded bg-white shadow-[0_0_12px_#ffffffaa]"
                style={{ left: `calc(${shownRoll}% - 1px)` }}
              />
            )}
            <div className="mt-2 flex justify-between font-mono text-[10px] text-white/35">
              <span>0</span>
              <span className="font-bold text-emerald-300">
                {th ? "ต่ำกว่า" : "under"} {chance.toFixed(0)}
              </span>
              <span>100</span>
            </div>
          </div>

          <div className="mt-8 grid w-full max-w-md grid-cols-3 gap-2 text-center">
            {[
              { label: th ? "โอกาสชนะ" : "Win chance", value: `${chance}%` },
              { label: th ? "ตัวคูณ" : "Multiplier", value: `×${mult.toFixed(2)}` },
              { label: th ? "ชนะได้" : "Payout", value: fmt(Math.floor(points * mult)) },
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
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span>{th ? "โอกาสชนะ" : "Win chance"}</span>
                <span className="font-mono text-sm font-bold text-gold">{chance}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={95}
                step={1}
                value={chance}
                disabled={busy}
                onChange={(e) => setChance(Number(e.target.value))}
                className="w-full accent-[#f5c24b]"
              />
              <div className="mt-1.5 flex gap-1.5">
                {[10, 25, 50, 75, 90].map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={busy}
                    onClick={() => setChance(c)}
                    className={cn(
                      "flex-1 rounded-lg border py-1 font-mono text-[11px] font-bold transition",
                      chance === c
                        ? "border-gold/50 bg-gold/15 text-gold"
                        : "border-white/10 bg-white/[0.04] text-white/50 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    {c}%
                  </button>
                ))}
              </div>
            </div>
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {busy ? (th ? "กำลังทอย…" : "Rolling…") : th ? "ทอยลูกเต๋า" : "Roll"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { chance?: number; roll?: number } | null;
              return d?.roll !== undefined
                ? `${th ? "ทอย" : "Roll"} ${Number(d.roll).toFixed(2)} / < ${Number(d.chance)}%`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
