"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Dices, Trash2, Undo2 } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobileBarButton, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { DiceFace } from "@/components/dice-face";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { casinoChips } from "@/lib/casino-chips";
import {
  diceSum,
  parseBetKey,
  settleSicBo,
  type SicBoBet,
  type SicBoPayouts,
  type SettledSicBoBet,
} from "@/lib/sicbo";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

const CHIPS = [10, 25, 50, 100, 250, 500];
const FINE_CHIPS = [1, 5, 10, 25, 50, 100, 250, 500];

type BetMap = Record<string, number>;
type BetLogEntry = { key: string; amount: number };

type SicBoPayload = {
  dice: number[];
  sum: number;
  bets: SettledSicBoBet[];
  payout_points: number;
  balance?: number;
};

function BetSpot({
  label,
  sub,
  amount,
  onClick,
  onContextMenu,
  disabled,
  className,
}: {
  label: string;
  sub?: string;
  amount: number;
  onClick: () => void;
  onContextMenu?: (e: MouseEvent) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "relative flex min-h-11 flex-col items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] px-1.5 py-1.5 text-center transition hover:border-gold/60 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      <span className="text-[11px] font-bold leading-tight">{label}</span>
      {sub && <span className="mt-0.5 font-mono text-[9px] font-semibold text-white/45">{sub}</span>}
      {amount > 0 && (
        <span className="absolute -right-1 -top-1.5 z-10 min-w-5 rounded-full border border-[#1a1405] bg-gradient-to-b from-[#ffe39a] to-[#f5c24b] px-1 py-0.5 text-center font-mono text-[9px] font-black leading-none text-[#1a1405] shadow-[0_3px_10px_rgba(0,0,0,0.45)]">
          {fmt(amount)}
        </span>
      )}
    </button>
  );
}

export function SicBoGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("sicbo", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [chip, setChip] = useState(25);
  const [bets, setBets] = useState<BetMap>({});
  const [betLog, setBetLog] = useState<BetLogEntry[]>([]);
  const [rolling, setRolling] = useState(false);
  const [removeMode, setRemoveMode] = useState(false);
  const [keepBets, setKeepBets] = useState(false);
  const [dice, setDice] = useState([1, 6, 2]);
  const [result, setResult] = useState<number[] | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const lockRef = useRef(false);
  const operationKey = useRef<string | null>(null);
  const rollTimer = useRef<number | null>(null);
  const rollInterval = useRef<number | null>(null);

  useEffect(() => () => {
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    if (rollInterval.current) window.clearInterval(rollInterval.current);
  }, []);

  const total = useMemo(() => Object.values(bets).reduce((sum, n) => sum + n, 0), [bets]);
  const balance = demo ? demoWallet.balance : wallet;
  const maxStake = config.sicbo_max_stake;
  const minStake = config.sicbo_min_stake;
  const payouts = useMemo<SicBoPayouts>(() => ({
    smallBig: config.sicbo_small_big_payout,
    total4_17: config.sicbo_total_4_17_payout,
    total5_16: config.sicbo_total_5_16_payout,
    total6_15: config.sicbo_total_6_15_payout,
    total7_14: config.sicbo_total_7_14_payout,
    total8_13: config.sicbo_total_8_13_payout,
    total9_12: config.sicbo_total_9_12_payout,
    anyTriple: config.sicbo_any_triple_payout,
    triple: config.sicbo_triple_payout,
    double: config.sicbo_double_payout,
    combo: config.sicbo_combo_payout,
    single1: config.sicbo_single_1_payout,
    single2: config.sicbo_single_2_payout,
    single3: config.sicbo_single_3_payout,
  }), [
    config.sicbo_small_big_payout, config.sicbo_total_4_17_payout,
    config.sicbo_total_5_16_payout, config.sicbo_total_6_15_payout,
    config.sicbo_total_7_14_payout, config.sicbo_total_8_13_payout,
    config.sicbo_total_9_12_payout, config.sicbo_any_triple_payout,
    config.sicbo_triple_payout, config.sicbo_double_payout,
    config.sicbo_combo_payout, config.sicbo_single_1_payout,
    config.sicbo_single_2_payout, config.sicbo_single_3_payout,
  ]);
  const totalPayout = (sum: number) => {
    if (sum === 4 || sum === 17) return payouts.total4_17;
    if (sum === 5 || sum === 16) return payouts.total5_16;
    if (sum === 6 || sum === 15) return payouts.total6_15;
    if (sum === 7 || sum === 14) return payouts.total7_14;
    if (sum === 8 || sum === 13) return payouts.total8_13;
    if (sum >= 9 && sum <= 12) return payouts.total9_12;
    return 0;
  };
  const canPlay =
    config.sicbo_enabled &&
    !configLoading &&
    !rolling &&
    total >= minStake &&
    total <= maxStake &&
    (demo ? total <= demoWallet.balance : Boolean(profile) && (wallet === null || total <= wallet));
  const chips = useMemo(() => casinoChips(minStake, maxStake, CHIPS, FINE_CHIPS), [minStake, maxStake]);
  const activeChip = chips.includes(chip) ? chip : chips[0];

  const addBet = (key: string) => {
    if (rolling) return;
    const next = total + activeChip;
    if (next > maxStake) {
      push(th ? "เดิมพันรวมเกินเพดานของเกมนี้" : "Total stake above this game's maximum", "error");
      return;
    }
    if (demo ? next > demoWallet.balance : wallet !== null && next > wallet) {
      push(th ? "พอยต์ไม่พอ" : "Not enough points", "error");
      return;
    }
    sfx.click();
    setBets((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + activeChip }));
    setBetLog((prev) => [...prev, { key, amount: activeChip }]);
  };

  const removeBet = (key: string) => {
    if (rolling) return;
    const index = betLog.map((entry) => entry.key).lastIndexOf(key);
    if (index < 0) return;
    const entry = betLog[index];
    setBetLog((prev) => [...prev.slice(0, index), ...prev.slice(index + 1)]);
    setBets((current) => {
      const nextAmount = (current[key] ?? 0) - entry.amount;
      const next = { ...current };
      if (nextAmount <= 0) delete next[key];
      else next[key] = nextAmount;
      return next;
    });
  };

  const undo = () => {
    if (rolling) return;
    const last = betLog[betLog.length - 1];
    if (!last) return;
    setBetLog((prev) => prev.slice(0, -1));
    setBets((current) => {
      const nextAmount = (current[last.key] ?? 0) - last.amount;
      const next = { ...current };
      if (nextAmount <= 0) delete next[last.key];
      else next[last.key] = nextAmount;
      return next;
    });
  };

  const clearBets = () => {
    if (rolling) return;
    setBets({});
    setBetLog([]);
  };

  const buildBetList = (): SicBoBet[] =>
    Object.entries(bets)
      .filter(([, points]) => points > 0)
      .map(([key, points]) => ({ ...parseBetKey(key), points }));

  const finishRoll = (
    finalDice: number[],
    stakeValue: number,
    payout: number,
    balanceAfter: number | undefined,
    settled: SettledSicBoBet[],
    demoRound: boolean,
    soundDelay: number,
  ) => {
    const sum = diceSum(finalDice);
    const net = payout - stakeValue;
    const won = net > 0;
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const n of finalDice) counts[n] += 1;
    const triple = counts.some((n) => n === 3);
    const label = triple
      ? th ? "ตอง!" : "Triple!"
      : sum >= 11
        ? th ? "ใหญ่" : "Big"
        : th ? "เล็ก" : "Small";

    setDice(finalDice);
    setResult(finalDice);
    setRolling(false);
    lockRef.current = false;
    setBanner({
      won,
      text: `${sum} · ${label}`,
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    sfx.land(won, soundDelay);
    if (!keepBets) {
      setBets({});
      setBetLog([]);
      setRemoveMode(false);
    }

    if (demoRound) {
      if (payout > 0) demoWallet.gain(payout);
      setDemoRounds((rows) =>
        [
          {
            created_at: new Date().toISOString(),
            won,
            stake_value: stakeValue,
            payout_value: payout,
            detail: { dice: finalDice, sum, bets: settled },
          } as RoundRow,
          ...rows,
        ].slice(0, 8),
      );
    } else {
      if (typeof balanceAfter === "number") setWallet(balanceAfter);
      void reloadHistory();
    }
  };

  const rollTo = (
    finalDice: number[],
    stakeValue: number,
    payout: number,
    balanceAfter: number | undefined,
    settled: SettledSicBoBet[],
    demoRound: boolean,
  ) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 250 : 1800;
    sfx.dice();
    if (rollInterval.current) window.clearInterval(rollInterval.current);
    if (!reduced) {
      rollInterval.current = window.setInterval(() => {
        setDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
      }, 180);
    }
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    rollTimer.current = window.setTimeout(() => {
      if (rollInterval.current) window.clearInterval(rollInterval.current);
      // Reduced-motion results appear quickly, but the dice sound must finish first.
      finishRoll(finalDice, stakeValue, payout, balanceAfter, settled, demoRound, Math.max(0, 0.5 - duration / 1000));
    }, duration);
  };

  const play = async () => {
    if (!canPlay || lockRef.current) return;
    lockRef.current = true;
    setBanner(null);
    setResult(null);
    setRolling(true);

    const betList = buildBetList();
    const stakeValue = total;

    if (demo) {
      demoWallet.spend(stakeValue);
      const demoDice = [
        1 + Math.floor(Math.random() * 6),
        1 + Math.floor(Math.random() * 6),
        1 + Math.floor(Math.random() * 6),
      ];
      const settled = settleSicBo(betList, demoDice, payouts);
      rollTo(demoDice, stakeValue, settled.payout, undefined, settled.settled, true);
      return;
    }

    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_sicbo_play", {
      p_bets: betList,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setRolling(false);
      lockRef.current = false;
      operationKey.current = null;
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as SicBoPayload;
    rollTo(
      payload.dice.map(Number),
      stakeValue,
      Number(payload.payout_points),
      payload.balance,
      payload.bets ?? [],
      false,
    );
  };

  const placeOrRemove = (key: string) => {
    if (removeMode) removeBet(key);
    else addBet(key);
  };

  const spot = (key: string, label: string, sub?: string, className?: string) => (
    <BetSpot
      key={key}
      label={label}
      sub={sub}
      amount={bets[key] ?? 0}
      disabled={rolling}
      onClick={() => placeOrRemove(key)}
      onContextMenu={(e) => {
        e.preventDefault();
        removeBet(key);
      }}
      className={cn(className, removeMode && "ring-1 ring-rose-400/45")}
    />
  );

  const history = demo ? demoRounds : realHistory;
  const shownSum = result ? diceSum(result) : null;

  return (
    <ArcadeLayout
      title={th ? "สิกโบ" : "Sic Bo"}
      sub={th ? "ลูกเต๋า 3 ลูก · วางได้หลายช่อง · ผลออกบนเซิร์ฟเวอร์" : "Three dice · multi-bet board · server-rolled result"}
      stage={
        <div className="relative flex min-h-[32rem] flex-col items-center justify-center overflow-hidden px-4 py-8 sm:px-8">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 28%, #f5c24b14, transparent 55%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center gap-3 sm:gap-4">
            {dice.map((value, index) => (
              <DiceFace key={index} value={value} rolling={rolling} />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-white/60">
            <Dices className="h-4 w-4 text-gold" />
            {shownSum === null ? (
              th ? "เลือกชิปแล้ววางเดิมพัน" : "Pick a chip and place your bets"
            ) : (
              <span>
                {th ? "ผลรวม" : "Total"} <span className="font-mono text-lg font-black text-white">{shownSum}</span>
              </span>
            )}
          </div>

          <div className="mt-6 w-full max-w-2xl space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {spot("small", th ? "เล็ก 4–10" : "Small 4–10", `${payouts.smallBig - 1}:1`, "min-h-14 bg-sky-500/10")}
              {spot("big", th ? "ใหญ่ 11–17" : "Big 11–17", `${payouts.smallBig - 1}:1`, "min-h-14 bg-rose-500/10")}
            </div>

            <div>
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
                {th ? "ผลรวมแต้ม" : "Total sum"}
              </div>
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                {Array.from({ length: 14 }, (_, i) => i + 4).map((sum) =>
                  spot(`total:${sum}`, String(sum), `${totalPayout(sum) - 1}:1`),
                )}
              </div>
            </div>

            <details className="group rounded-xl border border-white/[0.08] bg-black/20 p-3">
              <summary className="cursor-pointer list-none text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45 transition group-open:text-gold">
                {th ? "เดิมพันพิเศษ: ตอง คู่ คอมโบ เดี่ยว" : "More bets: triples, doubles, combos, singles"}
              </summary>
              <div className="mt-3 space-y-3">
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                    {th ? "ตอง" : "Triples"}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {spot("any_triple", th ? "ตองใดก็ได้" : "Any triple", `${payouts.anyTriple - 1}:1`)}
                    {[1, 2, 3, 4, 5, 6].map((n) => spot(`triple:${n}`, `${th ? "ตอง" : "Triple"} ${n}`, `${payouts.triple - 1}:1`))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                    {th ? "คู่เหมือน" : "Doubles"}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {[1, 2, 3, 4, 5, 6].map((n) => spot(`double:${n}`, `${th ? "คู่" : "Double"} ${n}`, `${payouts.double - 1}:1`))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                    {th ? "คอมโบสองหน้า" : "Two-number combos"}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                    {Array.from({ length: 6 }, (_, a) =>
                      Array.from({ length: 6 - a - 1 }, (_, offset) => {
                        const b = a + offset + 2;
                        return spot(`combo:${a + 1}-${b}`, `${a + 1}–${b}`, `${payouts.combo - 1}:1`);
                      }),
                    )}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                    {th ? "เลขเดี่ยว (จ่ายตามจำนวนลูก)" : "Single die (pays per hit)"}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {[1, 2, 3, 4, 5, 6].map((n) => spot(`single:${n}`, `${th ? "เดี่ยว" : "Single"} ${n}`, `${payouts.single1 - 1}:1+`))}
                  </div>
                </div>
              </div>
            </details>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />

            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "ชิปที่เลือก" : "Selected chip"}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {chips.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={rolling}
                    onClick={() => {
                      sfx.click();
                      setChip(value);
                    }}
                    className={cn(
                      "rounded-full border px-2 py-2 font-mono text-xs font-black transition",
                      activeChip === value
                        ? "border-gold bg-gold/15 text-gold shadow-[0_0_18px_-6px_#f5c24b]"
                        : "border-white/12 bg-black/25 text-white/65 hover:border-white/30 hover:text-white",
                    )}
                  >
                    {fmt(value)}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="flex items-center justify-between text-xs text-white/45">
                <span>{th ? "เดิมพันรวม" : "Total stake"}</span>
                <span className="font-mono text-base font-black text-white">{fmt(total)}</span>
              </div>
              <div className="mt-1 text-[10px] text-white/35">
                {th ? `ต่ำสุด ${fmt(minStake)} · สูงสุด ${fmt(maxStake)}` : `Min ${fmt(minStake)} · Max ${fmt(maxStake)}`}
              </div>
            </div>

            <Button variant="gold" size="lg" onClick={play} loading={rolling} disabled={!canPlay}>
              {rolling ? (th ? "กำลังเขย่า…" : "Rolling…") : th ? "ทอยลูกเต๋า" : "Roll dice"}
            </Button>
            {!demo && !profile && (
              <p className="text-center text-xs text-white/45">
                <Link href="/login" className="font-semibold text-gold hover:underline">
                  {th ? "เข้าสู่ระบบ" : "Sign in"}
                </Link>{" "}
                {th ? "เพื่อเล่นด้วยพอยต์จริง" : "to play with real points"}
              </p>
            )}

            <div className="grid grid-cols-3 gap-2">
              <Button variant="ghost" size="sm" onClick={undo} disabled={rolling || betLog.length === 0}>
                <Undo2 className="h-3.5 w-3.5" /> {th ? "ย้อนกลับ" : "Undo"}
              </Button>
              <Button
                variant={removeMode ? "danger" : "ghost"}
                size="sm"
                aria-pressed={removeMode}
                onClick={() => setRemoveMode((value) => !value)}
                disabled={rolling}
              >
                {th ? "ถอนชิป" : "Remove"}
              </Button>
              <Button variant="ghost" size="sm" onClick={clearBets} disabled={rolling || total === 0}>
                <Trash2 className="h-3.5 w-3.5" /> {th ? "ล้าง" : "Clear"}
              </Button>
            </div>
            {removeMode && (
              <p className="text-center text-[11px] text-rose-200/80">
                {th ? "โหมดถอนชิป: แตะช่องเดิมเพื่อเอาชิปออก" : "Remove mode: tap a spot to take chips off"}
              </p>
            )}
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.07] bg-black/20 px-3 text-[11px] text-white/60">
              <input
                type="checkbox"
                checked={keepBets}
                onChange={(event) => setKeepBets(event.target.checked)}
                disabled={rolling}
                className="h-4 w-4 accent-amber-400"
              />
              <span>{th ? "ค้างเดิมพันไว้หลังจบรอบ" : "Keep bets for the next round"}</span>
            </label>

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "อัตราจ่าย" : "Paytable"}
              </div>
              <div className="space-y-1 text-[10px] text-white/55">
                <div className="flex justify-between"><span>{th ? "เล็ก / ใหญ่" : "Small / Big"}</span><span className="font-mono text-white">{payouts.smallBig - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "ผลรวม 4/17 · 5/16 · 6/15" : "Totals 4/17 · 5/16 · 6/15"}</span><span className="font-mono text-white">{payouts.total4_17 - 1}/{payouts.total5_16 - 1}/{payouts.total6_15 - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "ผลรวม 7/14 · 8/13 · 9–12" : "Totals 7/14 · 8/13 · 9–12"}</span><span className="font-mono text-white">{payouts.total7_14 - 1}/{payouts.total8_13 - 1}/{payouts.total9_12 - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "ตองใดก็ได้ / เฉพาะตอง" : "Any / specific triple"}</span><span className="font-mono text-white">{payouts.anyTriple - 1}/{payouts.triple - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "คู่เหมือน / คอมโบ" : "Double / combo"}</span><span className="font-mono text-white">{payouts.double - 1}/{payouts.combo - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "เลขเดี่ยว 1/2/3 ลูก" : "Single 1/2/3 hits"}</span><span className="font-mono text-white">{payouts.single1}/{payouts.single2}/{payouts.single3}x</span></div>
              </div>
            </div>
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row) => {
              const d = row.detail as { dice?: number[]; sum?: number; net?: number } | null;
              const net = Number(d?.net ?? Number(row.payout_value) - Number(row.stake_value));
              return `${d?.dice?.join("-") ?? "–"} · ${d?.sum ?? "–"} · ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))}`;
            }}
          />
        </>
      }
      mobileBar={
        <MobilePlayBar
          result={banner}
          label={removeMode ? (th ? "แตะช่องเพื่อถอนชิป" : "Tap a spot to remove") : th ? "เดิมพันรวม" : "Total stake"}
          value={`${fmt(total)} · ${fmt(activeChip)}`}
          actionLabel={rolling ? (th ? "กำลังทอย…" : "Rolling…") : result !== null && total > 0 ? (th ? "ทอยอีกครั้ง" : "Roll again") : th ? "ทอยลูกเต๋า" : "Roll dice"}
          onAction={play}
          disabled={!canPlay}
          loading={rolling}
          secondary={
            <>
              <MobileBarButton
                label={th ? "ค้างเดิมพันไว้หลังจบรอบ" : "Keep bets for the next round"}
                active={keepBets}
                onClick={() => setKeepBets((value) => !value)}
                disabled={rolling}
              >
                {keepBets ? (th ? "✓ ค้าง" : "✓ Hold") : (th ? "□ ค้าง" : "□ Hold")}
              </MobileBarButton>
              <MobileBarButton
                label={th ? "สลับโหมดถอนชิป" : "Toggle remove mode"}
                active={removeMode}
                onClick={() => setRemoveMode((value) => !value)}
                disabled={rolling}
              >
                {removeMode ? "＋" : "−"}
              </MobileBarButton>
            </>
          }
        />
      }
    />
  );
}
