"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const SEGMENTS = [
  { label: "0×", mult: 0, color: "#334155" },
  { label: "1.5×", mult: 1.5, color: "#0ea5e9" },
  { label: "0.5×", mult: 0.5, color: "#64748b" },
  { label: "2×", mult: 2, color: "#10b981" },
  { label: "0×", mult: 0, color: "#334155" },
  { label: "5×", mult: 5, color: "#8b5cf6" },
  { label: "1.2×", mult: 1.2, color: "#0ea5e9" },
  { label: "10×", mult: 10, color: "#f59e0b" },
];

export function MegaWheelGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  async function spin() {
    if (spinning || stake < 10 || stake > balance) return;
    setSpinning(true);
    sfx.click();
    setBanner(null);

    const idx = Math.floor(Math.random() * SEGMENTS.length);
    const segAngle = 360 / SEGMENTS.length;
    const targetRot = rotation + 1440 + (360 - idx * segAngle - segAngle / 2);
    setRotation(targetRot);

    await new Promise((r) => setTimeout(r, 2600));
    const seg = SEGMENTS[idx];
    const payout = Math.floor(stake * seg.mult);
    const net = payout - stake;
    if (demo) applyDemoDelta(net);

    if (payout >= stake) {
      sfx.win();
      setBanner({ won: true, text: th ? `ได้ ${seg.label} · +${fmt(payout)} พอยต์` : `Hit ${seg.label} · +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ได้ ${seg.label} · คืน ${fmt(payout)} พอยต์` : `Hit ${seg.label} · ${fmt(payout)}` });
    }
    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: seg.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setSpinning(false);
  }

  return (
    <ArcadeLayout
      title={th ? "วงล้อโบนัส" : "Mega Wheel"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-violet-950/35 to-black/60 p-6">
          <div className="relative">
            <div className="absolute -top-3 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-x-8 border-t-[14px] border-x-transparent border-t-amber-400" />
            <div
              className="h-60 w-60 rounded-full border-4 border-white/20 shadow-[0_0_40px_rgba(139,92,246,0.25)] transition-transform duration-[2500ms] ease-out"
              style={{
                transform: `rotate(${rotation}deg)`,
                background: `conic-gradient(${SEGMENTS.map((s, i) => `${s.color} ${i * 45}deg ${(i + 1) * 45}deg`).join(", ")})`,
              }}
            />
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={spinning} accent="#a78bfa" />
            <button
              type="button"
              disabled={spinning || stake < 10 || stake > balance}
              onClick={spin}
              className="h-12 w-full rounded-xl bg-violet-500 font-display text-base font-extrabold text-white transition hover:bg-violet-400 disabled:opacity-40"
            >
              {spinning ? (th ? "กำลังหมุน..." : "Spinning...") : (th ? "หมุนวงล้อ" : "Spin Wheel")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
