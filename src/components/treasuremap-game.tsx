"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

export function TreasureMapGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;
  const mult = step === 0 ? 1 : Number((1 + step * 0.45).toFixed(2));

  function start() {
    if (playing || stake < 10 || stake > balance) return;
    sfx.click();
    if (demo) applyDemoDelta(-stake);
    setActiveStake(stake);
    setStep(0);
    setBanner(null);
    setPlaying(true);
  }

  function advance() {
    if (!playing) return;
    sfx.click();
    if (Math.random() < 0.24) {
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ติดกับดัก! -${fmt(activeStake)} พอยต์` : `Trap! -${fmt(activeStake)}` });
      setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "TRAP", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    } else {
      setStep((s) => Math.min(10, s + 1));
    }
  }

  function cashOut() {
    if (!playing || step === 0) return;
    const payout = Math.floor(activeStake * mult);
    const net = payout - activeStake;
    if (demo) applyDemoDelta(payout);
    setPlaying(false);
    sfx.win();
    setBanner({ won: true, text: th ? `ถอน ×${mult} · +${fmt(payout)} พอยต์` : `Cashed ×${mult} · +${fmt(payout)}` });
    setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
  }

  return (
    <ArcadeLayout
      title={th ? "เดินแผนที่ล่าสมบัติ" : "Treasure Map"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-gradient-to-b from-amber-950/35 to-black/70 p-6">
          <div className="grid w-full max-w-md grid-cols-5 gap-2">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className={`flex h-12 items-center justify-center rounded-xl border text-lg font-bold ${
                  i < step ? "border-amber-400 bg-amber-400/20 text-amber-300" : "border-white/10 bg-white/5 text-white/35"
                }`}
              >
                {i < step ? <Flag className="h-5 w-5" /> : `${i + 1}`}
              </div>
            ))}
          </div>
          <div className="font-display text-2xl font-black text-amber-300">×{mult.toFixed(2)}</div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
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
        </>
      }
    />
  );
}
