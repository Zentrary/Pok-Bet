"use client";

import { useState } from "react";
import { CircleDot, Sparkles, Target } from "lucide-react";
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

const POCKETS = [15, 3, 1.2, 0.4, 0.2, 0.4, 1.2, 3, 15];

export function PachinkoGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("pachinko", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.detail?.multiplier !== undefined ? `×${r.detail.multiplier}` : "—",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function launch() {
    if (busy || stake < config.min_points || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setLanded(null);

    if (wallet.demo) {
      await new Promise((r) => setTimeout(r, 750));
      const a = Math.floor(Math.random() * POCKETS.length);
      const b = Math.floor(Math.random() * POCKETS.length);
      const idx = Math.floor((a + b) / 2);
      setLanded(idx);
      const mult = POCKETS[idx];
      const payout = Math.floor(stake * mult);
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (payout >= stake) {
        sfx.win();
        setBanner({ won: true, text: th ? `ลงช่อง ×${mult}` : `Pocket ×${mult}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ลงช่อง ×${mult}` : `Pocket ×${mult}`, sub: `${th ? "คืน" : "Return"} ${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_pachinko_play", {
      p_points: stake,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setBusy(false);
      return;
    }
    const res = data as { pocket: number; multiplier: number; payout_points: number; balance: number };
    await new Promise((r) => setTimeout(r, 750));
    setLanded(Math.max(0, Math.min(POCKETS.length - 1, res.pocket - 1)));
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.payout_points >= stake) {
      sfx.win();
      setBanner({ won: true, text: th ? `ลงช่อง ×${res.multiplier}` : `Pocket ×${res.multiplier}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ลงช่อง ×${res.multiplier}` : `Pocket ×${res.multiplier}`, sub: `${th ? "คืน" : "Return"} ${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    }
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ปาจิงโกะ" : "Pachinko"}
      sub={th ? "ยิงลูกเหล็กผ่านหมุด 9 ช่อง — ขอบจ่าย 15× กลางจ่ายน้อย" : "Launch through pegs into 9 pockets — edges 15×, centre 0.2×"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #818cf811, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Target className="h-4 w-4 text-indigo-300" /> 9 {th ? "ช่อง" : "pockets"}</span>
            <span className="font-mono text-amber-300">15× max</span>
          </div>

          <div className="mt-6 flex flex-1 flex-col items-center justify-between">
            {/* launch tube */}
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-indigo-400/25 bg-gradient-to-b from-indigo-500/20 to-indigo-900/30 shadow">
              <CircleDot className={`h-8 w-8 text-indigo-300 ${busy ? "animate-bounce" : ""}`} />
            </div>

            {/* peg rows hint */}
            <div className="my-3 flex flex-col items-center gap-1 opacity-20">
              {[5, 7, 9].map((n) => (
                <div key={n} className="flex gap-2">
                  {Array.from({ length: n }).map((_, i) => (
                    <div key={i} className="h-1.5 w-1.5 rounded-full bg-white" />
                  ))}
                </div>
              ))}
            </div>

            <div className="grid w-full grid-cols-9 gap-1">
              {POCKETS.map((m, i) => (
                <div
                  key={i}
                  className={`rounded-xl border py-2.5 text-center font-mono text-[11px] font-black transition ${landed === i ? "border-amber-400 bg-amber-400 text-black shadow" : m >= 3 ? "border-amber-400/20 bg-amber-500/15 text-amber-300" : m >= 1 ? "border-white/15 bg-white/10 text-white" : "border-white/10 bg-white/5 text-white/50"}`}
                >
                  {m}×
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-1 text-[10px] uppercase tracking-widest text-white/25">
              <Sparkles className="h-3 w-3" /> {th ? "ขอบจ่ายหนัก กลางจ่ายเบา" : "Edges pay heavy, centre pays light"}
            </div>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#818cf8" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={launch} className="h-12 w-full rounded-xl bg-indigo-500 font-display text-base font-extrabold text-white hover:bg-indigo-400 disabled:opacity-40">
              {busy ? (th ? "กำลังยิงลูกเหล็ก..." : "Launching...") : th ? "ยิงลูกปาจิงโกะ" : "Launch Ball"}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "ช่องรางวัล" : "Pockets"}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {POCKETS.map((m, i) => (
                <span key={i} className={`rounded-full px-2.5 py-1 font-mono text-xs font-bold ${m === 15 ? "bg-amber-400 text-black" : m >= 3 ? "bg-amber-500/20 text-amber-300" : m >= 1 ? "bg-white/10 text-white" : "bg-white/5 text-white/40"}`}>{m}×</span>
              ))}
            </div>
          </Card>
        </>
      }
    />
  );
}
