"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const HORSES = [
  { id: 1, name: "#1", mult: 2.5 },
  { id: 2, name: "#2", mult: 3.5 },
  { id: 3, name: "#3", mult: 5 },
  { id: 4, name: "#4", mult: 8 },
];

export function HorseRacingGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState(1);
  const [racing, setRacing] = useState(false);
  const [progress, setProgress] = useState([0, 0, 0, 0]);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  async function race() {
    if (racing || stake < 10 || stake > balance) return;
    setRacing(true);
    sfx.click();
    setBanner(null);
    setProgress([0, 0, 0, 0]);

    const winnerIdx = Math.floor(Math.random() * 4);
    for (let step = 1; step <= 10; step++) {
      await new Promise((r) => setTimeout(r, 120));
      setProgress((p) => p.map((_, i) => Math.min(100, step * 10 - (i === winnerIdx ? 0 : Math.floor(Math.random() * 12)))));
    }

    const won = winnerIdx + 1 === pick;
    const mult = HORSES[winnerIdx].mult;
    const payout = won ? Math.floor(stake * mult) : 0;
    const net = payout - stake;
    if (demo) applyDemoDelta(net);

    if (won) {
      sfx.win();
      setBanner({ won: true, text: th ? `ม้า #${winnerIdx + 1} เข้าเส้นชัย! +${fmt(payout)} พอยต์` : `Horse #${winnerIdx + 1} won! +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ม้า #${winnerIdx + 1} ชนะ · แพ้ -${fmt(stake)} พอยต์` : `Horse #${winnerIdx + 1} won · -${fmt(stake)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `#${winnerIdx + 1}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setRacing(false);
  }

  return (
    <ArcadeLayout
      title={th ? "แข่งม้า" : "Horse Racing"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col justify-center gap-3 rounded-2xl border border-white/10 bg-gradient-to-b from-emerald-950/35 to-black/60 p-6">
          {HORSES.map((h, i) => (
            <button
              key={h.id}
              type="button"
              disabled={racing}
              onClick={() => setPick(h.id)}
              className={`flex items-center gap-3 rounded-xl border p-3 transition ${
                pick === h.id ? "border-emerald-400 bg-emerald-500/15" : "border-white/10 bg-white/5"
              }`}
            >
              <span className="w-8 font-mono text-xs font-bold text-white">{h.name}</span>
              <div className="relative h-4 flex-1 overflow-hidden rounded-full bg-black/50">
                <div className="h-full bg-emerald-400 transition-all duration-150" style={{ width: `${progress[i]}%` }} />
              </div>
              <span className="w-10 text-right font-mono text-xs font-bold text-amber-300">{h.mult}×</span>
            </button>
          ))}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={racing} accent="#10b981" />
            <button type="button" disabled={racing || stake < 10 || stake > balance} onClick={race} className="h-12 w-full rounded-xl bg-emerald-500 font-display text-base font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
              {racing ? (th ? "กำลังแข่ง..." : "Racing...") : (th ? `แทงม้า #${pick}` : `Bet #${pick}`)}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
