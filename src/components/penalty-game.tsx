"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowDownRight, ArrowUp, ArrowUpLeft, ArrowUpRight, ShieldAlert } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const ZONES = [ArrowUpLeft, ArrowUp, ArrowUpRight, ArrowDownLeft, ArrowDownRight];

export function PenaltyGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [streak, setStreak] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [keeper, setKeeper] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;
  const mult = streak === 0 ? 1 : Number((Math.pow(1.92, streak)).toFixed(2));

  function start() {
    if (playing || stake < 10 || stake > balance) return;
    sfx.click();
    if (demo) applyDemoDelta(-stake);
    setActiveStake(stake);
    setStreak(0);
    setKeeper(null);
    setBanner(null);
    setPlaying(true);
  }

  function shoot(zone: number) {
    if (!playing) return;
    sfx.click();
    const saveZone = Math.floor(Math.random() * 5);
    setKeeper(saveZone);
    if (zone === saveZone || Math.random() < 0.25) {
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ผู้รักษาประตูเซฟได้! -${fmt(activeStake)} พอยต์` : `Saved! -${fmt(activeStake)}` });
      setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "SAVED", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    } else {
      sfx.win();
      setStreak((s) => s + 1);
    }
  }

  function cashOut() {
    if (!playing || streak === 0) return;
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
      title={th ? "ยิงจุดโทษ" : "Penalty Shootout"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-green-950/40 to-black/60 p-6">
          <div className="mb-4 text-sm font-bold text-emerald-300">
            {playing ? (th ? `ตัวคูณปัจจุบัน: ×${mult}` : `Current: ×${mult}`) : (th ? "พร้อมยิงจุดโทษ" : "Ready")}
          </div>
          <div className="grid w-full max-w-sm grid-cols-3 gap-2 rounded-xl border-2 border-white/25 bg-black/40 p-4">
            {ZONES.map((Icon, i) => (
              <button
                key={i}
                type="button"
                disabled={!playing}
                onClick={() => shoot(i)}
                className={`flex h-16 items-center justify-center rounded-lg border text-white/80 transition ${
                  keeper === i ? "border-red-400 bg-red-500/20 text-red-300" : "border-white/10 bg-white/5 hover:border-emerald-400/60 hover:bg-emerald-500/15"
                } disabled:opacity-40`}
              >
                {keeper === i ? <ShieldAlert className="h-6 w-6" /> : <Icon className="h-6 w-6" />}
              </button>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#22c55e" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-green-500 font-display text-base font-extrabold text-black hover:bg-green-400 disabled:opacity-40">
                {th ? "เริ่มยิงจุดโทษ" : "Kick Off"}
              </button>
            ) : (
              <button type="button" disabled={streak === 0} onClick={cashOut} className="h-12 w-full rounded-xl bg-amber-400 font-display text-base font-extrabold text-black hover:bg-amber-300 disabled:opacity-40">
                {th ? `ถอน ${fmt(Math.floor(activeStake * mult))}` : `Cash Out ${fmt(Math.floor(activeStake * mult))}`}
              </button>
            )}
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
