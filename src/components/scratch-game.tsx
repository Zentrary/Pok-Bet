"use client";

import { useState } from "react";
import { Cherry, Clover, Coins, Crown, Gem } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const SYMBOLS = [
  { icon: "gem", mult: 25 },
  { icon: "crown", mult: 10 },
  { icon: "clover", mult: 5 },
  { icon: "cherry", mult: 2.5 },
  { icon: "coin", mult: 1.5 },
] as const;

function ScratchIcon({ name }: { name: string }) {
  if (name === "gem") return <Gem className="h-8 w-8 text-cyan-300" />;
  if (name === "crown") return <Crown className="h-8 w-8 text-amber-300" />;
  if (name === "clover") return <Clover className="h-8 w-8 text-emerald-400" />;
  if (name === "cherry") return <Cherry className="h-8 w-8 text-rose-400" />;
  return <Coins className="h-8 w-8 text-yellow-300" />;
}

export function ScratchGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [grid, setGrid] = useState<string[]>(Array(9).fill(""));
  const [revealed, setRevealed] = useState<boolean[]>(Array(9).fill(false));
  const [playing, setPlaying] = useState(false);
  const [winMult, setWinMult] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  function buyCard() {
    if (playing || stake < 10 || stake > balance) return;
    sfx.click();
    setBanner(null);
    if (demo) applyDemoDelta(-stake);
    setActiveStake(stake);

    const roll = Math.random();
    let mult = 0;
    let winSym = "";
    if (roll < 0.02) { mult = 25; winSym = "gem"; }
    else if (roll < 0.06) { mult = 10; winSym = "crown"; }
    else if (roll < 0.14) { mult = 5; winSym = "clover"; }
    else if (roll < 0.28) { mult = 2.5; winSym = "cherry"; }
    else if (roll < 0.45) { mult = 1.5; winSym = "coin"; }

    const cells: string[] = [];
    if (mult > 0) {
      cells.push(winSym, winSym, winSym);
      while (cells.length < 9) {
        const s = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)].icon;
        if (s !== winSym) cells.push(s);
      }
      cells.sort(() => Math.random() - 0.5);
    } else {
      const counts: Record<string, number> = {};
      while (cells.length < 9) {
        const s = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)].icon;
        if ((counts[s] ?? 0) < 2) {
          counts[s] = (counts[s] ?? 0) + 1;
          cells.push(s);
        }
      }
    }

    setGrid(cells);
    setRevealed(Array(9).fill(false));
    setWinMult(mult);
    setPlaying(true);
  }

  function finishCard(nextRev: boolean[]) {
    setRevealed(nextRev);
    if (nextRev.every(Boolean)) {
      const payout = Math.floor(activeStake * winMult);
      const net = payout - activeStake;
      if (demo && payout > 0) applyDemoDelta(payout);
      if (payout > 0) {
        sfx.win();
        setBanner({ won: true, text: th ? `ชนะ ×${winMult} · +${fmt(payout)} พอยต์` : `Won ×${winMult} · +${fmt(payout)}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ไม่ถูกรางวัล` : `No match` });
      }
      setHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: winMult > 0 ? `×${winMult}` : "0×", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setPlaying(false);
    }
  }

  function scratch(idx: number) {
    if (!playing || revealed[idx]) return;
    sfx.click();
    const next = [...revealed];
    next[idx] = true;
    finishCard(next);
  }

  return (
    <ArcadeLayout
      title={th ? "ขูดบัตรลุ้นโชค" : "Scratch Card"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-amber-950/30 to-black/60 p-6">
          <div className="grid w-full max-w-xs grid-cols-3 gap-2.5">
            {grid.map((sym, i) => (
              <button
                key={i}
                type="button"
                disabled={!playing || revealed[i]}
                onClick={() => scratch(i)}
                className={`flex aspect-square items-center justify-center rounded-xl border text-3xl transition-all ${
                  revealed[i]
                    ? "border-amber-400/40 bg-black/60 scale-100"
                    : playing
                      ? "border-amber-300/30 bg-gradient-to-br from-amber-400/30 to-amber-600/20 hover:scale-[1.03] cursor-pointer"
                      : "border-white/10 bg-white/[0.03] opacity-50"
                }`}
              >
                {revealed[i] ? <ScratchIcon name={sym} /> : "?"}
              </button>
            ))}
          </div>
          {playing && (
            <button
              type="button"
              onClick={() => finishCard(Array(9).fill(true))}
              className="mt-4 rounded-lg border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold text-white/75 hover:bg-white/10"
            >
              {th ? "ขูดทั้งหมด" : "Reveal All"}
            </button>
          )}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#f59e0b" />
            <button
              type="button"
              disabled={playing || stake < 10 || stake > balance}
              onClick={buyCard}
              className="h-12 w-full rounded-xl bg-amber-400 font-display text-base font-extrabold text-black transition hover:bg-amber-300 disabled:opacity-40"
            >
              {playing ? (th ? "แตะเพื่อขูด..." : "Tap to scratch...") : (th ? "ซื้อบัตรขูด" : "Buy Card")}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
