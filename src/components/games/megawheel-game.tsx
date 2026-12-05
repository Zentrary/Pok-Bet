"use client";

import { useState } from "react";
import { Crown, Star, Zap } from "lucide-react";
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

const SEGMENTS = [
  { label: "0×", mult: 0, color: "#334155", text: "#94a3b8" },
  { label: "1.5×", mult: 1.5, color: "#0ea5e9", text: "#fff" },
  { label: "0.5×", mult: 0.5, color: "#64748b", text: "#fff" },
  { label: "2×", mult: 2, color: "#10b981", text: "#fff" },
  { label: "0×", mult: 0, color: "#1e293b", text: "#94a3b8" },
  { label: "5×", mult: 5, color: "#8b5cf6", text: "#fff" },
  { label: "1.2×", mult: 1.2, color: "#06b6d4", text: "#fff" },
  { label: "10×", mult: 10, color: "#f59e0b", text: "#1a1400" },
];

export function MegaWheelGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("megawheel", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [lastLabel, setLastLabel] = useState<string | null>(null);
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

  async function spin() {
    if (spinning || stake < config.min_points || stake > balance) return;
    setSpinning(true);
    sfx.click();
    setBanner(null);

    if (wallet.demo) {
      const idx = Math.floor(Math.random() * SEGMENTS.length);
      const segAngle = 360 / SEGMENTS.length;
      const targetRot = rotation + 1440 + (360 - idx * segAngle - segAngle / 2);
      setRotation(targetRot);

      await new Promise((r) => setTimeout(r, 2600));
      const seg = SEGMENTS[idx];
      setLastLabel(seg.label);
      const payout = Math.floor(stake * seg.mult);
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (payout >= stake && seg.mult > 0) {
        sfx.win();
        setBanner({ won: true, text: th ? `ได้ ${seg.label}` : `Hit ${seg.label}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else if (seg.mult === 0) {
        sfx.lose();
        setBanner({ won: false, text: th ? `พลาด ${seg.label}` : `Hit ${seg.label}`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ได้ ${seg.label}` : `Hit ${seg.label}`, sub: `${th ? "คืน" : "Return"} ${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: seg.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setSpinning(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_megawheel_play", {
      p_points: stake,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setSpinning(false);
      return;
    }
    const res = data as { segment: number; multiplier: number; payout_points: number; balance: number };
    const idx = Math.max(0, Math.min(SEGMENTS.length - 1, res.segment - 1));
    const segAngle = 360 / SEGMENTS.length;
    setRotation(rotation + 1440 + (360 - idx * segAngle - segAngle / 2));
    await new Promise((r) => setTimeout(r, 2600));
    const seg = SEGMENTS[idx];
    setLastLabel(seg.label);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.payout_points >= stake && res.multiplier > 0) {
      sfx.win();
      setBanner({ won: true, text: th ? `ได้ ${seg.label}` : `Hit ${seg.label}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    } else if (res.multiplier === 0) {
      sfx.lose();
      setBanner({ won: false, text: th ? `พลาด ${seg.label}` : `Hit ${seg.label}`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ได้ ${seg.label}` : `Hit ${seg.label}`, sub: `${th ? "คืน" : "Return"} ${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    }
    setSpinning(false);
  }

  return (
    <ArcadeLayout
      title={th ? "วงล้อเมกะ" : "Mega Wheel"}
      sub={th ? "หมุนวงล้อ 8 ช่อง · สูงสุด 10× · 1.2×–5× จ่ายบ่อย · 0× เสียเดิมพัน" : "8-segment wheel — top 10×, frequent 1.2×–5×, two 0× blanks"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #8b5cf611, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex flex-1 flex-col items-center justify-center py-2">
            <div className="relative">
              <div className="absolute -top-3 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-x-[10px] border-t-[16px] border-x-transparent border-t-amber-400 drop-shadow" />
              <div className="absolute inset-0 rounded-full bg-violet-500/20 blur-2xl" />
              <div
                className="relative h-64 w-64 rounded-full border-[6px] border-white/15 shadow-[0_0_50px_rgba(139,92,246,0.25)] transition-transform duration-[2500ms] ease-out"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  background: `conic-gradient(${SEGMENTS.map((s, i) => `${s.color} ${i * 45}deg ${(i + 1) * 45}deg`).join(", ")})`,
                }}
              >
                {SEGMENTS.map((s, i) => (
                  <span
                    key={i}
                    className="absolute left-1/2 top-1/2 text-[11px] font-black"
                    style={{ color: s.text, transform: `rotate(${i * 45 + 22.5}deg) translateY(-88px) rotate(90deg)` }}
                  >
                    {s.label}
                  </span>
                ))}
                <div className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white/20 bg-black text-amber-300 shadow">
                  <Crown className="h-6 w-6" />
                </div>
              </div>
            </div>
            {lastLabel && <div className="mt-3 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-white">{th ? "ล่าสุด" : "Last"}: {lastLabel}</div>}
          </div>

          <div className="mt-4 grid grid-cols-4 gap-1.5">
            {SEGMENTS.map((s) => (
              <div key={s.label} className="rounded-lg border border-white/10 bg-black/30 px-1 py-1.5 text-center">
                <div className="h-2 w-full rounded-full" style={{ background: s.color }} />
                <div className="mt-1 font-mono text-[11px] font-bold text-white">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={spinning} accent="#a78bfa" />
            <button
              type="button"
              disabled={spinning || stake < 10 || stake > balance}
              onClick={spin}
              className="h-12 w-full rounded-xl bg-violet-500 font-display text-base font-extrabold text-white transition hover:bg-violet-400 disabled:opacity-40"
            >
              <Zap className="mr-1.5 inline h-4 w-4" /> {spinning ? (th ? "กำลังหมุน..." : "Spinning...") : th ? "หมุนวงล้อ" : "Spin Wheel"}
            </button>
            <div className="flex items-center justify-center gap-2 text-[11px] text-white/35">
              <Star className="h-3 w-3" /> {th ? "8 ช่องเท่ากัน ช่องทอง 10× แรร์สุด" : "8 equal slices — gold 10× is the rarest"}
            </div>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "ตารางจ่าย" : "Paytable"}</div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
              {SEGMENTS.map((s) => (
                <div key={s.label} className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</span>
                  <span className="font-mono font-bold text-white">{s.mult === 0 ? "—" : `×${s.mult}`}</span>
                </div>
              ))}
            </div>
          </Card>
        </>
      }
    />
  );
}
