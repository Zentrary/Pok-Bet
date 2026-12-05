"use client";

import { useState } from "react";
import { CircleDot } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const POCKETS = [15, 3, 1.2, 0.4, 0.2, 0.4, 1.2, 3, 15];

export function PachinkoGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  async function launch() {
    if (busy || stake < 10 || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setLanded(null);

    await new Promise((r) => setTimeout(r, 700));
    const idx = Math.floor(Math.random() * POCKETS.length);
    setLanded(idx);
    const mult = POCKETS[idx];
    const payout = Math.floor(stake * mult);
    const net = payout - stake;
    if (demo) applyDemoDelta(net);

    if (payout >= stake) {
      sfx.win();
      setBanner({ won: true, text: th ? `ลงช่อง ×${mult} · +${fmt(payout)} พอยต์` : `Pocket ×${mult} · +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ลงช่อง ×${mult} · คืน ${fmt(payout)} พอยต์` : `Pocket ×${mult} · ${fmt(payout)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ปาจิงโกะ" : "Pachinko"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-between rounded-2xl border border-white/10 bg-gradient-to-b from-indigo-950/35 to-black/70 p-6">
          <div className="my-auto flex h-16 w-16 items-center justify-center rounded-full border border-indigo-400/30 bg-indigo-500/15">
            <CircleDot className={`h-8 w-8 text-indigo-300 ${busy ? "animate-bounce" : ""}`} />
          </div>
          <div className="grid w-full grid-cols-9 gap-1">
            {POCKETS.map((m, i) => (
              <div
                key={i}
                className={`rounded-lg border py-2 text-center font-mono text-[11px] font-bold ${
                  landed === i ? "border-amber-400 bg-amber-400/25 text-white" : "border-white/10 bg-white/5 text-white/65"
                }`}
              >
                {m}×
              </div>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#818cf8" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={launch} className="h-12 w-full rounded-xl bg-indigo-500 font-display text-base font-extrabold text-white hover:bg-indigo-400 disabled:opacity-40">
              {busy ? (th ? "กำลังยิงลูกเหล็ก..." : "Launching...") : (th ? "ยิงลูกปาจิงโกะ" : "Launch Ball")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
