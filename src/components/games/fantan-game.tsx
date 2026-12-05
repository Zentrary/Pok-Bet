"use client";

import { useState } from "react";
import { Coins, Dices, Sparkles } from "lucide-react";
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

const PAYOUT = 3.84;

export function FanTanGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("fantan", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);
  const [beads, setBeads] = useState<number | null>(null);
  const [remainder, setRemainder] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        stake: r.stake_value,
        payout: r.payout_value,
        net: r.payout_value - r.stake_value,
        label: r.detail?.remainder ? `#${r.detail.remainder}` : "—",
        createdAt: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));
  const balance = wallet.effectiveBalance ?? 0;

  async function play() {
    if (busy || stake < config.min_points || stake > balance) return;
    setBusy(true);
    setCounting(true);
    sfx.click();
    setBanner(null);
    setRemainder(null);

    if (wallet.demo) {
      const totalBeads = 20 + Math.floor(Math.random() * 28);
      setBeads(totalBeads);
      await new Promise((r) => setTimeout(r, 900));
      const rem = ((totalBeads - 1) % 4) + 1;
      setRemainder(rem);
      setCounting(false);

      const won = rem === pick;
      const payout = won ? Math.floor(stake * PAYOUT) : 0;
      const net = payout - stake;
      wallet.applyDemoDelta(net);

      if (won) {
        sfx.win();
        setBanner({ won: true, text: th ? `ออก ${rem} · แม่น!` : `Result ${rem} · Hit!`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "pts"} · ×${PAYOUT}` });
      } else {
        sfx.lose();
        setBanner({ won: false, text: th ? `ออก ${rem} · พลาด` : `Result ${rem} · Miss`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
      }

      setDemoHistory((h) => [{ id: String(Date.now()), stake, payout, net, label: `#${rem}`, createdAt: new Date().toISOString() }, ...h].slice(0, 12));
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("tcg_fantan_play", {
      p_points: stake,
      p_pick: pick,
      p_idem: newIdem(),
      p_legal_confirmed: true,
    });
    if (error) {
      setCounting(false);
      setBanner({ won: false, text: arcadeError(error, th) });
      setBusy(false);
      return;
    }
    const res = data as { beads: number; remainder: number; won: boolean; payout_points: number; balance: number };
    setBeads(res.beads);
    await new Promise((r) => setTimeout(r, 900));
    setRemainder(res.remainder);
    setCounting(false);
    wallet.setWallet(res.balance);
    void reloadHistory();

    if (res.won) {
      sfx.win();
      setBanner({ won: true, text: th ? `ออก ${res.remainder} · แม่น!` : `Result ${res.remainder} · Hit!`, sub: `+${fmt(res.payout_points)} ${th ? "พอยต์" : "pts"} · ×${PAYOUT}` });
    } else {
      sfx.lose();
      setBanner({ won: false, text: th ? `ออก ${res.remainder} · พลาด` : `Result ${res.remainder} · Miss`, sub: `-${fmt(stake)} ${th ? "พอยต์" : "pts"}` });
    }
    setBusy(false);
  }

  return (
    <ArcadeLayout
      title={th ? "กำถั่ว" : "Fan Tan"}
      sub={th ? "ทายเศษถั่ว 1–4 หลังแบ่งกองทีละ 4 เม็ด · ถูกจ่าย 3.84× · เสี่ยง 1 ใน 4" : "Call the final remainder 1–4 after grouping by fours — 3.84× on a hit"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, #10b98112, transparent 60%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              <Dices className="h-4 w-4 text-emerald-300" /> {th ? "กองถั่ว" : "Bead pile"} <span className="font-mono text-emerald-300">{beads ?? "—"}</span>
            </div>
            <div className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
              <Sparkles className="mr-1 inline h-3 w-3" /> 3.84×
            </div>
          </div>

          <div className="mt-5 flex flex-col items-center">
            <div className="flex h-36 w-36 items-center justify-center rounded-full border-4 border-amber-400/25 bg-gradient-to-b from-black/60 to-emerald-950/30 shadow-[0_0_40px_rgba(16,185,129,0.15)]">
              {counting ? (
                <span className="animate-pulse font-display text-2xl font-black text-amber-200">{beads}</span>
              ) : remainder !== null ? (
                <div className="text-center">
                  <div className="font-display text-6xl font-black text-emerald-300">{remainder}</div>
                  <div className="mt-1 text-[10px] uppercase tracking-widest text-white/45">{th ? `${beads} เม็ด · เศษ ${remainder}` : `${beads} beads · remainder ${remainder}`}</div>
                </div>
              ) : (
                <span className="font-display text-3xl font-bold text-white/20">?</span>
              )}
            </div>

            {/* bead pile preview — 4 per row */}
            <div className="mt-4 grid grid-cols-4 gap-1.5">
              {Array.from({ length: beads ?? 20 }).slice(0, 20).map((_, i) => (
                <div key={i} className={`h-2.5 w-2.5 rounded-full border border-amber-300/20 ${beads !== null ? "bg-amber-400" : "bg-white/10"}`} style={{ opacity: beads ? 1 - i * 0.03 : 0.5 }} />
              ))}
            </div>
            <div className="mt-1 text-[10px] text-white/30">{th ? "แบ่งทีละ 4 เม็ด นับเศษสุดท้าย" : "Grouped by 4 — the last group decides"}</div>
          </div>

          <div className="mt-6 grid w-full grid-cols-4 gap-2">
            {([1, 2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => { sfx.click(); setPick(n); }}
                className={`relative h-14 rounded-xl border font-display text-xl font-black transition ${pick === n ? "border-emerald-400 bg-emerald-500/20 text-white shadow-[0_0_20px_rgba(16,185,129,0.25)]" : "border-white/10 bg-white/[0.04] text-white/60 hover:border-white/20 hover:bg-white/10 hover:text-white"} disabled:opacity-40`}
              >
                {n}
                <span className="pointer-events-none absolute -top-1.5 -right-1.5 rounded-full bg-emerald-500 px-1 py-0.5 text-[9px] font-bold leading-none text-black">3.84×</span>
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { k: th ? "โอกาสถูก" : "Hit chance", v: "25%" },
              { k: th ? "จ่าย" : "Payout", v: "3.84×" },
              { k: "RTP", v: "~96%" },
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
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} min={10} max={balance} disabled={busy} accent="#10b981" />
            <button
              type="button"
              disabled={busy || stake < 10 || stake > balance}
              onClick={play}
              className="h-12 w-full rounded-xl bg-emerald-500 font-display text-base font-extrabold text-black transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {busy ? (th ? "กำลังนับถั่ว..." : "Counting...") : th ? `แทงเบอร์ ${pick} · ลุ้น 3.84×` : `Bet #${pick} · 3.84×`}
            </button>
            <p className="text-center text-[11px] leading-snug text-white/30">
              <Coins className="mr-1 inline h-3 w-3" /> {th ? "เลือก 1–4 แล้วเริ่มนับ เศษสุดท้ายตรงกับที่ทายชนะทันที" : "Pick 1–4 and count — the final remainder decides"}
            </p>
          </Card>
          <ArcadeHistory rows={history} th={th} />
          <Card className="p-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">{th ? "กติกา · อัตราจ่าย" : "Rules · Paytable"}</div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-white/60">
              <li>{th ? "สุ่มถั่ว 20–47 เม็ด แล้วแบ่งกองละ 4 เม็ด เศษ 1–4 คือผล" : "20–47 beads are drawn, grouped by 4 — remainder 1–4 is the result."}</li>
              <li>{th ? "ทายแม่น 1 ตัวจาก 4 รับ 3.84 เท่าของเดิมพัน" : "Correct pick pays 3.84× your stake."}</li>
              <li>{th ? "คาดหวังระยะยาว ~96% คืนผู้เล่น" : "Long-run return ~96%."}</li>
            </ul>
          </Card>
        </>
      }
    />
  );
}
