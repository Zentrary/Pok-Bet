"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, Card, ResultSummary, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const CAPSULES = [
  { label: "0×", mult: 0, emoji: "💨" },
  { label: "1.5×", mult: 1.5, emoji: "🔵" },
  { label: "3×", mult: 3, emoji: "🟢" },
  { label: "8×", mult: 8, emoji: "🟣" },
  { label: "25×", mult: 25, emoji: "🟡" },
];

export function ClawGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [pointsText, setPointsText] = useState("100");
  const [pos, setPos] = useState(50);
  const [dropping, setDropping] = useState(false);
  const [caught, setCaught] = useState<typeof CAPSULES[number] | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<ArcadeHistoryRow[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function drop() {
    if (dropping || stake < 10 || stake > balance) return;
    setDropping(true);
    sfx.click();
    setBanner(null);
    setCaught(null);

    await new Promise((r) => setTimeout(r, 900));
    const r = Math.random();
    const res = r < 0.02 ? CAPSULES[4] : r < 0.08 ? CAPSULES[3] : r < 0.22 ? CAPSULES[2] : r < 0.52 ? CAPSULES[1] : CAPSULES[0];
    setCaught(res);

    const payout = Math.floor(stake * res.mult);
    const net = payout - stake;
    if (wallet.demo) wallet.applyDemoDelta(net);

    if (payout > 0) {
      sfx.win();
      setBanner({ won: true, text: th ? `คีบได้ ${res.emoji} ${res.label} · +${fmt(payout)} พอยต์` : `Caught ${res.label} · +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `พลาดเป้า! -${fmt(stake)} พอยต์` : `Missed! -${fmt(stake)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: res.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setDropping(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ตู้คีบกาชา" : "Gacha Claw"}
      sub=""
      stage={
        <div className="relative flex min-h-[340px] flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-fuchsia-950/35 to-black/70 p-6">
          <div className="relative h-48 w-full border-b border-white/10">
            <div
              className="absolute top-0 -translate-x-1/2 transition-all duration-300"
              style={{ left: `${pos}%`, transform: `translate(-50%, ${dropping ? "110px" : "0px"})` }}
            >
              <div className="mx-auto h-10 w-0.5 bg-white/40" />
              <div className="text-3xl">🪝</div>
            </div>
            {caught && (
              <div className="absolute inset-x-0 bottom-4 text-center text-4xl animate-bounce">{caught.emoji}</div>
            )}
          </div>
          <div className="mt-4">
            <input
              type="range"
              min={15}
              max={85}
              value={pos}
              disabled={dropping}
              onChange={(e) => setPos(Number(e.target.value))}
              className="w-full accent-fuchsia-400"
            />
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={dropping} accent="#e879f9" />
            <button type="button" disabled={dropping || stake < 10 || stake > balance} onClick={drop} className="h-12 w-full rounded-xl bg-fuchsia-500 font-display text-base font-extrabold text-white transition hover:bg-fuchsia-400 disabled:opacity-40">
              {dropping ? (th ? "กำลังคีบ..." : "Grabbing...") : (th ? "ปล่อยที่คีบ" : "Drop Claw")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
