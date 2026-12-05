"use client";

import { useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, useArcadeWallet } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

const PAYOUT = 3.84; // 1/4 chance * 3.84 = 96% RTP

export function FanTanGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const wallet = useArcadeWallet(null);
  const [demoBal, setDemoBal] = useState(10000);
  const effectiveBalance = wallet.wallet ?? demoBal;
  const demo = wallet.wallet === null;
  const applyDemoDelta = (d: number) => setDemoBal((b) => Math.max(0, b + d));
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [beads, setBeads] = useState<number | null>(null);
  const [remainder, setRemainder] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ id: string; stake: number; payout: number; net: number; label: string; createdAt: string }[]>([]);

  const stake = Math.max(10, Math.floor(Number(pointsText) || 0));
  const balance = effectiveBalance ?? 0;

  async function play() {
    if (busy || stake < 10 || stake > balance) return;
    setBusy(true);
    sfx.click();
    setBanner(null);

    const totalBeads = 20 + Math.floor(Math.random() * 25);
    const rem = ((totalBeads - 1) % 4) + 1;
    setBeads(totalBeads);

    await new Promise((r) => setTimeout(r, 650));
    setRemainder(rem);

    const won = rem === pick;
    const payout = won ? Math.floor(stake * PAYOUT) : 0;
    const net = payout - stake;

    if (demo) {
      applyDemoDelta(net);
    }

    if (won) {
      sfx.win();
      setBanner({ won: true, text: th ? `ออก ${rem} · ชนะ +${fmt(payout)} พอยต์` : `Result ${rem} · Won +${fmt(payout)}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ออก ${rem} · แพ้ -${fmt(stake)} พอยต์` : `Result ${rem} · Lost -${fmt(stake)}` });
    }

    setHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `#${rem}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "กำถั่ว" : "Fan Tan"}
      sub=""
      stage={
        <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-b from-emerald-950/40 to-black/60 p-6">
          <div className="mb-4 text-xs font-semibold uppercase tracking-widest text-emerald-300/70">
            {th ? "เลือกเศษ 1 – 4 (จ่าย 3.84×)" : "Pick Remainder 1 – 4 (Pays 3.84×)"}
          </div>

          <div className="mb-6 flex h-32 w-32 items-center justify-center rounded-full border-4 border-amber-400/30 bg-black/50 shadow-[0_0_40px_rgba(16,185,129,0.15)]">
            {busy ? (
              <span className="animate-pulse font-display text-2xl font-black text-amber-300">{beads ?? "..."}</span>
            ) : remainder !== null ? (
              <div className="text-center">
                <div className="font-display text-5xl font-black text-emerald-300">{remainder}</div>
                <div className="mt-1 text-[10px] text-white/45">{th ? `ทั้งหมด ${beads} เม็ด` : `${beads} beads`}</div>
              </div>
            ) : (
              <span className="font-display text-3xl font-bold text-white/25">?</span>
            )}
          </div>

          <div className="grid w-full max-w-sm grid-cols-4 gap-2">
            {([1, 2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => { sfx.click(); setPick(n); }}
                className={`h-14 rounded-xl border font-display text-xl font-black transition ${
                  pick === n
                    ? "border-emerald-400 bg-emerald-500/20 text-white shadow-[0_0_15px_rgba(16,185,129,0.25)]"
                    : "border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/10"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={effectiveBalance} demo={demo} th={th} />
            <ResultSummary result={banner} />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#10b981" />
            <button
              type="button"
              disabled={busy || stake < 10 || stake > balance}
              onClick={play}
              className="h-12 w-full rounded-xl bg-emerald-500 font-display text-base font-extrabold text-black transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {busy ? (th ? "กำลังนับถั่ว..." : "Counting...") : (th ? `แทงเบอร์ ${pick}` : `Bet #${pick}`)}
            </button>
          </Card>
          <ArcadeHistory rows={history} th={th} />
        </>
      }
    />
  );
}
