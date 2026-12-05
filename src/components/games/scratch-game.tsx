"use client";

import { useState } from "react";
import { Cherry, Clover, Coins, Crown, Gem, Sparkles } from "lucide-react";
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

const SYMBOLS = [
  { icon: "gem", mult: 25, label: "GEM" },
  { icon: "crown", mult: 10, label: "CROWN" },
  { icon: "clover", mult: 5, label: "CLOVER" },
  { icon: "cherry", mult: 2.5, label: "CHERRY" },
  { icon: "coin", mult: 1.5, label: "COIN" },
] as const;

function ScratchIcon({ name }: { name: string }) {
  if (name === "gem") return <Gem className="h-8 w-8 text-cyan-300" />;
  if (name === "crown") return <Crown className="h-8 w-8 text-amber-300" />;
  if (name === "clover") return <Clover className="h-8 w-8 text-emerald-400" />;
  if (name === "cherry") return <Cherry className="h-8 w-8 text-rose-400" />;
  return <Coins className="h-8 w-8 text-yellow-300" />;
}

export function ScratchGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("scratch", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [grid, setGrid] = useState<string[]>(Array(9).fill(""));
  const [revealed, setRevealed] = useState<boolean[]>(Array(9).fill(false));
  const [playing, setPlaying] = useState(false);
  const [winMult, setWinMult] = useState(0);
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
        label: r.detail?.multiplier !== undefined ? `${r.detail.multiplier}×` : "—",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function buyCard() {
    if (playing || stake < config.min_points || stake > balance) return;
    sfx.click();
    setBanner(null);

    let mult = 0;
    let winSym = "";

    if (wallet.demo) {
      wallet.applyDemoDelta(-stake);
      const roll = Math.random();
      if (roll < 0.02) { mult = 25; winSym = "gem"; }
      else if (roll < 0.06) { mult = 10; winSym = "crown"; }
      else if (roll < 0.14) { mult = 5; winSym = "clover"; }
      else if (roll < 0.28) { mult = 2.5; winSym = "cherry"; }
      else if (roll < 0.45) { mult = 1.5; winSym = "coin"; }
    } else {
      const { data, error } = await supabase.rpc("tcg_scratch_play", {
        p_points: stake,
        p_idem: newIdem(),
        p_legal_confirmed: true,
      });
      if (error) {
        setBanner({ won: false, text: arcadeError(error, th) });
        return;
      }
      const res = data as { multiplier: number; balance: number };
      mult = res.multiplier;
      if (mult >= 25) winSym = "gem";
      else if (mult >= 8) winSym = "crown";
      else if (mult >= 3) winSym = "clover";
      else if (mult >= 1.5) winSym = "coin";
      wallet.setWallet(res.balance);
      void reloadHistory();
    }

    setActiveStake(stake);

    const cells: string[] = [];
    if (mult > 0) {
      cells.push(winSym, winSym, winSym);
      while (cells.length < 9) {
        const s = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)].icon;
        if (s !== winSym) cells.push(s);
      }
      cells.sort(() => Math.random() - 0.5);
    } else {
      const counts: Record<string, number> = {};
      while (cells.length < 9) {
        const s = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)].icon;
        if ((counts[s] ?? 0) < 2) {
          counts[s] = (counts[s] ?? 0) + 1;
          cells.push(s);
        }
      }
    }

    setGrid(cells);
    setRevealed(Array(9).fill(false));
    setWinMult(mult);
    setPlaying(true);
  }

  function finishCard(nextRev: boolean[]) {
    setRevealed(nextRev);
    if (nextRev.every(Boolean)) {
      const payout = Math.floor(activeStake * winMult);
      const net = payout - activeStake;
      if (wallet.demo && payout > 0) wallet.applyDemoDelta(payout);
      if (payout > 0) {
        sfx.win();
        setBanner({ won: true, text: th ? `ชนะ ×${winMult}` : `Won ×${winMult}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ไม่ถูกรางวัล` : `No match`, sub: `-${fmt(activeStake)} ${th ? "พอยต์" : "pts"}` });
      }
      if (wallet.demo) setDemoHistory((h) => [{ id: String(Date.now()), stake: activeStake, payout, net, label: winMult > 0 ? `×${winMult}` : "0×", createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setPlaying(false);
    }
  }

  function scratch(idx: number) {
    if (!playing || revealed[idx]) return;
    sfx.click();
    const next = [...revealed];
    next[idx] = true;
    finishCard(next);
  }

  const revealedCount = revealed.filter(Boolean).length;

  return (
    <ArcadeLayout
      title={th ? "ขูดบัตรลุ้นโชค" : "Scratch Card"}
      sub={th ? "ขูด 9 ช่องให้ครบ — เจอสัญลักษณ์ซ้ำ 3 ตัวรับรางวัลตามตาราง" : "Reveal all 9 — match 3 identical symbols to win the table prize"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #f59e0b0e, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="mx-auto w-full max-w-xs">
            <div className="mb-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
              <span className="flex items-center gap-1"><Sparkles className="h-3.5 w-3.5 text-amber-300" /> {th ? "บัตรขูด" : "Card"}</span>
              <span className="font-mono text-white/60">{revealedCount}/9</span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {grid.map((sym, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={!playing || revealed[i]}
                  onClick={() => scratch(i)}
                  className={`flex aspect-square items-center justify-center rounded-xl border text-3xl transition-all ${revealed[i] ? "border-amber-400/40 bg-black/60 scale-100" : playing ? "border-amber-300/30 bg-gradient-to-br from-amber-400/30 to-amber-600/20 hover:scale-[1.03] hover:border-amber-300/50 cursor-pointer" : "border-white/10 bg-white/[0.03] opacity-50"}`}
                >
                  {revealed[i] ? <ScratchIcon name={sym} /> : "?"}
                </button>
              ))}
            </div>

            {playing && (
              <button
                type="button"
                onClick={() => finishCard(Array(9).fill(true))}
                className="mt-4 w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-white/75 hover:bg-white/10"
              >
                {th ? "ขูดทั้งหมด" : "Reveal All"} ({9 - revealedCount} {th ? "ช่อง" : "left"})
              </button>
            )}

            <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/25 p-3">
              <div className="text-[10px] font-semibold uppercase tracking-widest text-white/35">{th ? "ตารางจ่าย · เจอ 3 ตัว" : "Paytable · 3 matches"}</div>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {SYMBOLS.map((s) => (
                  <div key={s.icon} className="flex flex-col items-center gap-1 rounded-lg bg-white/[0.04] py-2">
                    <ScratchIcon name={s.icon} />
                    <span className="font-mono text-[11px] font-bold text-amber-300">×{s.mult}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={wallet.effectiveBalance} demo={wallet.demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={playing} accent="#f59e0b" />
            <button
              type="button"
              disabled={playing || stake < 10 || stake > balance}
              onClick={buyCard}
              className="h-12 w-full rounded-xl bg-amber-400 font-display text-base font-extrabold text-black transition hover:bg-amber-300 disabled:opacity-40"
            >
              {playing ? (th ? `แตะเพื่อขูด... ${revealedCount}/9` : `Tap to scratch... ${revealedCount}/9`) : th ? "ซื้อบัตรขูด" : "Buy Card"}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
