"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, Card, ResultSummary, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const ORES = [
  { emoji: "🪨", label: "0×", mult: 0 },
  { emoji: "🪙", label: "1.5×", mult: 1.5 },
  { emoji: "🥇", label: "3×", mult: 3 },
  { emoji: "💎", label: "10×", mult: 10 },
];

export function GoldMinerGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<typeof ORES[number] | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<ArcadeHistoryRow[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function mine() {
    if (busy || stake < 10 || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setFound(null);

    await new Promise((r) => setTimeout(r, 700));
    const r = Math.random();
    const res = r < 0.04 ? ORES[3] : r < 0.16 ? ORES[2] : r < 0.45 ? ORES[1] : ORES[0];
    setFound(res);

    const payout = Math.floor(stake * res.mult);
    const net = payout - stake;
    if (wallet.demo) wallet.applyDemoDelta(net);

    if (payout > 0) {
      sfx.win();
      setBanner({ won: true, text: th ? `ขุดได้ ${res.emoji} ${res.label} · +${fmt(payout)} พอยต์` : `Mined ${res.label} · +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `เจอหิน! -${fmt(stake)} พอยต์` : `Rock! -${fmt(stake)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: res.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ขุดทอง" : "Gold Miner"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-amber-950/40 to-stone-950 p-6">
          <div className="text-6xl">{busy ? "⛏️" : found ? found.emoji : "🏔️"}</div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#f59e0b" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={mine} className="h-12 w-full rounded-xl bg-amber-500 font-display text-base font-extrabold text-black hover:bg-amber-400 disabled:opacity-40">
              {busy ? (th ? "กำลังขุด..." : "Mining...") : (th ? "ปล่อยตะขอขุด" : "Drop Hook")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
