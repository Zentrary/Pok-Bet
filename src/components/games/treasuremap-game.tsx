"use client";

import { useState } from "react";
import { Flag, MapPinned, Skull, Gem } from "lucide-react";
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

export function TreasureMapGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("treasuremap", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [roundIdem, setRoundIdem] = useState("");
  const [step, setStep] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.won ? `×${Number(r.detail?.multiplier ?? 1).toFixed(2)}` : "TRAP",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;
  const mult = step === 0 ? 1 : Number((1 + step * 0.45).toFixed(2));

  async function start() {
    if (playing || stake < config.min_points || stake > balance) return;
    sfx.click();
    if (wallet.demo) {
      wallet.applyDemoDelta(-stake);
      setActiveStake(stake);
      setStep(0);
      setBanner(null);
      setPlaying(true);
      return;
    }
    const idem = newIdem();
    const { data, error } = await supabase.rpc("tcg_treasuremap_start", {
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
    setStep(0);
    setBanner(null);
    setPlaying(true);
  }

  async function advance() {
    if (!playing) return;
    sfx.click();
    if (wallet.demo) {
      if (Math.random() < 0.24) {
        setPlaying(false);
        sfx.lose();
        setBanner({ won: false, text: th ? `ติดกับดัก!` : `Trap!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${th ? `เดินมา ${step} ช่อง` : `${step} steps`}` });
        setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "TRAP", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      } else {
        const ns = Math.min(10, step + 1);
        setStep(ns);
        sfx.win();
        if (ns === 10) {
          const payout = Math.floor(activeStake * Number((1 + 10 * 0.45).toFixed(2)));
          wallet.applyDemoDelta(payout);
          setPlaying(false);
          setBanner({ won: true, text: th ? `ถึงสมบัติ!` : `Treasure!`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ×${Number((1 + 10 * 0.45).toFixed(2))}` });
          setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net: payout - activeStake, label: "×5.50", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
        }
      }
      return;
    }
    const { data, error } = await supabase.rpc("tcg_treasuremap_step", {
      p_round_idem: roundIdem,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { trap: boolean; steps: number; balance: number };
    wallet.setWallet(res.balance);
    if (res.trap) {
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ติดกับดัก!` : `Trap!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${th ? `เดินมา ${step} ช่อง` : `${step} steps`}` });
      void reloadHistory();
    } else {
      setStep(res.steps);
      sfx.win();
      if (res.steps >= 10) {
        await cashOut();
      }
    }
  }

  async function cashOut() {
    if (!playing || step === 0) return;
    if (wallet.demo) {
      const payout = Math.floor(activeStake * mult);
      const net = payout - activeStake;
      wallet.applyDemoDelta(payout);
      setPlaying(false);
      sfx.win();
      setBanner({ won: true, text: th ? `ถอน ×${mult.toFixed(2)}` : `Cashed ×${mult.toFixed(2)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ${step}/10` });
      setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult.toFixed(2)}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      return;
    }
    const { data, error } = await supabase.rpc("tcg_treasuremap_cashout", {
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
    setBanner({ won: true, text: th ? `ถอน ×${Number(res.multiplier).toFixed(2)}` : `Cashed ×${Number(res.multiplier).toFixed(2)}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ${step}/10` });
    void reloadHistory();
  }

  return (
    <ArcadeLayout
      title={th ? "แผนที่ล่าสมบัติ" : "Treasure Map"}
      sub={th ? "เดินทีละช่อง +0.45× ต่อก้าว · กับดัก 24% ต่อก้าว · ถอนได้ทุกเมื่อ · ครบ 10 ช่องรับ ×5.50" : "Advance +0.45× per step — 24% trap per step. Cash out anytime. 10 steps pays ×5.50"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #f59e0b10, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><MapPinned className="h-4 w-4 text-amber-300" /> {th ? "แผนที่" : "Map"} {step}/10</span>
            <span className="font-mono text-amber-300">×{mult.toFixed(2)}</span>
          </div>

          <div className="mt-5 grid w-full grid-cols-5 gap-2">
            {Array.from({ length: 10 }).map((_, i) => {
              const done = i < step;
              const current = i === step && playing;
              return (
                <div
                  key={i}
                  className={`flex h-14 items-center justify-center rounded-xl border text-lg font-bold transition ${done ? "border-amber-400 bg-amber-400/20 text-amber-300" : current ? "border-amber-300/60 bg-amber-500/10 text-amber-200 animate-pulse" : "border-white/10 bg-white/5 text-white/30"}`}
                >
                  {done ? <Flag className="h-5 w-5" /> : current ? <Gem className="h-4 w-4" /> : `${i + 1}`}
                </div>
              );
            })}
          </div>

          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-black/40">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all" style={{ width: `${step * 10}%` }} />
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { k: th ? "ตัวคูณตอนนี้" : "Now", v: `×${mult.toFixed(2)}` },
              { k: th ? "ถอนได้" : "Cash", v: step ? fmt(Math.floor(activeStake * mult)) : "—" },
              { k: th ? "เสี่ยง" : "Trap", v: "24%" },
            ].map((s) => (
              <div key={s.k} className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2">
                <div className="text-[10px] uppercase tracking-wider text-white/35">{s.k}</div>
                <div className="font-mono text-sm font-bold text-white">{s.v}</div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-white/30">
            <Skull className="h-3.5 w-3.5" /> {th ? "กับดักสุ่ม 24% ทุกก้าว — ถอนก่อนเจอ" : "24% trap each step — cash out before it hits"}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#f59e0b" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-amber-400 font-display text-base font-extrabold text-black hover:bg-amber-300 disabled:opacity-40">
                {th ? "เริ่มล่าสมบัติ" : "Start Hunt"}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={advance} className="h-12 rounded-xl bg-amber-500 font-display text-sm font-extrabold text-black hover:bg-amber-400">
                  {th ? "เดินหน้า" : "Advance"}
                </button>
                <button type="button" disabled={step === 0} onClick={cashOut} className="h-12 rounded-xl bg-emerald-500 font-display text-sm font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
                  {th ? `ถอน ${fmt(Math.floor(activeStake * mult))}` : `Cash ${fmt(Math.floor(activeStake * mult))}`}
                </button>
              </div>
            )}
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา" : "Rules"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "เดินทีละช่อง สะสม +0.45× ต่อก้าว สูงสุด 10 ก้าว = ×5.50" : "+0.45× per step, up to 10 steps = ×5.50."}</li>
              <li>{th ? "แต่ละก้าวมีโอกาสเจอกับดัก 24% ถ้าเจอเสียเดิมพันทั้งก้อน" : "24% trap chance each step — a trap loses the stake."}</li>
              <li>{th ? "ถอนเมื่อไรก็ได้หลังเดินแล้ว" : "Cash out anytime after at least one step."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
