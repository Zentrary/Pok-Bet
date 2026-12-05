"use client";

import { useState } from "react";
import { Flame, Rocket, Shield, Zap } from "lucide-react";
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

export function SpaceDodgeGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("spacedodge", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [playing, setPlaying] = useState(false);
  const [roundIdem, setRoundIdem] = useState("");
  const [mult, setMult] = useState(1.0);
  const [crashed, setCrashed] = useState(false);
  const [dodges, setDodges] = useState(0);
  const [activeStake, setActiveStake] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.won ? `×${Number(r.detail?.multiplier ?? 1).toFixed(2)}` : "HIT",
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
      setDodges(0);
      setCrashed(false);
      setBanner(null);
      setPlaying(true);
      return;
    }
    const idem = newIdem();
    const { data, error } = await supabase.rpc("tcg_spacedodge_start", {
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
    setDodges(0);
    setCrashed(false);
    setBanner(null);
    setPlaying(true);
  }

  async function dodge() {
    if (!playing) return;
    sfx.click();
    if (wallet.demo) {
      if (Math.random() < 0.22) {
        setCrashed(true);
        setPlaying(false);
        sfx.lose();
        setBanner({ won: false, text: th ? `ชนอุกกาบาต!` : `Hit asteroid!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${dodges} ${th ? "ครั้ง" : "dodges"}` });
        setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout: 0, net: -activeStake, label: "HIT", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      } else {
        const nd = dodges + 1;
        setDodges(nd);
        setMult(Number((mult * 1.25).toFixed(2)));
        sfx.win();
      }
      return;
    }
    const { data, error } = await supabase.rpc("tcg_spacedodge_step", {
      p_round_idem: roundIdem,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      return;
    }
    const res = data as { hit: boolean; dodges: number; multiplier: number; balance: number };
    wallet.setWallet(res.balance);
    if (res.hit) {
      setCrashed(true);
      setPlaying(false);
      sfx.lose();
      setBanner({ won: false, text: th ? `ชนอุกกาบาต!` : `Hit asteroid!`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"} · ${dodges} ${th ? "ครั้ง" : "dodges"}` });
      void reloadHistory();
    } else {
      setDodges(res.dodges);
      setMult(Number(Number(res.multiplier).toFixed(2)));
      sfx.win();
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
      setBanner({ won: true, text: th ? `ถอน ×${mult.toFixed(2)}` : `Cashed ×${mult.toFixed(2)}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ${dodges} ${th ? "ครั้ง" : "dodges"}` });
      setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: `×${mult.toFixed(2)}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      return;
    }
    const { data, error } = await supabase.rpc("tcg_spacedodge_cashout", {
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
    setBanner({ won: true, text: th ? `ถอน ×${Number(res.multiplier).toFixed(2)}` : `Cashed ×${Number(res.multiplier).toFixed(2)}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ${dodges} ${th ? "ครั้ง" : "dodges"}` });
    void reloadHistory();
  }

  return (
    <ArcadeLayout
      title={th ? "หลบอุกกาบาต" : "Space Dodge"}
      sub={th ? "หลบสำเร็จ +25% ต่อครั้ง — ถอนก่อนชน · ชน 22% ต่อครั้ง" : "+25% per dodge — cash out before a hit (22% hit chance each dodge)"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #22d3ee0e, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Shield className="h-4 w-4 text-cyan-300" /> {dodges} {th ? "ครั้ง" : "dodges"}</span>
            <span className="rounded-full bg-cyan-500/15 px-2.5 py-1 font-mono text-sm font-black text-cyan-300">×{mult.toFixed(2)}</span>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center">
            <div className={`flex h-24 w-24 items-center justify-center rounded-2xl border-2 ${crashed ? "border-red-400/40 bg-red-500/15 text-red-400" : "border-cyan-400/20 bg-cyan-500/10 text-cyan-300"}`}>
              {crashed ? <Flame className="h-12 w-12" /> : <Rocket className="h-12 w-12" />}
            </div>
            <div className="mt-4 font-display text-4xl font-black text-cyan-300">×{mult.toFixed(2)}</div>
            <div className="mt-1 text-xs text-white/40">{crashed ? (th ? "ยานชนแล้ว" : "Crashed") : playing ? (th ? "พร้อมหลบ" : "Ready to dodge") : th ? "พร้อมออกบิน" : "Ready to launch"}</div>
            {playing && <div className="mt-3 h-1 w-24 rounded-full bg-black/40"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${Math.min(100, dodges * 12)}%` }} /></div>}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ต่อครั้ง" : "Per dodge"}</div><div className="font-mono text-sm font-bold text-white">×1.25</div></div>
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ชน" : "Hit"}</div><div className="font-mono text-sm font-bold text-red-300">22%</div></div>
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-2 py-2"><div className="text-[10px] uppercase tracking-wider text-white/35">{th ? "ถอนได้" : "Cash"}</div><div className="font-mono text-sm font-bold text-white">{mult > 1 ? fmt(Math.floor(activeStake * mult)) : "—"}</div></div>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#22d3ee" />
            {!playing ? (
              <button type="button" disabled={stake < 10 || stake > balance} onClick={start} className="h-12 w-full rounded-xl bg-cyan-400 font-display text-base font-extrabold text-black hover:bg-cyan-300 disabled:opacity-40">
                <Zap className="mr-1.5 inline h-4 w-4" /> {th ? "ออกบิน" : "Launch"}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={dodge} className="h-12 rounded-xl bg-cyan-500 font-display text-sm font-extrabold text-black hover:bg-cyan-400">
                  {th ? "หลบอุกกาบาต" : "Dodge"}
                </button>
                <button type="button" disabled={mult <= 1.0} onClick={cashOut} className="h-12 rounded-xl bg-emerald-500 font-display text-sm font-extrabold text-black hover:bg-emerald-400 disabled:opacity-40">
                  {th ? `ถอน ${fmt(Math.floor(activeStake * mult))}` : `Cash ${fmt(Math.floor(activeStake * mult))}`}
                </button>
              </div>
            )}
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา" : "Rules"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "หลบสำเร็จเพิ่ม ×1.25 ทบต้น ไม่จำกัด" : "Each successful dodge compounds ×1.25, uncapped."}</li>
              <li>{th ? "โอกาสชน 22% ทุกครั้งที่กดหลบ" : "22% hit chance on every dodge."}</li>
              <li>{th ? "ถอนเมื่อไรก็ได้หลังหลบแล้วอย่างน้อย 1 ครั้ง" : "Cash out anytime after at least one dodge."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
