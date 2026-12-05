"use client";

import { useState } from "react";
import { Hand, HelpCircle, Scissors, Swords, Trophy } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, arcadeError, newIdem, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";
import { fmt } from "@/lib/utils";

type Choice = "rock" | "paper" | "scissors";
const CHOICES: { id: Choice; th: string; en: string; beats: Choice }[] = [
  { id: "rock", th: "ค้อน", en: "Rock", beats: "scissors" },
  { id: "paper", th: "กระดาษ", en: "Paper", beats: "rock" },
  { id: "scissors", th: "กรรไกร", en: "Scissors", beats: "paper" },
];

function RpsIcon({ id, className = "h-8 w-8" }: { id: Choice; className?: string }) {
  if (id === "rock") return <div className={`flex items-center justify-center rounded-full bg-stone-600 text-white ${className}`}>✊</div>;
  if (id === "paper") return <Hand className={className} />;
  return <Scissors className={className} />;
}

export function RpsGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("rps", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [botChoice, setBotChoice] = useState<Choice | null>(null);
  const [lastPick, setLastPick] = useState<Choice | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.won ? "WIN" : r.detail?.draw ? "DRAW" : "LOSE",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function play(pick: Choice) {
    if (busy || stake < config.min_points || stake > balance) return;
    setBusy(true);
    setLastPick(pick);
    sfx.click();
    setBanner(null);
    setBotChoice(null);

    if (wallet.demo) {
      await new Promise((r) => setTimeout(r, 400));
      // eslint-disable-next-line react-hooks/purity -- random draw is intentional game outcome
      const bot = CHOICES[Math.floor(Math.random() * CHOICES.length)].id;
      setBotChoice(bot);

      const win = (pick === "rock" && bot === "scissors") || (pick === "paper" && bot === "rock") || (pick === "scissors" && bot === "paper");
      const draw = pick === bot;

      const payout = win ? Math.floor(stake * 1.92) : draw ? stake : 0;
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (win) {
        sfx.win();
        setBanner({ won: true, text: th ? `ชนะ!` : `You win!`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ×1.92` });
      } else if (draw) {
        sfx.click();
        setBanner({ won: true, text: th ? "เสมอ" : "Draw", sub: th ? "คืนพอยต์" : "Refunded" });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `แพ้` : `You lose`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      }

      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: win ? "WIN" : draw ? "DRAW" : "LOSE", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_rps_play", {
      p_points: stake,
      p_pick: pick,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setBusy(false);
      return;
    }
    const res = data as { dealer: Choice; won: boolean; draw: boolean; payout_points: number; balance: number };
    await new Promise((r) => setTimeout(r, 400));
    setBotChoice(res.dealer);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.won) {
      sfx.win();
      setBanner({ won: true, text: th ? `ชนะ!` : `You win!`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ×1.92` });
    } else if (res.draw) {
      sfx.click();
      setBanner({ won: true, text: th ? "เสมอ" : "Draw", sub: th ? "คืนพอยต์" : "Refunded" });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `แพ้` : `You lose`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    }
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "เป่ายิ้งฉุบ" : "Rock Paper Scissors"}
      sub={th ? "ชนะจ่าย 1.92× · เสมอคืนเดิมพัน · แพ้เสีย" : "Win pays 1.92× · draw refunds · lose forfeits"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #38bdf80e, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex flex-col items-center gap-4">
            <div className="grid w-full max-w-sm grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-3 text-center">
                <div className="text-[11px] uppercase tracking-widest text-white/40">{th ? "คุณ" : "You"}</div>
                <div className="mt-2 flex h-20 items-center justify-center rounded-xl bg-sky-500/10 text-sky-300">
                  {lastPick ? <RpsIcon id={lastPick} className="h-10 w-10" /> : <span className="text-2xl text-white/20">?</span>}
                </div>
                <div className="mt-2 text-xs font-bold text-white">{lastPick ? (th ? CHOICES.find((c) => c.id === lastPick)?.th : CHOICES.find((c) => c.id === lastPick)?.en) : "—"}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/30 p-3 text-center">
                <div className="text-[11px] uppercase tracking-widest text-white/40">{th ? "ดีลเลอร์" : "Dealer"}</div>
                <div className="mt-2 flex h-20 items-center justify-center rounded-xl bg-white/5 text-sky-300">
                  {botChoice ? <RpsIcon id={botChoice} className="h-10 w-10" /> : <HelpCircle className="h-8 w-8 text-white/20" />}
                </div>
                <div className="mt-2 text-xs font-bold text-white">{botChoice ? (th ? CHOICES.find((c) => c.id === botChoice)?.th : CHOICES.find((c) => c.id === botChoice)?.en) : "—"}</div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-sky-300"><Swords className="h-4 w-4" /> VS</div>

            <div className="grid w-full max-w-sm grid-cols-3 gap-2">
              {CHOICES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy || stake < 10 || stake > balance}
                  onClick={() => play(c.id)}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-4 text-white/80 transition hover:border-sky-400/60 hover:bg-sky-500/15 hover:text-white disabled:opacity-40"
                >
                  <RpsIcon id={c.id} className="h-8 w-8 text-sky-300" />
                  <span className="text-xs font-bold">{th ? c.th : c.en}</span>
                  <span className="text-[10px] text-white/30">{th ? "ชนะ" : "beats"} {th ? CHOICES.find((x) => x.id === c.beats)?.th : CHOICES.find((x) => x.id === c.beats)?.en}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-center gap-4 text-center text-[11px]">
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 font-mono font-bold text-emerald-300"><Trophy className="mr-1 inline h-3 w-3" />1.92× {th ? "ชนะ" : "win"}</span>
            <span className="rounded-full bg-white/10 px-2.5 py-1 font-mono font-bold text-white/60">1× {th ? "เสมอ" : "draw"}</span>
            <span className="rounded-full bg-red-500/15 px-2.5 py-1 font-mono font-bold text-red-300">0× {th ? "แพ้" : "lose"}</span>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#38bdf8" />
            <p className="text-center text-[11px] text-white/30">{th ? "เลือกแล้วแข่งทันที — แพ้/ชนะตัดสินในรอบเดียว" : "Pick and play instantly — one throw decides"}</p>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา" : "How it works"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "ค้อนชนะกรรไกร · กรรไกรชนะกระดาษ · กระดาษชนะค้อน" : "Rock beats Scissors · Scissors beats Paper · Paper beats Rock."}</li>
              <li>{th ? "ชนะ 1.92× เสมอคืนทุน แพ้เสียเดิมพัน" : "Win 1.92×, draw refunds, lose forfeits."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
