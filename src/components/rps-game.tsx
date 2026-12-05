"use client";

import { useState } from "react";
import { Hand, HelpCircle, Scissors, Shield } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

type Choice = "rock" | "paper" | "scissors";
const CHOICES: { id: Choice; th: string; en: string }[] = [
  { id: "rock", th: "ค้อน", en: "Rock" },
  { id: "paper", th: "กระดาษ", en: "Paper" },
  { id: "scissors", th: "กรรไกร", en: "Scissors" },
];

function RpsIcon({ id, className = "h-8 w-8" }: { id: Choice; className?: string }) {
  if (id === "rock") return <Shield className={className} />;
  if (id === "paper") return <Hand className={className} />;
  return <Scissors className={className} />;
}

export function RpsGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [botChoice, setBotChoice] = useState<Choice | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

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
    if (demo) applyDemoDelta(net);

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
            <div className="mt-2 flex h-24 w-24 items-center justify-center rounded-2xl border border-white/15 bg-black/50 text-sky-300">
              {botChoice ? <RpsIcon id={botChoice} className="h-12 w-12" /> : <HelpCircle className="h-10 w-10 text-white/30" />}
            </div>
          </div>
          <div className="grid w-full max-w-sm grid-cols-3 gap-3">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={busy || stake < 10 || stake > balance}
                onClick={() => play(c.id)}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] py-4 text-white/80 transition hover:border-sky-400/60 hover:bg-sky-500/15 hover:text-white disabled:opacity-40"
              >
                <RpsIcon id={c.id} className="h-8 w-8 text-sky-300" />
                <span className="text-xs font-bold">{th ? c.th : c.en}</span>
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
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#38bdf8" />
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
