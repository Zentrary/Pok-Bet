"use client";

import { useState } from "react";
import { Cloud, Gauge, Wind } from "lucide-react";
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

export function BalloonGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("balloon", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [roundIdem, setRoundIdem] = useState("");
  const [mult, setMult] = useState(1.0);
  const [popped, setPopped] = useState(false);
  const [activeStake, setActiveStake] = useState(0);
  const [pumps, setPumps] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.won ? `×${Number(r.detail?.multiplier ?? 1).toFixed(2)}` : "POP",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function start() {
    if (playing || stake < config.min_points || stake > balance) return;
    sfx.click();
    if (wallet.demo) {
      wallet.applyDemoDelta(-stake);
      setActiveStake(stake);
      setMult(1.0);
      setPopped(false);
      setPumps(0);
      setBanner(null);
      setPlaying(true);
      return;
    }
    const idem = newIdem();
    const { data, error } = await supabase.rpc("tcg_balloon_start", {
      p_points: stake,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { balance: number };
    wallet.setWallet(res.balance);
    setRoundIdem(idem);
    setActiveStake(stake);
    setMult(1.0);
    setPopped(false);
    setPumps(0);
    setBanner(null);
    setPlaying(true);
  }

  async function pump() {
    if (!playing) return;
    sfx.click();
    if (wallet.demo) {
      const popChance = Math.min(0.5, 0.08 + (mult - 1) * 0.045);
      if (Math.random() < popChance) {
        setPopped(true);
        setPlaying(false);
        sfx.lose();
        setBanner({ won: false, text: th ? `แตก!` : `POP!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${pumps + 1} ${th ? "ครั้ง" : "pumps"}` });
        setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "POP", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      } else {
        setPumps((n) => n + 1);
        setMult((m) => Number((m * 1.22).toFixed(2)));
        if (mult > 4) sfx.win();
      }
      return;
    }
    const { data, error } = await supabase.rpc("tcg_balloon_pump", {
      p_round_idem: roundIdem,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { popped: boolean; pumps: number; multiplier: number; balance: number };
    wallet.setWallet(res.balance);
    if (res.popped) {
      setPopped(true);
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `แตก!` : `POP!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${pumps + 1} ${th ? "ครั้ง" : "pumps"}` });
      void reloadHistory();
    } else {
      setPumps(res.pumps);
      setMult(Number(Number(res.multiplier).toFixed(2)));
      if (res.multiplier > 4) sfx.win();
    }
  }

  async function cashOut() {
    if (!playing || mult <= 1.0) return;
    if (wallet.demo) {
      const payout = Math.floor(activeStake * mult);
      const net = payout - activeStake;
      wallet.applyDemoDelta(payout);
      setPlaying(false);
      sfx.win();
      setBanner({ won: true, text: th ? `ถอน ×${mult.toFixed(2)}` : `Cashed ×${mult.toFixed(2)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ${pumps} ${th ? "ครั้ง" : "pumps"}` });
      setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult.toFixed(2)}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      return;
    }
    const { data, error } = await supabase.rpc("tcg_balloon_cashout", {
      p_round_idem: roundIdem,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { payout_points: number; multiplier: number; balance: number };
    wallet.setWallet(res.balance);
    setPlaying(false);
    sfx.win();
    setBanner({ won: true, text: th ? `ถอน ×${Number(res.multiplier).toFixed(2)}` : `Cashed ×${Number(res.multiplier).toFixed(2)}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ${pumps} ${th ? "ครั้ง" : "pumps"}` });
    void reloadHistory();
  }

  const size = Math.min(210, 86 + (mult - 1) * 26);
  const tension = Math.min(100, ((mult - 1) / 7) * 100);

  return (
    <ArcadeLayout
      title={th ? "เป่าลูกโป่ง" : "Balloon Pop"}
      sub={th ? "สูบลมเพิ่มตัวคูณทีละ ×1.22 — ถอนก่อนแตก ยิ่งสูบเสี่ยงยิ่งแตกง่าย" : "Pump ×1.22 per puff — cash out before it pops. Each pump raises the burst risk"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #f43f5e12, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Wind className="h-4 w-4 text-rose-300" /> {th ? "แรงดัน" : "Pressure"} <span className="font-mono text-rose-300">{tension.toFixed(0)}%</span></span>
            <span className="flex items-center gap-1 font-mono text-white/60"><Gauge className="h-3.5 w-3.5" /> ×{mult.toFixed(2)}</span>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center py-4">
            <div
              className={`relative flex items-center justify-center rounded-full font-display font-black text-white shadow-[0_0_50px_rgba(244,63,94,0.35)] transition-all duration-300 ${popped ? "scale-110 bg-red-500/20 text-red-400 ring-4 ring-red-400/20" : "bg-gradient-to-b from-rose-400 to-rose-600"}`}
              style={{ width: size, height: size }}
            >
              <span className={popped ? "text-2xl" : "text-xl"}>{popped ? "POP!" : `×${mult.toFixed(2)}`}</span>
              {!popped && <span className="absolute -bottom-2 text-[10px] font-semibold tracking-widest text-white/70">{th ? `${pumps} ครั้ง` : `${pumps} pumps`}</span>}
            </div>
            {!popped && <div className="mt-3 h-1 w-28 rounded-full bg-black/40"><div className="h-full rounded-full bg-rose-400 transition-all" style={{ width: `${tension}%` }} /></div>}
            <div className="mt-2 text-xs text-white/40">{playing ? (th ? "สูบต่อหรือถอนตอนนี้" : "Pump or cash out") : popped ? (th ? "ลูกโป่งแตกแล้ว" : "Balloon burst") : th ? "พร้อมสูบลม" : "Ready to inflate"}</div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { k: th ? "ต่อครั้ง" : "Per pump", v: "×1.22" },
              { k: th ? "สูงสุด" : "Cap", v: "∞" },
              { k: th ? "แตก" : "Risk", v: `${(Math.min(0.5, 0.08 + (mult - 1) * 0.045) * 100).toFixed(0)}%` },
            ].map((s) => (
              <div key={s.k} className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2">
                <div className="text-[10px] uppercase tracking-wider text-white/35">{s.k}</div>
                <div className="font-mono text-sm font-bold text-white">{s.v}</div>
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
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#fb7185" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-rose-500 font-display text-base font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-40">
                <Cloud className="mr-1.5 inline h-4 w-4" /> {th ? "เริ่มเป่าลูกโป่ง" : "Start"}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={pump} className="h-12 rounded-xl bg-rose-500 font-display text-sm font-extrabold text-white hover:bg-rose-400">
                  {th ? "สูบลม (+)" : "Pump (+)"}
                </button>
                <button type="button" disabled={mult <= 1.0} onClick={cashOut} className="h-12 rounded-xl bg-emerald-500 font-display text-sm font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
                  {th ? `ถอน ${fmt(Math.floor(activeStake * mult))}` : `Cash ${fmt(Math.floor(activeStake * mult))}`}
                </button>
              </div>
            )}
            <p className="text-center text-[11px] text-white/30">{th ? "สูบแต่ละครั้งเสี่ยงแตกมากขึ้น — ถอนเมื่อพอใจ" : "Each pump raises burst risk — cash out anytime"}</p>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา" : "How it works"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "เริ่มรอบแล้วสูบลมทีละครั้ง ตัวคูณ ×1.22 ต่อครั้ง" : "Start and pump step by step — ×1.22 per pump."}</li>
              <li>{th ? "โอกาสแตกเริ่ม 8% แล้วเพิ่มตามตัวคูณ สูงสุด ~50%" : "Burst chance starts 8% and climbs with the multiplier to ~50%."}</li>
              <li>{th ? "ถอนเมื่อไรก็ได้ก่อนแตก รับเดิมพัน × ตัวคูณปัจจุบัน" : "Cash out anytime before a pop to win stake × multiplier."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
