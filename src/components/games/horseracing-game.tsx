"use client";

import { useState } from "react";
import { Flag, Trophy, Zap } from "lucide-react";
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

const HORSES = [
  { id: 1, name: "#1", mult: 2.5, color: "bg-sky-500", emoji: "🐎" },
  { id: 2, name: "#2", mult: 3.5, color: "bg-emerald-500", emoji: "🐴" },
  { id: 3, name: "#3", mult: 5, color: "bg-amber-500", emoji: "🦄" },
  { id: 4, name: "#4", mult: 8, color: "bg-fuchsia-500", emoji: "🏇" },
];

export function HorseRacingGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("horseracing", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState(1);
  const [racing, setRacing] = useState(false);
  const [progress, setProgress] = useState([0, 0, 0, 0]);
  const [winner, setWinner] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.detail?.winner ? `#${r.detail.winner}` : "—",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function race() {
    if (racing || stake < config.min_points || stake > balance) return;
    setRacing(true);
    sfx.click();
    setBanner(null);
    setWinner(null);
    setProgress([0, 0, 0, 0]);

    if (wallet.demo) {
      const winnerIdx = Math.floor(Math.random() * 4);
      for (let step = 1; step <= 10; step++) {
        await new Promise((r) => setTimeout(r, 120));
        setProgress((p) => p.map((_, i) => Math.min(100, step * 10 - (i === winnerIdx ? 0 : Math.floor(Math.random() * 14)))));
      }
      setWinner(winnerIdx);

      const won = winnerIdx + 1 === pick;
      const mult = HORSES[winnerIdx].mult;
      const payout = won ? Math.floor(stake * mult) : 0;
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (won) {
        sfx.win();
        setBanner({ won: true, text: th ? `ม้า #${winnerIdx + 1} ชนะ! ×${mult}` : `Horse #${winnerIdx + 1} wins! ×${mult}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ม้า #${winnerIdx + 1} ชนะ` : `Horse #${winnerIdx + 1} wins`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"} · ${th ? `คุณแทง #${pick}` : `you picked #${pick}`}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `#${winnerIdx + 1}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setRacing(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_horseracing_play", {
      p_points: stake,
      p_pick: pick,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setRacing(false);
      return;
    }
    const res = data as { winner: number; won: boolean; multiplier: number; payout_points: number; balance: number };
    const winnerIdx = Math.max(0, Math.min(3, res.winner - 1));
    for (let step = 1; step <= 10; step++) {
      await new Promise((r) => setTimeout(r, 120));
      setProgress((p) => p.map((_, i) => Math.min(100, step * 10 - (i === winnerIdx ? 0 : Math.floor(Math.random() * 14)))));
    }
    setWinner(winnerIdx);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.won) {
      sfx.win();
      setBanner({ won: true, text: th ? `ม้า #${res.winner} ชนะ! ×${res.multiplier}` : `Horse #${res.winner} wins! ×${res.multiplier}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ม้า #${res.winner} ชนะ` : `Horse #${res.winner} wins`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"} · ${th ? `คุณแทง #${pick}` : `you picked #${pick}`}` });
    }
    setRacing(false);
  }

  return (
    <ArcadeLayout
      title={th ? "แข่งม้า" : "Horse Racing"}
      sub={th ? "เลือกม้า 1 ตัวจาก 4 · อัตราจ่าย 2.5×–8× · ม้าต่อจ่ายน้อย ม้ารองจ่ายหนัก" : "Pick 1 of 4 horses — payouts 2.5×–8×, favourites pay less"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #10b9810e, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Flag className="h-4 w-4 text-emerald-300" /> {th ? "สนาม" : "Track"}</span>
            <span className="flex items-center gap-1"><Trophy className="h-3.5 w-3.5 text-amber-300" /> {winner !== null ? (th ? `ผู้ชนะ #${winner + 1}` : `Winner #${winner + 1}`) : th ? "รอแข่ง" : "Awaiting race"}</span>
          </div>

          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-white/10 bg-gradient-to-b from-emerald-950/20 to-black/50 p-4">
            {HORSES.map((h, i) => (
              <button
                key={h.id}
                type="button"
                disabled={racing}
                onClick={() => setPick(h.id)}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${pick === h.id ? "border-emerald-400 bg-emerald-500/15 shadow-[0_0_15px_rgba(16,185,129,0.15)]" : "border-white/10 bg-white/5 hover:border-white/20"} ${winner === i ? "ring-2 ring-amber-400/40" : ""}`}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-sm">{h.emoji}</span>
                <span className="w-8 font-mono text-xs font-black text-white">{h.name}</span>
                <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-black/50">
                  <div className={`h-full transition-all duration-150 ${h.color}`} style={{ width: `${progress[i]}%` }} />
                  {winner === i && progress[i] >= 100 && <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[10px]">🏁</span>}
                </div>
                <span className={`w-12 text-right font-mono text-xs font-black ${pick === h.id ? "text-emerald-300" : "text-amber-300"}`}>{h.mult}×</span>
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-white/30">
            <Zap className="h-3 w-3" /> {th ? "เลือกม้าก่อนเริ่มแข่ง — แตะการ์ดม้าเพื่อเปลี่ยนตัวเลือก" : "Pick your horse before the race — tap a horse card to switch"}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={racing} accent="#10b981" />
            <button type="button" disabled={racing || stake < 10 || stake > balance} onClick={race} className="h-12 w-full rounded-xl bg-emerald-500 font-display text-base font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
              {racing ? (th ? "กำลังแข่ง..." : "Racing...") : th ? `แทงม้า #${pick} · ×${HORSES.find((h) => h.id === pick)?.mult}` : `Bet #${pick} · ×${HORSES.find((h) => h.id === pick)?.mult}`}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "อัตราจ่าย" : "Odds"}</div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
              {HORSES.map((h) => (
                <div key={h.id} className={`flex items-center justify-between rounded-lg border px-2.5 py-2 ${pick === h.id ? "border-emerald-400/30 bg-emerald-500/10" : "border-white/[0.06] bg-black/20"}`}>
                  <span>{h.emoji} #{h.id}</span><span className="font-mono font-bold text-amber-300">×{h.mult}</span>
                </div>
              ))}
            </div>
          </Card>
        </>
      }
    />
  );
}
