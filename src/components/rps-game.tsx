"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, Card, ResultSummary, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

type Choice = "rock" | "paper" | "scissors";
const CHOICES: { id: Choice; emoji: string; th: string; en: string }[] = [
  { id: "rock", emoji: "✊", th: "ค้อน", en: "Rock" },
  { id: "paper", emoji: "✋", th: "กระดาษ", en: "Paper" },
  { id: "scissors", emoji: "✌️", th: "กรรไกร", en: "Scissors" },
];

export function RpsGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [botChoice, setBotChoice] = useState<Choice | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<ArcadeHistoryRow[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function play(pick: Choice) {
    if (busy || stake < 10 || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);

    await new Promise((r) => setTimeout(r, 350));
    const bot = CHOICES[Math.floor(Math.random() * 3)].id;
    setBotChoice(bot);

    const win =
      (pick === "rock" && bot === "scissors") ||
      (pick === "paper" && bot === "rock") ||
      (pick === "scissors" && bot === "paper");
    const draw = pick === bot;

    const payout = win ? Math.floor(stake * 1.92) : draw ? stake : 0;
    const net = payout - stake;
    if (wallet.demo) wallet.applyDemoDelta(net);

    if (win) {
      sfx.win();
      setBanner({ won: true, text: th ? `ชนะ! +${fmt(payout)} พอยต์` : `You win! +${fmt(payout)}` });
    } else if (draw) {
      setBanner({ won: true, text: th ? "เสมอ คืนพอยต์" : "Draw · Refunded" });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `แพ้ -${fmt(stake)} พอยต์` : `You lose -${fmt(stake)}` });
    }

    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: win ? "WIN" : draw ? "DRAW" : "LOSE", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "เป่ายิ้งฉุบ" : "Rock Paper Scissors"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center gap-6 rounded-2xl border border-white/10 bg-gradient-to-b from-sky-950/35 to-black/60 p-6">
          <div className="text-center">
            <div className="text-xs uppercase tracking-widest text-white/45">{th ? "ดีลเลอร์" : "Dealer"}</div>
            <div className="mt-2 flex h-24 w-24 items-center justify-center rounded-2xl border border-white/15 bg-black/50 text-5xl">
              {botChoice ? CHOICES.find((c) => c.id === botChoice)?.emoji : "❓"}
            </div>
          </div>
          <div className="grid w-full max-w-sm grid-cols-3 gap-3">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={busy || stake < 10 || stake > balance}
                onClick={() => play(c.id)}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] py-4 transition hover:border-sky-400/60 hover:bg-sky-500/15 disabled:opacity-40"
              >
                <span className="text-3xl">{c.emoji}</span>
                <span className="text-xs font-bold text-white/80">{th ? c.th : c.en}</span>
              </button>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#38bdf8" />
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
