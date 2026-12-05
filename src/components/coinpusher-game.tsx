"use client";

import { useState } from "react";
import { Coins } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

export function CoinPusherGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [coins, setCoins] = useState(14);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  async function dropCoin() {
    if (busy || stake < 10 || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setCoins((c) => Math.min(24, c + 1));

    await new Promise((r) => setTimeout(r, 550));
    const r = Math.random();
    const mult = r < 0.03 ? 10 : r < 0.12 ? 3 : r < 0.35 ? 1.5 : r < 0.6 ? 0.5 : 0;
    const payout = Math.floor(stake * mult);
    const net = payout - stake;
    if (demo) applyDemoDelta(net);

    if (payout >= stake) {
      sfx.win();
      setBanner({ won: true, text: th ? `เหรียญร่วง! ×${mult} · +${fmt(payout)} พอยต์` : `Coins fell! ×${mult} · +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ค้างบนถาด · คืน ${fmt(payout)} พอยต์` : `Stuck · ${fmt(payout)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ตู้ดันเหรียญ" : "Coin Pusher"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-yellow-950/35 to-black/70 p-6">
          <div className="flex w-full max-w-sm flex-wrap justify-center gap-2 rounded-xl border border-amber-400/25 bg-black/50 p-5">
            {Array.from({ length: coins }).map((_, i) => (
              <Coins key={i} className="h-6 w-6 text-amber-400 animate-pulse" />
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#eab308" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={dropCoin} className="h-12 w-full rounded-xl bg-yellow-400 font-display text-base font-extrabold text-black hover:bg-yellow-300 disabled:opacity-40">
              {busy ? (th ? "กำลังดัน..." : "Pushing...") : (th ? "หยอดเหรียญ" : "Drop Coin")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
