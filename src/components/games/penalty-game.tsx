"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowDownRight, ArrowUp, ArrowUpLeft, ArrowUpRight, ShieldAlert, Trophy } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, arcadeError, newIdem, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";
import { fmt } from "@/lib/utils";

const ZONES = [
  { Icon: ArrowUpLeft, label: "ซ้ายบน" },
  { Icon: ArrowUp, label: "กลางบน" },
  { Icon: ArrowUpRight, label: "ขวาบน" },
  { Icon: ArrowDownLeft, label: "ซ้ายล่าง" },
  { Icon: ArrowDownRight, label: "ขวาล่าง" },
];

function resolvePenaltyShot(zone: number) {
  const saveZone = Math.floor(Math.random() * ZONES.length);
  return { saveZone, saved: zone === saveZone || Math.random() < 0.22 };
}

export function PenaltyGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("penalty", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [roundIdem, setRoundIdem] = useState("");
  const [streak, setStreak] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [keeper, setKeeper] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.won ? `×${Number(r.detail?.multiplier ?? 1).toFixed(2)}` : "SAVED",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;
  const mult = streak === 0 ? 1 : Number((Math.pow(1.92, streak)).toFixed(2));

  async function start() {
    if (playing || stake < config.min_points || stake > balance) return;
    sfx.click();
    if (wallet.demo) {
      wallet.applyDemoDelta(-stake);
      setActiveStake(stake);
      setStreak(0);
      setKeeper(null);
      setBanner(null);
      setPlaying(true);
      return;
    }
    const idem = newIdem();
    const { data, error } = await supabase.rpc("tcg_penalty_start", {
      p_points: stake,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { balance: number };
    wallet.setWallet(res.balance);
    setRoundIdem(idem);
    setActiveStake(stake);
    setStreak(0);
    setKeeper(null);
    setBanner(null);
    setPlaying(true);
  }

  async function shoot(zone: number) {
    if (!playing) return;
    sfx.click();
    if (wallet.demo) {
      const result = resolvePenaltyShot(zone);
      setKeeper(result.saveZone);
      if (result.saved) {
        setPlaying(false);
        sfx.lose();
        setBanner({ won: false, text: th ? `ผู้รักษาประตูเซฟ!` : `Saved!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${streak} ${th ? "ประตูติด" : "goals"}` });
        setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "SAVED", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
        setTimeout(() => setKeeper(null), 1200);
      } else {
        sfx.win();
        setStreak((s) => s + 1);
        setKeeper(null);
      }
      return;
    }
    const { data, error } = await supabase.rpc("tcg_penalty_shoot", {
      p_round_idem: roundIdem,
      p_direction: zone + 1,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { scored: boolean; goals: number; balance: number };
    wallet.setWallet(res.balance);
    if (!res.scored) {
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ผู้รักษาประตูเซฟ!` : `Saved!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${streak} ${th ? "ประตูติด" : "goals"}` });
      void reloadHistory();
    } else {
      sfx.win();
      setStreak(res.goals);
    }
  }

  async function cashOut() {
    if (!playing || streak === 0) return;
    if (wallet.demo) {
      const payout = Math.floor(activeStake * mult);
      const net = payout - activeStake;
      wallet.applyDemoDelta(payout);
      setPlaying(false);
      sfx.win();
      setBanner({ won: true, text: th ? `ถอน ×${mult}` : `Cashed ×${mult}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ${streak} ${th ? "ประตู" : "goals"}` });
      setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      return;
    }
    const { data, error } = await supabase.rpc("tcg_penalty_cashout", {
      p_round_idem: roundIdem,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { payout_points: number; multiplier: number; balance: number };
    wallet.setWallet(res.balance);
    setPlaying(false);
    sfx.win();
    setBanner({ won: true, text: th ? `ถอน ×${Number(res.multiplier).toFixed(2)}` : `Cashed ×${Number(res.multiplier).toFixed(2)}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ${streak} ${th ? "ประตู" : "goals"}` });
    void reloadHistory();
  }

  return (
    <ArcadeLayout
      title={th ? "ยิงจุดโทษ" : "Penalty Shootout"}
      sub={th ? "ยิง 5 ทิศ สะสม ×1.92 ต่อประตู — ถอนก่อนโดนเซฟ" : "5 directions, ×1.92 per goal — cash out before a save"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #22c55e12, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              <Trophy className="h-4 w-4 text-emerald-300" /> {th ? "สตรีค" : "Streak"} <span className="font-mono text-emerald-300">{streak}</span>
            </div>
            <div className="rounded-full bg-emerald-500/15 px-2.5 py-1 font-mono text-sm font-black text-emerald-300">×{mult.toFixed(2)}</div>
          </div>

          <div className="mt-6 grid w-full max-w-sm mx-auto grid-cols-3 gap-2 rounded-2xl border-2 border-white/15 bg-gradient-to-b from-green-900/30 to-black/40 p-4">
            {/* goal net visualization */}
            <div className="col-span-3 mb-1 h-1 rounded-full bg-white/15" />
            {ZONES.map(({ Icon }, i) => (
              <button
                key={i}
                type="button"
                disabled={!playing}
                onClick={() => shoot(i)}
                className={`flex h-[4.5rem] items-center justify-center rounded-xl border text-white/80 transition ${keeper === i ? "border-red-400 bg-red-500/20 text-red-300 animate-pulse" : playing ? "border-white/10 bg-white/5 hover:border-emerald-400/60 hover:bg-emerald-500/15 hover:text-white" : "border-white/5 bg-white/[0.02]"} disabled:opacity-40`}
              >
                {keeper === i ? <ShieldAlert className="h-7 w-7" /> : <Icon className="h-6 w-6" />}
              </button>
            ))}
            <div className="col-span-3 mt-1 text-center text-[10px] uppercase tracking-widest text-white/25">{th ? "เลือกทิศยิง" : "Pick a direction"}</div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ต่อประตู" : "Per goal"}</div><div className="font-mono text-sm font-bold text-white">×1.92</div></div>
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ตอนนี้" : "Now"}</div><div className="font-mono text-sm font-bold text-emerald-300">×{mult.toFixed(2)}</div></div>
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ถอนได้" : "Cash"}</div><div className="font-mono text-sm font-bold text-white">{streak ? fmt(Math.floor(activeStake * mult)) : "—"}</div></div>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#22c55e" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-green-500 font-display text-base font-extrabold text-black hover:bg-green-400 disabled:opacity-40">
                {th ? "เริ่มยิงจุดโทษ" : "Kick Off"}
              </button>
            ) : (
              <button type="button" disabled={streak === 0} onClick={cashOut} className="h-12 w-full rounded-xl bg-amber-400 font-display text-base font-extrabold text-black hover:bg-amber-300 disabled:opacity-40">
                {th ? `ถอน ${fmt(Math.floor(activeStake * mult))} · ×${mult.toFixed(2)}` : `Cash Out ${fmt(Math.floor(activeStake * mult))} · ×${mult.toFixed(2)}`}
              </button>
            )}
            <p className="text-center text-[11px] text-white/30">{th ? "ยิงเข้าเพิ่มตัวคูณทันที — โดนเซฟเสียทั้งก้อน" : "Each goal boosts the multiplier — a save loses the stake"}</p>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
