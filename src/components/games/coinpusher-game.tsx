"use client";

import { useState } from "react";
import { Coins, Layers, Sparkles } from "lucide-react";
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

export function CoinPusherGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("coinpusher", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [coins, setCoins] = useState(14);
  const [pusherPos, setPusherPos] = useState(0);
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

  async function dropCoin() {
    if (busy || stake < config.min_points || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);
    setCoins((c) => Math.min(24, c + 1));
    setPusherPos(1);
    setTimeout(() => setPusherPos(0), 400);

    if (wallet.demo) {
      await new Promise((r) => setTimeout(r, 600));
      const r = Math.random();
      const mult = r < 0.03 ? 10 : r < 0.12 ? 3 : r < 0.35 ? 1.5 : r < 0.6 ? 0.5 : 0;
      const payout = Math.floor(stake * mult);
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (payout >= stake && mult >= 1.5) {
        sfx.win();
        setBanner({ won: true, text: th ? `เหรียญร่วง! ×${mult}` : `Coins fell! ×${mult}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else if (mult === 0) {
        sfx.lose();
        setBanner({ won: false, text: th ? `ค้างบนถาด` : `Stuck`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ค้างบางส่วน · ×${mult}` : `Partial ×${mult}`, sub: `${th ? "คืน" : "Return"} ${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      }
      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `×${mult}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_coinpusher_play", {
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
    await new Promise((r) => setTimeout(r, 600));
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.payout_points >= stake && res.multiplier >= 1.5) {
      sfx.win();
      setBanner({ won: true, text: th ? `เหรียญร่วง! ×${res.multiplier}` : `Coins fell! ×${res.multiplier}`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    } else if (res.multiplier === 0) {
      sfx.lose();
      setBanner({ won: false, text: th ? `ค้างบนถาด` : `Stuck`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ค้างบางส่วน · ×${res.multiplier}` : `Partial ×${res.multiplier}`, sub: `${th ? "คืน" : "Return"} ${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"}` });
    }
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "ตู้ดันเหรียญ" : "Coin Pusher"}
      sub={th ? "หยอดเหรียญดันถาด — ลุ้น 10× ถ้าเหรียญร่วงเยอะ · 0× ถ้าค้าง" : "Drop a coin to push the tray — 10× if coins fall, 0× if stuck"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #eab3080f, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
            <span className="flex items-center gap-1.5"><Layers className="h-4 w-4 text-amber-300" /> {th ? "ถาด" : "Tray"} {coins} {th ? "เหรียญ" : "coins"}</span>
            <span className="flex items-center gap-1 text-amber-300"><Sparkles className="h-3.5 w-3.5" /> 10× max</span>
          </div>

          <div className="mt-4 overflow-hidden rounded-2xl border border-amber-400/20 bg-gradient-to-b from-yellow-950/20 to-black/60">
            {/* pusher bar */}
            <div className="relative h-10 border-b border-amber-400/15 bg-amber-500/10">
              <div className="absolute inset-y-1 left-2 right-2 rounded bg-gradient-to-r from-amber-600 to-amber-400 transition-transform" style={{ transform: `translateY(${pusherPos * 6}px)` }} />
              <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold uppercase tracking-widest text-amber-900/60">{th ? "ที่ดัน" : "PUSHER"}</div>
            </div>
            {/* tray */}
            <div className="flex min-h-[7rem] flex-wrap justify-center gap-1.5 p-4">
              {Array.from({ length: coins }).map((_, i) => (
                <Coins key={i} className="h-6 w-6 text-amber-400 drop-shadow" style={{ animationDelay: `${i * 40}ms` }} />
              ))}
            </div>
            <div className="h-2 bg-amber-900/40" />
            <div className="bg-black/40 py-2 text-center text-[10px] uppercase tracking-widest text-white/30">{th ? "ขอบถาด — เหรียญร่วงรับรางวัล" : "Ledge — fallen coins pay"}</div>
          </div>

          <div className="mt-4 grid grid-cols-5 gap-1.5">
            {[
              { m: "10×", p: "3%" },
              { m: "3×", p: "9%" },
              { m: "1.5×", p: "23%" },
              { m: "0.5×", p: "25%" },
              { m: "0×", p: "40%" },
            ].map((x) => (
              <div key={x.m} className="rounded-xl border border-white/[0.06] bg-black/25 py-2 text-center">
                <div className="font-mono text-xs font-black text-amber-300">{x.m}</div>
                <div className="text-[10px] text-white/30">{x.p}</div>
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
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#eab308" />
            <button type="button" disabled={busy || stake < 10 || stake > balance} onClick={dropCoin} className="h-12 w-full rounded-xl bg-yellow-400 font-display text-base font-extrabold text-black hover:bg-yellow-300 disabled:opacity-40">
              {busy ? (th ? "กำลังดัน..." : "Pushing...") : th ? "หยอดเหรียญ" : "Drop Coin"}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา" : "Rules"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "หยอดครั้งละ 1 รอบ ผลสุ่มตามตารางจ่าย" : "One drop per round — result is random from the paytable."}</li>
              <li>{th ? "10× แรร์ 3% · 0× 40% ค้างบนถาด" : "10× is rare (3%) · 0× means coins stayed on the tray."}</li>
              <li>{th ? "ภาพถาดและเหรียญเป็นการแสดงผล ไม่ได้ฟิสิกส์จริง" : "Tray visuals are decorative — payouts are RNG."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
