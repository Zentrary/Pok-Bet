"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ArrowDown, ArrowUp, Dices, Sparkles, Trash2, Undo2 } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobileBarButton, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { DiceFace } from "@/components/dice-face";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { casinoChips } from "@/lib/casino-chips";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import {
  diceSum,
  outcomeForSum,
  settleUpDown,
  UPDOWN_STAKE_UNIT,
  type SettledUpDownBet,
  type UpDownBet,
  type UpDownBetType,
  type UpDownOutcome,
  type UpDownPayouts,
} from "@/lib/updown";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

const CHIPS = [10, 50, 100, 250, 500, 1000];
const FINE_CHIPS = [1, 5, 10, 25, 50, 100, 250, 500];
const EMPTY_BETS: Record<UpDownBetType, number> = { down: 0, seven: 0, up: 0 };

type BetLogEntry = { type: UpDownBetType; amount: number };

type UpDownPayload = {
  dice: number[];
  sum: number;
  outcome: UpDownOutcome;
  bets: SettledUpDownBet[];
  payout_points: number;
  balance?: number;
};

const SPOTS: { type: UpDownBetType; icon: typeof ArrowDown; range: string; className: string; ring: string }[] = [
  {
    type: "down",
    icon: ArrowDown,
    range: "2–6",
    className: "border-sky-300/35 bg-sky-500/10 hover:border-sky-200/70",
    ring: "ring-sky-300",
  },
  {
    type: "seven",
    icon: Sparkles,
    range: "7",
    className: "border-gold/40 bg-gold/10 hover:border-gold",
    ring: "ring-gold",
  },
  {
    type: "up",
    icon: ArrowUp,
    range: "8–12",
    className: "border-rose-300/35 bg-rose-500/10 hover:border-rose-200/70",
    ring: "ring-rose-300",
  },
];

export function UpDownGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("updown", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [chip, setChip] = useState(50);
  const [bets, setBets] = useState<Record<UpDownBetType, number>>(EMPTY_BETS);
  const [betLog, setBetLog] = useState<BetLogEntry[]>([]);
  const [rolling, setRolling] = useState(false);
  const [removeMode, setRemoveMode] = useState(false);
  const [keepBets, setKeepBets] = useState(false);
  const [dice, setDice] = useState([3, 4]);
  const [result, setResult] = useState<UpDownOutcome | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const lockRef = useRef(false);
  const operationKey = useRef<string | null>(null);
  const rollTimer = useRef<number | null>(null);
  const rollInterval = useRef<number | null>(null);

  useEffect(() => () => {
    if (rollTimer.current) window.clearTimeout(rollTimer.current);
    if (rollInterval.current) window.clearInterval(rollInterval.current);
  }, []);

  const total = useMemo(() => bets.down + bets.seven + bets.up, [bets]);
  const balance = demo ? demoWallet.balance : wallet;
  const maxStake = config.updown_max_stake;
  const minStake = config.updown_min_stake;
  // The classic 10-point unit only applies when the configured minimum is aligned to it.
  // A custom floor such as 1 or 15 keeps every whole-point stake legal (and is mirrored in SQL).
  const stakeUnit = minStake >= UPDOWN_STAKE_UNIT && minStake % UPDOWN_STAKE_UNIT === 0 ? UPDOWN_STAKE_UNIT : 1;
  const chips = useMemo(() => casinoChips(minStake, maxStake, CHIPS, FINE_CHIPS), [minStake, maxStake]);
  const activeChip = chips.includes(chip) ? chip : chips[0];
  const payouts = useMemo<UpDownPayouts>(() => ({
    down: config.updown_down_payout,
    seven: config.updown_seven_payout,
    up: config.updown_up_payout,
  }), [config.updown_down_payout, config.updown_seven_payout, config.updown_up_payout]);
  const canPlay =
    config.updown_enabled &&
    !configLoading &&
    !rolling &&
    total >= minStake &&
    total <= maxStake &&
    total % stakeUnit === 0 &&
    (demo ? total <= demoWallet.balance : Boolean(profile) && (wallet === null || total <= wallet));

  const outcomeName = (outcome: UpDownOutcome) =>
    outcome === "down"
      ? th ? "ต่ำกว่า 7" : "Down"
      : outcome === "up"
        ? th ? "สูงกว่า 7" : "Up"
        : th ? "เซเว่น" : "Seven";

  const addBet = (type: UpDownBetType) => {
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
    setBets((prev) => ({ ...prev, [type]: prev[type] + activeChip }));
    setBetLog((prev) => [...prev, { type, amount: activeChip }]);
  };

  const placeOrRemove = (type: UpDownBetType) => {
    if (removeMode) removeBet(type);
    else addBet(type);
  };

  const removeBet = (type: UpDownBetType) => {
    if (rolling) return;
    const index = betLog.map((entry) => entry.type).lastIndexOf(type);
    if (index < 0) return;
    const entry = betLog[index];
    setBetLog((prev) => [...prev.slice(0, index), ...prev.slice(index + 1)]);
    setBets((prev) => ({ ...prev, [type]: Math.max(0, prev[type] - entry.amount) }));
  };

  const undo = () => {
    if (rolling) return;
    const last = betLog[betLog.length - 1];
    if (!last) return;
    setBetLog((prev) => prev.slice(0, -1));
    setBets((prev) => ({ ...prev, [last.type]: Math.max(0, prev[last.type] - last.amount) }));
  };

  const clearBets = () => {
    if (rolling) return;
    setBets(EMPTY_BETS);
    setBetLog([]);
  };

  const buildBetList = (): UpDownBet[] =>
    (Object.entries(bets) as [UpDownBetType, number][])
      .filter(([, points]) => points > 0)
      .map(([type, points]) => ({ type, points }));

  const finishRoll = (
    finalDice: number[],
    stakeValue: number,
    payout: number,
    balanceAfter: number | undefined,
    settled: SettledUpDownBet[],
    demoRound: boolean,
    soundDelay: number,
  ) => {
    const sum = diceSum(finalDice);
    const outcome = outcomeForSum(sum);
    const net = payout - stakeValue;
    const won = net > 0;
    setDice(finalDice);
    setResult(outcome);
    setRolling(false);
    lockRef.current = false;
    setBanner({
      won,
      text: `${sum} · ${outcomeName(outcome)}`,
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    sfx.land(won, soundDelay);
    if (!keepBets) {
      setBets(EMPTY_BETS);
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
            detail: { dice: finalDice, sum, outcome, bets: settled },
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
    settled: SettledUpDownBet[],
    demoRound: boolean,
  ) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 200 : 1550;
    sfx.dice();
    if (rollInterval.current) window.clearInterval(rollInterval.current);
    if (!reduced) {
      rollInterval.current = window.setInterval(() => {
        setDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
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
      const demoDice = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      const settled = settleUpDown(betList, demoDice, payouts);
      rollTo(demoDice, stakeValue, settled.payout, undefined, settled.settled, true);
      return;
    }

    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_updown_play", {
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
    const payload = data as UpDownPayload;
    rollTo(
      payload.dice.map(Number),
      stakeValue,
      Number(payload.payout_points),
      payload.balance,
      payload.bets ?? [],
      false,
    );
  };

  const history = demo ? demoRounds : realHistory;
  const shownSum = result ? diceSum(dice) : null;

  return (
    <ArcadeLayout
      title={th ? "เซเว่น อัป–ดาวน์" : "7 Up 7 Down"}
      sub={th ? "ลูกเต๋า 2 ลูก · ทายต่ำกว่า 7 เซเว่น หรือสูงกว่า 7" : "Two dice · call down, seven or up"}
      stage={
        <div className="relative flex min-h-[32rem] flex-col items-center justify-center overflow-hidden px-4 py-8 sm:px-8">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 28%, #38bdf814, transparent 55%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center gap-4 sm:gap-6">
            {dice.map((value, index) => (
              <DiceFace key={index} value={value} rolling={rolling} className="h-24 w-24 sm:h-28 sm:w-28" />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-2 text-sm font-semibold text-white/60">
            <Dices className="h-4 w-4 text-sky-300" />
            {shownSum === null ? (
              th ? "เลือกชิปแล้ววางเดิมพัน" : "Pick a chip and place your bets"
            ) : (
              <span>
                {th ? "ผลรวม" : "Total"} <span className="font-mono text-lg font-black text-white">{shownSum}</span>
              </span>
            )}
          </div>

          <div className="mt-6 grid w-full max-w-2xl grid-cols-3 gap-2 sm:gap-3">
            {SPOTS.map((spot) => {
              const Icon = spot.icon;
              const amount = bets[spot.type];
              const active = result === spot.type && !rolling;
              return (
                <button
                  key={spot.type}
                  type="button"
                  disabled={rolling}
                  onClick={() => placeOrRemove(spot.type)}
                  onContextMenu={(event: MouseEvent) => {
                    event.preventDefault();
                    removeBet(spot.type);
                  }}
                  className={cn(
                    "relative flex min-h-28 flex-col items-center justify-center rounded-2xl border px-2 py-3 text-center transition disabled:cursor-not-allowed disabled:opacity-60",
                    spot.className,
                    removeMode && "ring-1 ring-rose-400/45",
                    active && `ring-2 ${spot.ring} shadow-[0_0_28px_-8px_rgba(255,255,255,0.55)]`,
                  )}
                >
                  <Icon className="h-5 w-5 text-white/80" />
                  <span className="mt-1 font-display text-sm font-black uppercase tracking-wide text-white sm:text-base">
                    {spot.type === "down" ? (th ? "ต่ำ" : "Down") : spot.type === "up" ? (th ? "สูง" : "Up") : th ? "เซเว่น" : "Seven"}
                  </span>
                  <span className="font-mono text-lg font-black text-white">{spot.range}</span>
                  <span className="mt-0.5 font-mono text-[11px] font-bold text-gold">
                    {fmt(payouts[spot.type])}×
                  </span>
                  {amount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 z-10 min-w-6 rounded-full border border-[#1a1405] bg-gradient-to-b from-[#ffe39a] to-[#f5c24b] px-1.5 py-0.5 text-center font-mono text-[10px] font-black leading-none text-[#1a1405] shadow-[0_3px_10px_rgba(0,0,0,0.45)]">
                      {fmt(amount)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-center text-[11px] text-white/40">
            {th ? "แตะเพื่อวางชิป · คลิกขวาเพื่อถอนชิปช่องนั้น" : "Tap to place a chip · right-click a spot to remove it"}
          </p>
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
                {th
                  ? `ต่ำสุด ${fmt(minStake)} · สูงสุด ${fmt(maxStake)} · หน่วยละ ${stakeUnit}`
                  : `Min ${fmt(minStake)} · Max ${fmt(maxStake)} · ${stakeUnit}-point units`}
              </div>
            </div>

            <Button variant="gold" size="lg" onClick={play} loading={rolling} disabled={!canPlay}>
              {rolling ? (th ? "กำลังทอย…" : "Rolling…") : th ? "ทอยลูกเต๋า" : "Roll dice"}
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
                {th ? "กติกาและอัตราจ่าย" : "Rules & paytable"}
              </div>
              <div className="space-y-1 text-[10px] text-white/55">
                <div className="flex justify-between gap-2"><span>{th ? "ต่ำ 2–6 · 15/36" : "Down 2–6 · 15/36"}</span><span className="font-mono text-white">{fmt(payouts.down)}×</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "เซเว่น 7 · 6/36" : "Seven 7 · 6/36"}</span><span className="font-mono text-white">{fmt(payouts.seven)}×</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "สูง 8–12 · 15/36" : "Up 8–12 · 15/36"}</span><span className="font-mono text-white">{fmt(payouts.up)}×</span></div>
              </div>
              <p className="mt-2 text-[9px] leading-relaxed text-white/35">
                {th
                  ? "ตัวคูณคือยอดคืนรวมเงินเดิมพัน · แพ้เมื่อผลไม่อยู่ในช่วงที่เลือก"
                  : "Multipliers are total returns including stake · outside your chosen range loses."}
              </p>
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
