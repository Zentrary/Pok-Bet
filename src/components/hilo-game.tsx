"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, HandCoins } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Hi-Lo (Round 52): a rank 2–A is dealt; call the next rank higher or lower.
 * Round 56: calls compare the RANK ONLY — the suit is just the dealt card's
 * face, stored per card so the big card and the history strip always agree.
 * An equal rank is a push, never a loss: the tied card becomes the current
 * card and streak/multiplier stand. Correct calls multiply by
 * (1 − edge) × 12/(ranks that win), cash out any time after the first hit.
 * Server truth: tcg_hilo_* over
 * tcg_arcade_rounds (rank kept in the secret state, chain in public progress).
 * The demo runs the identical maths locally.
 */

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["♠", "♥", "♦", "♣"];

type Progress = { rank: number; streak: number; multiplier: number; history: number[]; suits?: number[]; bust?: boolean };
type View = {
  round_id: string;
  status: string;
  stake_value: number;
  payout_value: number;
  progress: Progress;
  balance?: number;
  won_step?: boolean;
  payout_points?: number;
  tie?: boolean;
};

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

/** Demo-only draw (real rounds draw server-side): rank plus the card's suit. */
function drawCard() {
  return { rank: Math.floor(Math.random() * 13), suit: Math.floor(Math.random() * 4) };
}

/** Suit a pre-Round-56 card was rendered with (deterministic, position-based). */
function legacySuit(rank: number, index: number) {
  return (rank + index) % 4;
}

/** The suit of history card `i` — the stored deal when present, else the legacy face. */
function suitAt(p: Progress, i: number) {
  return p.suits?.[i] ?? legacySuit(p.history[i] ?? p.rank, i);
}

/** Append a dealt card to the chain, keeping `suits` parallel to `history`. */
function appendCard(p: Progress, card: { rank: number; suit: number }): Progress {
  const suits = p.suits ?? p.history.map((r, i) => legacySuit(r, i));
  return { ...p, rank: card.rank, history: [...p.history, card.rank], suits: [...suits, card.suit] };
}

function RankCard({ rank, suit: suitIndex, bust, small }: { rank: number; suit: number; bust?: boolean; small?: boolean }) {
  const suit = SUITS[suitIndex % 4];
  const red = suit === "♥" || suit === "♦";
  const hp = (rank + 2) * 10;
  const hot = rank >= 11;
  const warm = rank >= 8 && rank < 11;
  return (
    <div
      className={cn(
        "relative flex flex-col justify-between overflow-hidden rounded-xl border bg-gradient-to-br from-[#fdfcf8] to-[#d9d4e8] text-[#241f3a] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.7)]",
        hot ? "border-gold" : warm ? "border-violet/70" : "border-white/40",
        small ? "h-16 w-11 p-1.5" : "h-44 w-32 p-3 sm:h-52 sm:w-40 sm:p-4",
        bust && "outline outline-2 outline-red-400",
      )}
      style={{ animation: small ? undefined : "hilo-deal 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.2)" }}
    >
      <div className="flex items-start justify-between">
        <div className={cn("font-display font-black leading-none", small ? "text-sm" : "text-3xl sm:text-4xl", red ? "text-red-500" : "text-[#241f3a]")}>
          {RANKS[rank]}
          <div className={small ? "text-[10px]" : "text-lg"}>{suit}</div>
        </div>
        {!small && (
          <div className="rounded-md bg-[#241f3a] px-1.5 py-0.5 font-mono text-[10px] font-bold text-gold">
            HP {hp}
          </div>
        )}
      </div>
      <div className={cn("self-center", small ? "text-base" : "text-6xl sm:text-7xl", red ? "text-red-400" : "text-[#3a3358]")}>
        {suit}
      </div>
      {!small && (
        <div>
          <div className="flex justify-between font-mono text-[9px] font-bold text-[#241f3a]/60">
            <span>HP</span>
            <span>{hp}/150</span>
          </div>
          <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-[#241f3a]/15">
            <div
              className={cn("h-full rounded-full", hp >= 130 ? "bg-gold" : hp >= 90 ? "bg-violet" : "bg-emerald-500")}
              style={{ width: `${(hp / 150) * 100}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function HiloGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("hilo", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "alive" | "busted" | "cashed">("idle");
  const [stake, setStake] = useState(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.hilo_max_stake || 10000);
  const cap = Number(config.hilo_max_multiplier || 1000);
  const edge = Number(config.hilo_edge_percent || 3);
  const balance = demo ? demoWallet.balance : wallet;
  const rank = progress?.rank ?? 0;
  const streak = progress?.streak ?? 0;
  const mult = progress?.multiplier ?? 1;
  const potential = Math.floor(stake * Math.min(mult, cap));
  const canStart =
    config.hilo_enabled &&
    !configLoading &&
    !busy &&
    status !== "alive" &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const stepFor = (dir: "higher" | "lower") => {
    const count = dir === "higher" ? 12 - rank : rank;
    if (count <= 0) return null;
    // Round 56: ties push, so the price and the shown chance are over the 12 other ranks.
    return { count, step: round4((1 - edge / 100) * (12 / count)), chance: (count / 12) * 100 };
  };
  const higher = stepFor("higher");
  const lower = stepFor("lower");

  const adopt = (v: View) => {
    setRoundId(v.round_id);
    setStatus(v.status === "alive" ? "alive" : v.status === "cashed" ? "cashed" : "busted");
    setStake(Number(v.stake_value));
    setProgress(v.progress);
    setNotice(null);
    if (typeof v.balance === "number") setWallet(v.balance);
  };

  const settleBanner = (v: View) => {
    if (v.status === "cashed") {
      const payout = Number(v.payout_points ?? v.payout_value ?? 0);
      sfx.cashout();
      setBanner({
        won: true,
        text: `${th ? "ถอนที่" : "Cashed"} ×${(v.progress?.multiplier ?? mult).toFixed(2)}`,
        sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}`,
      });
      if (!demo) void reloadHistory();
    } else if (v.status === "busted") {
      sfx.lose();
      setBanner({
        won: false,
        text: th ? "ผิด! ไพ่สวนทาง" : "Wrong call!",
        sub: `-${fmt(stake)} ${th ? "พอยต์" : "points"} · ${streak} ${th ? "ครั้งติด" : "streak"}`,
      });
      if (!demo) void reloadHistory();
    }
  };

  // resume a live round (real mode): the chain is public progress, rank included
  useDeferredEffect(() => {
    if (!profile || demo) return;
    void supabase
      .from("tcg_arcade_rounds")
      .select("id,stake_value,status,payout_value,progress")
      .eq("user_id", profile.id)
      .eq("game", "hilo")
      .eq("status", "alive")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        const d = data as { id: string; stake_value: number; status: string; payout_value: number; progress: Progress };
        adopt({ round_id: d.id, status: d.status, stake_value: d.stake_value, payout_value: d.payout_value, progress: d.progress });
      });
  }, [profile?.id, demo]);

  const start = async () => {
    if (!canStart) return;
    setBanner(null);
    setNotice(null);
    setBusy(true);
    if (demo) {
      demoWallet.spend(points);
      const c = drawCard();
      setRoundId(uid());
      setStatus("alive");
      setStake(points);
      setProgress({ rank: c.rank, streak: 0, multiplier: 1, history: [c.rank], suits: [c.suit] });
      setBusy(false);
      sfx.bet();
      return;
    }
    const { data, error } = await supabase.rpc("tcg_hilo_start", {
      p_points: points,
      p_idem: uid(),
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    sfx.bet();
    adopt(data as View);
  };

  const guess = async (dir: "higher" | "lower") => {
    if (busy || status !== "alive" || !progress) return;
    const info = dir === "higher" ? higher : lower;
    if (!info) return;
    setBusy(true);
    setNotice(null);
    if (demo) {
      const next = drawCard();
      if (next.rank === rank) {
        // Round 56: a tie pushes — the tied card becomes current, nothing else moves.
        setProgress(appendCard(progress, next));
        setNotice(
          th
            ? "เสมอ! แต้มเท่ากันไม่แพ้ — ไพ่ใบนี้เป็นใบปัจจุบัน ทายต่อได้เลย"
            : "Tie! Equal ranks never lose — this card is now current, call again",
        );
        sfx.push();
        setBusy(false);
        return;
      }
      const win = dir === "higher" ? next.rank > rank : next.rank < rank;
      if (!win) {
        setProgress({ ...appendCard(progress, next), bust: true });
        setStatus("busted");
        sfx.lose();
        setBanner({ won: false, text: th ? "ผิด!" : "Wrong call!", sub: `-${fmt(stake)} ${th ? "พอยต์" : "points"} · ${streak} ${th ? "ครั้งติด" : "streak"}` });
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won: false,
              stake_value: stake,
              payout_value: 0,
              detail: { streak, multiplier: mult },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        const newMult = round4(mult * info.step);
        const newStreak = streak + 1;
        const nextProgress: Progress = { ...appendCard(progress, next), streak: newStreak, multiplier: newMult };
        if (newStreak >= 25) {
          const payout = Math.floor(stake * Math.min(newMult, cap));
          demoWallet.gain(payout);
          setProgress(nextProgress);
          setStatus("cashed");
          sfx.cashout();
          setBanner({ won: true, text: `${th ? "ครบ 25 ครั้ง!" : "25 streak!"} ×${newMult.toFixed(2)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}` });
          setDemoRounds((r) =>
            [
              {
                created_at: new Date().toISOString(),
                won: payout > stake,
                stake_value: stake,
                payout_value: payout,
                detail: { streak: newStreak, multiplier: newMult },
              } as RoundRow,
              ...r,
            ].slice(0, 8),
          );
        } else {
          setProgress(nextProgress);
          sfx.pop(nextProgress.streak);
        }
      }
      setBusy(false);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_hilo_guess", { p_round_id: roundId, p_dir: dir });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const v = data as View;
    adopt(v);
    if (v.tie) {
      setNotice(
        th
          ? "เสมอ! แต้มเท่ากันไม่แพ้ — ไพ่ใบนี้เป็นใบปัจจุบัน ทายต่อได้เลย"
          : "Tie! Equal ranks never lose — this card is now current, call again",
      );
      sfx.push();
    } else if (v.status === "alive") sfx.pop(v.progress.streak);
    else settleBanner(v);
  };

  const cashout = async () => {
    if (busy || status !== "alive" || streak < 1) return;
    setBusy(true);
    if (demo) {
      const payout = Math.floor(stake * Math.min(mult, cap));
      demoWallet.gain(payout);
      setStatus("cashed");
      setBusy(false);
      sfx.cashout();
      setBanner({ won: true, text: `${th ? "ถอนที่" : "Cashed"} ×${mult.toFixed(2)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}` });
      setDemoRounds((r) =>
        [
          {
            created_at: new Date().toISOString(),
            won: payout > stake,
            stake_value: stake,
            payout_value: payout,
            detail: { streak, multiplier: mult },
          } as RoundRow,
          ...r,
        ].slice(0, 8),
      );
      return;
    }
    const { data, error } = await supabase.rpc("tcg_hilo_cashout", { p_round_id: roundId });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const v = data as View;
    adopt(v);
    settleBanner(v);
  };

  return (
    <ArcadeLayout
      title={th ? "ไพ่สูง–ต่ำ" : "Hi-Lo"}
      sub={th ? "ทายว่าไพ่ใบต่อไปจะสูงหรือต่ำกว่า — นับเฉพาะแต้ม ไม่สนดอก แต้มเท่ากันไม่แพ้ (ใบนั้นเป็นใบปัจจุบันแทน) ถูกต่อเนื่องตัวคูณพุ่ง ถอนได้ทุกเมื่อ" : "Call the next card higher or lower — rank only, suits never count; an equal rank pushes and becomes the current card. Chain multipliers, cash out anytime"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center justify-center overflow-hidden px-4 py-8">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 40%, #7c5cff14, transparent 58%)" }}
          />
          <ResultBanner won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <style>{`@keyframes hilo-deal { from { opacity: 0; transform: rotateY(70deg) translateY(10px); } to { opacity: 1; transform: none; } }`}</style>

          {progress ? (
            <div key={`${progress.history.length}-${rank}`} className="flex flex-col items-center">
              <RankCard rank={rank} suit={suitAt(progress, Math.max(0, progress.history.length - 1))} bust={status === "busted"} />
              <div className="mt-3 font-mono text-xs text-white/45">
                {RANKS[rank]} · HP {(rank + 2) * 10}
                {status === "busted" && <span className="text-red-300"> · {th ? "ใบที่ทำแตก" : "the bust card"}</span>}
              </div>
              {notice && status === "alive" && (
                <div className="mt-3 rounded-full border border-amber-300/30 bg-amber-400/10 px-3.5 py-1.5 text-center text-xs font-semibold text-amber-200">
                  {notice}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-44 w-32 items-center justify-center rounded-xl border border-dashed border-white/15 bg-white/[0.03] text-center text-xs text-white/35 sm:h-52 sm:w-40">
              {th ? "ยังไม่มีไพ่\nเริ่มรอบเพื่อจั่ว" : "No card yet — start a round"}
            </div>
          )}

          {status === "alive" && (
            <div className="mt-6 grid w-full max-w-md grid-cols-2 gap-2.5">
              {(
                [
                  { dir: "lower" as const, info: lower, icon: ArrowDown, label: th ? "ต่ำกว่า" : "Lower" },
                  { dir: "higher" as const, info: higher, icon: ArrowUp, label: th ? "สูงกว่า" : "Higher" },
                ]
              ).map(({ dir, info, icon: Icon, label }) => (
                <button
                  key={dir}
                  type="button"
                  disabled={busy || !info}
                  onClick={() => guess(dir)}
                  className={cn(
                    "rounded-2xl border px-3 py-3 text-left transition",
                    info
                      ? "border-white/[0.12] bg-white/[0.05] hover:border-violet/60 hover:bg-violet/15"
                      : "cursor-not-allowed border-white/[0.06] bg-white/[0.02] opacity-40",
                  )}
                >
                  <span className="flex items-center gap-1.5 font-display text-base font-extrabold text-white">
                    <Icon className={cn("h-5 w-5", dir === "higher" ? "text-emerald-300" : "text-sky-300")} />
                    {label}
                  </span>
                  <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-white/50">
                    {info ? `×${info.step.toFixed(2)} · ${info.chance.toFixed(1)}%` : th ? "เป็นไปไม่ได้" : "impossible"}
                  </span>
                </button>
              ))}
            </div>
          )}

          {progress && progress.history.length > 1 && (
            <div className="mt-6 flex max-w-full flex-wrap items-end justify-center gap-1.5 px-2">
              {progress.history.map((r, i) => (
                <div key={i} className={cn(i === progress.history.length - 1 && status === "alive" && "opacity-40 scale-90")}>
                  <RankCard rank={r} suit={suitAt(progress, i)} small />
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 grid w-full max-w-md grid-cols-3 gap-2 text-center">
            {[
              { label: th ? "ถูกติดต่อกัน" : "Streak", value: `${streak}` },
              { label: th ? "ตัวคูณตอนนี้" : "Multiplier", value: `×${mult.toFixed(2)}` },
              { label: th ? "ถอนตอนนี้ได้" : "Cash out", value: fmt(potential) },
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
            {status === "alive" ? (
              <>
                <div className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-sm text-white/60">
                  {th ? "เดิมพันรอบนี้" : "This round"}: <span className="font-mono font-bold text-white">{fmt(stake)}</span>
                  <span className="text-white/30"> · </span>
                  {th ? "ถูก" : "streak"} <span className="font-mono font-bold text-gold">{streak}</span>
                </div>
                <Button onClick={cashout} disabled={busy || streak < 1} className="w-full">
                  <HandCoins className="mr-1.5 h-4 w-4" />
                  {streak < 1
                    ? th
                      ? "ทายถูกก่อนถึงถอนได้"
                      : "One correct call to cash out"
                    : `${th ? "ถอน" : "Cash out"} ${fmt(potential)}`}
                </Button>
                <p className="text-center text-[11px] text-white/35">
                  {th ? `ตัวคูณสูงสุด ×${fmt(cap)} · เสมอไม่แพ้ ไพ่ใบนั้นเป็นใบปัจจุบันแทน` : `Cap ×${fmt(cap)} · ties push — the tied card becomes current`}
                </p>
              </>
            ) : (
              <>
                <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={busy} />
                {!demo && !profile ? (
                  <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                    {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
                  </p>
                ) : (
                  <Button onClick={start} disabled={!canStart} className="w-full">
                    {busy ? (th ? "กำลังจั่ว…" : "Dealing…") : th ? "จั่วไพ่ใบแรก" : "Deal first card"}
                  </Button>
                )}
              </>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { streak?: number; multiplier?: number } | null;
              return d?.streak !== undefined
                ? `${th ? "ถูก" : "Streak"} ${d.streak} · ×${Number(d.multiplier ?? 0).toFixed(2)}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
