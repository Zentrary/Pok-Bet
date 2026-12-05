"use client";

import { useState } from "react";
import { Coins, Gem, Hexagon, Mountain, Pickaxe, Sparkles } from "lucide-react";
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

const ORES = [
  { id: "rock", label: "0×", mult: 0, desc: "หิน" },
  { id: "coin", label: "1.5×", mult: 1.5, desc: "ทองแดง" },
  { id: "gold", label: "3×", mult: 3, desc: "ทอง" },
  { id: "gem", label: "10×", mult: 10, desc: "อัญมณี" },
] as const;

function OreIcon({ id, size = "h-14 w-14" }: { id: string; size?: string }) {
  if (id === "gem") return <Gem className={`${size} text-cyan-300 drop-shadow`} />;
  if (id === "gold") return <Coins className={`${size} text-amber-300 drop-shadow`} />;
  if (id === "coin") return <Coins className={`${size} text-yellow-200`} />;
  return <Hexagon className={`${size} text-stone-400`} />;
}

export function GoldMinerGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("goldminer", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<typeof ORES[number] | null>(null);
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

  async function mine() {
    if (busy || stake < config.min_points || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setFound(null);

    if (wallet.demo) {
      await new Promise((r) => setTimeout(r, 700));
      const r = Math.random();
      const res = r < 0.04 ? ORES[3] : r < 0.16 ? ORES[2] : r < 0.45 ? ORES[1] : ORES[0];
      setFound(res);

      const payout = Math.floor(stake * res.mult);
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (payout > 0) {
        sfx.win();
        setBanner({ won: true, text: th ? `ขุดได้ ${res.label}` : `Mined ${res.label}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ${th ? res.desc : res.id}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `เจอหิน!` : `Rock!`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: res.label, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_goldminer_play", {
      p_points: stake,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setBanner({ won: false, text: arcadeError(error, th) });
      setBusy(false);
      return;
    }
    const res = data as { multiplier: number; payout_points: number; balance: number };
    await new Promise((r) => setTimeout(r, 700));
    const ore = ORES.find((o) => o.mult === res.multiplier) ?? ORES[0];
    setFound(ore);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.payout_points > 0) {
      sfx.win();
      setBanner({ won: true, text: th ? `ขุดได้ ${ore.label}` : `Mined ${ore.label}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ${th ? ore.desc : ore.id}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `เจอหิน!` : `Rock!`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    }
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "นักขุดทอง" : "Gold Miner"}
      sub={th ? "หย่อนตะขอลงเหมือง — อัญมณี 10× แรร์ 4% · ทอง 3× · หิน 0×" : "Lower the hook — gems 10× (4%), gold 3×, rocks 0×"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #f59e0b0f, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Mountain className="h-4 w-4 text-amber-300" /> {th ? "เหมือง" : "Mine"}</span>
            <span className="flex items-center gap-1 font-mono text-amber-300"><Sparkles className="h-3 w-3" /> 10× max</span>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center">
            <div className="flex h-36 w-36 items-center justify-center rounded-2xl border border-amber-400/20 bg-gradient-to-b from-amber-950/30 to-stone-950 shadow-inner">
              {busy ? <Pickaxe className="h-14 w-14 animate-bounce text-amber-300" /> : found ? <OreIcon id={found.id} /> : <Mountain className="h-14 w-14 text-amber-400/40" />}
            </div>
            {found && <div className={`mt-3 rounded-full px-3 py-1 text-xs font-black ${found.mult === 0 ? "bg-white/10 text-white/50" : found.mult === 10 ? "bg-cyan-500/20 text-cyan-300" : "bg-amber-500/20 text-amber-300"}`}>{found.label} · {th ? found.desc : found.id}</div>}
            {!found && !busy && <div className="mt-3 text-xs text-white/30">{th ? "พร้อมหย่อนตะขอ" : "Ready to drop the hook"}</div>}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {ORES.map((o) => (
              <div key={o.id} className={`flex flex-col items-center gap-1 rounded-xl border py-2 ${o.mult === 10 ? "border-cyan-400/20 bg-cyan-500/10" : o.mult === 3 ? "border-amber-400/20 bg-amber-500/10" : o.mult === 1.5 ? "border-yellow-400/15 bg-yellow-500/10" : "border-white/10 bg-white/5"}`}>
                <OreIcon id={o.id} size="h-6 w-6" />
                <span className="font-mono text-xs font-bold text-white">{o.label}</span>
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
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#f59e0b" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={mine} className="h-12 w-full rounded-xl bg-amber-500 font-display text-base font-extrabold text-black hover:bg-amber-400 disabled:opacity-40">
              {busy ? (th ? "กำลังขุด..." : "Mining...") : th ? "ปล่อยตะขอขุด" : "Drop Hook"}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "โอกาส & จ่าย" : "Odds & Payouts"}</div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded-lg bg-cyan-500/10 px-2.5 py-2 flex justify-between"><span className="text-cyan-300">10× Gem</span><span className="font-mono font-bold text-white">4%</span></div>
              <div className="rounded-lg bg-amber-500/10 px-2.5 py-2 flex justify-between"><span className="text-amber-300">3× Gold</span><span className="font-mono font-bold text-white">12%</span></div>
              <div className="rounded-lg bg-yellow-500/10 px-2.5 py-2 flex justify-between"><span className="text-yellow-200">1.5×</span><span className="font-mono font-bold text-white">29%</span></div>
              <div className="rounded-lg bg-white/5 px-2.5 py-2 flex justify-between"><span className="text-white/50">0× Rock</span><span className="font-mono font-bold text-white">55%</span></div>
            </div>
          </Card>
        </>
      }
    />
  );
}
