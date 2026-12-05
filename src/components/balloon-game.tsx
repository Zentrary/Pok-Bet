"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

export function BalloonGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [mult, setMult] = useState(1.0);
  const [popped, setPopped] = useState(false);
  const [activeStake, setActiveStake] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  function start() {
    if (playing || stake < 10 || stake > balance) return;
    sfx.click();
    if (demo) applyDemoDelta(-stake);
    setActiveStake(stake);
    setMult(1.0);
    setPopped(false);
    setBanner(null);
    setPlaying(true);
  }

  function pump() {
    if (!playing) return;
    sfx.click();
    const popChance = Math.min(0.45, 0.08 + (mult - 1) * 0.04);
    if (Math.random() < popChance) {
      setPopped(true);
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ลูกโป่งแตก! -${fmt(activeStake)} พอยต์` : `Popped! -${fmt(activeStake)}` });
      setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "POP", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    } else {
      setMult((m) => Number((m * 1.22).toFixed(2)));
    }
  }

  function cashOut() {
    if (!playing || mult <= 1.0) return;
    const payout = Math.floor(activeStake * mult);
    const net = payout - activeStake;
    if (demo) applyDemoDelta(payout);
    setPlaying(false);
    sfx.win();
    setBanner({ won: true, text: th ? `ถอน ×${mult.toFixed(2)} · +${fmt(payout)} พอยต์` : `Cashed ×${mult.toFixed(2)} · +${fmt(payout)}` });
    setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult.toFixed(2)}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
  }

  const size = Math.min(200, 88 + (mult - 1) * 24);

  return (
    <ArcadeLayout
      title={th ? "เป่าลูกโป่ง" : "Balloon Pop"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-rose-950/35 to-black/60 p-6">
          <div
            className={`flex items-center justify-center rounded-full font-display font-black text-white shadow-[0_0_40px_rgba(244,63,94,0.35)] transition-all duration-200 ${
              popped ? "scale-125 bg-red-500/20 text-red-400" : "bg-gradient-to-b from-rose-400 to-rose-600"
            }`}
            style={{ width: size, height: size }}
          >
            {popped ? "POP!" : `×${mult.toFixed(2)}`}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#fb7185" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-rose-500 font-display text-base font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-40">
                {th ? "เริ่มเป่าลูกโป่ง" : "Start"}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={pump} className="h-12 rounded-xl bg-rose-500 font-display text-sm font-extrabold text-white hover:bg-rose-400">
                  {th ? "สูบลม (+)" : "Pump (+)"}
                </button>
                <button type="button" disabled={mult <= 1.0} onClick={cashOut} className="h-12 rounded-xl bg-emerald-500 font-display text-sm font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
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
