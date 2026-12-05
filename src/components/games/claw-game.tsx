"use client";

import { useState } from "react";
import { Anchor, Gift, MoveHorizontal, Sparkles } from "lucide-react";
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

const CAPSULES = [
  { label: "0×", mult: 0, color: "text-white/40", bg: "bg-white/5" },
  { label: "1.5×", mult: 1.5, color: "text-sky-300", bg: "bg-sky-500/15" },
  { label: "3×", mult: 3, color: "text-emerald-300", bg: "bg-emerald-500/15" },
  { label: "8×", mult: 8, color: "text-fuchsia-300", bg: "bg-fuchsia-500/15" },
  { label: "25×", mult: 25, color: "text-amber-300", bg: "bg-amber-500/15" },
];

export function ClawGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("claw", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [pos, setPos] = useState(50);
  const [dropping, setDropping] = useState(false);
  const [caught, setCaught] = useState<typeof CAPSULES[number] | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.detail?.multiplier !== undefined ? `${r.detail.multiplier}×` : "—",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function drop() {
    if (dropping || stake < config.min_points || stake > balance) return;
    setDropping(true);
    sfx.click();
    setBanner(null);
    setCaught(null);

    if (wallet.demo) {
      await new Promise((r) => setTimeout(r, 900));
      const r = Math.random();
      const res = r < 0.015 ? CAPSULES[4] : r < 0.06 ? CAPSULES[3] : r < 0.20 ? CAPSULES[2] : r < 0.50 ? CAPSULES[1] : CAPSULES[0];
      setCaught(res);

      const payout = Math.floor(stake * res.mult);
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (payout > 0) {
        sfx.win();
        setBanner({ won: true, text: th ? `คีบได้ ${res.label}` : `Caught ${res.label}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `พลาดเป้า!` : `Missed!`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: res.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setDropping(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_claw_play", {
      p_points: stake,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setDropping(false);
      return;
    }
    const res = data as { multiplier: number; payout_points: number; balance: number };
    await new Promise((r) => setTimeout(r, 900));
    const cap = CAPSULES.find((c) => c.mult === res.multiplier) ?? CAPSULES[0];
    setCaught(cap);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.payout_points > 0) {
      sfx.win();
      setBanner({ won: true, text: th ? `คีบได้ ${cap.label}` : `Caught ${cap.label}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `พลาดเป้า!` : `Missed!`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    }
    setDropping(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ตู้คีบกาชา" : "Gacha Claw"}
      sub={th ? "เล็งตำแหน่งแล้วปล่อยก้ามปู — แคปซูลทอง 25× แรร์สุด" : "Aim and drop — gold 25× capsule is the rarest"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #e879f912, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="relative flex flex-1 flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-fuchsia-950/20 to-black/70">
            <div className="relative h-56 w-full border-b border-white/10 bg-black/20">
              {/* rail */}
              <div className="absolute left-2 right-2 top-3 h-1.5 rounded-full bg-white/10" />
              <div
                className="absolute top-0 -translate-x-1/2 transition-all duration-300"
                style={{ left: `${pos}%`, transform: `translate(-50%, ${dropping ? "110px" : "0px"})` }}
              >
                <div className="mx-auto h-8 w-0.5 bg-white/30" />
                <div className={`mx-auto -mt-1 flex h-9 w-9 items-center justify-center rounded-lg border bg-fuchsia-500 text-white shadow ${dropping ? "animate-pulse" : ""}`}>
                  <Anchor className="h-5 w-5" />
                </div>
              </div>

              {/* capsules on floor */}
              <div className="absolute inset-x-3 bottom-3 flex justify-center gap-1.5">
                {CAPSULES.map((c) => (
                  <div key={c.label} className={`flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 text-[11px] font-black ${c.bg} ${c.color}`}>
                    {c.label}
                  </div>
                ))}
              </div>

              {caught && (
                <div className={`absolute inset-x-0 bottom-16 flex animate-bounce items-center justify-center gap-2 font-display text-2xl font-black ${caught.color}`}>
                  <Gift className="h-7 w-7" />
                  <span>{caught.label}</span>
                </div>
              )}
            </div>

            <div className="p-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span className="flex items-center gap-1"><MoveHorizontal className="h-3.5 w-3.5" /> {th ? "ตำแหน่ง" : "Position"}</span>
                <span className="font-mono text-fuchsia-300">{pos}%</span>
              </div>
              <input
                type="range"
                min={12}
                max={88}
                value={pos}
                disabled={dropping}
                onChange={(e) => setPos(Number(e.target.value))}
                className="w-full accent-fuchsia-400"
              />
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {CAPSULES.map((c) => (
                  <div key={c.label} className={`rounded-lg border px-1 py-1 text-center text-[10px] font-bold ${c.bg} ${c.color} border-white/10`}>{c.label}</div>
                ))}
              </div>
            </div>
          </div>

          <p className="mt-3 text-center text-[11px] text-white/30"><Sparkles className="mr-1 inline h-3 w-3" />{th ? "เล็งใกล้แคปซูลที่อยากได้แล้วปล่อย — ตำแหน่งไม่มีผลต่อโอกาส เป็นภาพประกอบ" : "Aim for fun — position is visual, payouts are random"}</p>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={dropping} accent="#e879f9" />
            <button type="button" disabled={dropping || stake < 10 || stake > balance} onClick={drop} className="h-12 w-full rounded-xl bg-fuchsia-500 font-display text-base font-extrabold text-white transition hover:bg-fuchsia-400 disabled:opacity-40">
              {dropping ? (th ? "กำลังคีบ..." : "Grabbing...") : th ? "ปล่อยที่คีบ" : "Drop Claw"}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "ตารางรางวัล" : "Prizes"}</div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-xs">
              <div className="rounded-lg bg-white/[0.04] p-2 text-center"><div className="font-mono font-bold text-amber-300">25×</div><div className="text-[10px] text-white/40">1.5%</div></div>
              <div className="rounded-lg bg-white/[0.04] p-2 text-center"><div className="font-mono font-bold text-fuchsia-300">8×</div><div className="text-[10px] text-white/40">4.5%</div></div>
              <div className="rounded-lg bg-white/[0.04] p-2 text-center"><div className="font-mono font-bold text-emerald-300">3×</div><div className="text-[10px] text-white/40">14%</div></div>
              <div className="rounded-lg bg-white/[0.04] p-2 text-center"><div className="font-mono font-bold text-sky-300">1.5×</div><div className="text-[10px] text-white/40">30%</div></div>
              <div className="col-span-2 rounded-lg bg-white/[0.04] p-2 text-center"><div className="font-mono font-bold text-white/50">0×</div><div className="text-[10px] text-white/40">50%</div></div>
            </div>
          </Card>
        </>
      }
    />
  );
}
