"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { CircleDot, Trash2, Undo2 } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobileBarButton, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { casinoChips } from "@/lib/casino-chips";
import { numberColor, parseBetKey, settleRoulette, WHEEL_ORDER, type RouletteBet, type SettledRouletteBet } from "@/lib/roulette";
import { sfx } from "@/lib/sound";
import { ROULETTE_EASE, spinTicker } from "@/lib/wheel-audio";
import { supabase } from "@/lib/supabase";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

const CHIPS = [10, 25, 50, 100, 250, 500];
const FINE_CHIPS = [1, 5, 10, 25, 50, 100, 250, 500];
const SEGMENT = 360 / WHEEL_ORDER.length;

type BetMap = Record<string, number>;
type BetLogEntry = { key: string; amount: number };

type RoulettePayload = {
  result: number;
  color: "green" | "red" | "black";
  bets: SettledRouletteBet[];
  payout_points: number;
  balance?: number;
};

function wedgePath(cx: number, cy: number, r: number, a0: number, a1: number) {
  const point = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return `${(cx + r * Math.cos(rad)).toFixed(2)},${(cy + r * Math.sin(rad)).toFixed(2)}`;
  };
  return `M ${cx},${cy} L ${point(a0)} A ${r},${r} 0 0 1 ${point(a1)} Z`;
}

function RouletteWheel({ rotation, durationMs }: { rotation: number; durationMs: number }) {
  return (
    <div className="relative">
      <div className="absolute left-1/2 top-[-8px] z-20 -translate-x-1/2">
        <div className="h-0 w-0 border-x-[10px] border-t-[17px] border-x-transparent border-t-gold drop-shadow-[0_2px_6px_rgba(245,194,75,0.6)]" />
      </div>
      <svg viewBox="0 0 320 320" className="h-64 w-64 drop-shadow-[0_18px_45px_rgba(0,0,0,0.45)] sm:h-80 sm:w-80" role="img" aria-label="Roulette wheel">
        <circle cx="160" cy="160" r="158" fill="#17130c" />
        <circle cx="160" cy="160" r="153" fill="none" stroke="#f5c24b55" strokeWidth="2" />
        <g
          style={{
            transform: `rotate(${rotation}deg)`,
            transformOrigin: "160px 160px",
            transition: durationMs > 0 ? `transform ${durationMs}ms cubic-bezier(0.12, 0.72, 0.06, 1)` : undefined,
          }}
        >
          {WHEEL_ORDER.map((n, i) => {
            const color = numberColor(n);
            const mid = (i + 0.5) * SEGMENT;
            const rad = ((mid - 90) * Math.PI) / 180;
            // Round SVG coordinates like the wedge paths: tiny engine differences in
            // sin/cos otherwise produce different server and browser markup.
            const lx = (160 + 116 * Math.cos(rad)).toFixed(2);
            const ly = (160 + 116 * Math.sin(rad)).toFixed(2);
            return (
              <g key={n}>
                <path
                  d={wedgePath(160, 160, 148, i * SEGMENT, (i + 1) * SEGMENT)}
                  fill={color === "red" ? "#b82f3c" : color === "black" ? "#171b27" : "#15935c"}
                  stroke="#0a0c12"
                  strokeWidth="1"
                />
                <text
                  x={lx}
                  y={ly}
                  fill="#fff"
                  fontSize={n === 0 ? 13 : 11}
                  fontWeight="800"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${mid} ${lx} ${ly})`}
                  style={{ fontFamily: "var(--font-mono, monospace)" }}
                >
                  {n}
                </text>
              </g>
            );
          })}
          <circle cx="160" cy="160" r="66" fill="#12100b" stroke="#f5c24b44" strokeWidth="2" />
          <circle cx="160" cy="160" r="52" fill="#1d1810" stroke="#f5c24b22" strokeWidth="1" />
        </g>
        <circle cx="160" cy="160" r="10" fill="#f5c24b" />
        <circle cx="160" cy="160" r="4" fill="#fff3c4" />
      </svg>
    </div>
  );
}

function BetSpot({
  label,
  amount,
  onClick,
  onContextMenu,
  disabled,
  className,
  labelClassName,
}: {
  label: string;
  amount: number;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  disabled?: boolean;
  className?: string;
  labelClassName?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "relative flex min-h-10 items-center justify-center rounded-lg border border-white/12 px-1.5 py-2 text-center text-xs font-bold transition hover:border-gold/60 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      <span className={labelClassName}>{label}</span>
      {amount > 0 && (
        <span className="absolute -right-1 -top-1.5 z-10 min-w-5 rounded-full border border-[#1a1405] bg-gradient-to-b from-[#ffe39a] to-[#f5c24b] px-1 py-0.5 text-center font-mono text-[9px] font-black leading-none text-[#1a1405] shadow-[0_3px_10px_rgba(0,0,0,0.45)]">
          {fmt(amount)}
        </span>
      )}
    </button>
  );
}

export function RouletteGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("roulette", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [chip, setChip] = useState(25);
  const [bets, setBets] = useState<BetMap>({});
  const [betLog, setBetLog] = useState<BetLogEntry[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [removeMode, setRemoveMode] = useState(false);
  const [keepBets, setKeepBets] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinMs, setSpinMs] = useState(0);
  const [result, setResult] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const lockRef = useRef(false);
  const operationKey = useRef<string | null>(null);
  const settleTimer = useRef<number | null>(null);
  const resultSoundTimer = useRef<number | null>(null);
  const spinAudioStop = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
    spinAudioStop.current?.();
  }, []);

  const total = useMemo(() => Object.values(bets).reduce((sum, n) => sum + n, 0), [bets]);
  const balance = demo ? demoWallet.balance : wallet;
  const maxStake = config.roulette_max_stake;
  const minStake = config.roulette_min_stake;
  const payouts = useMemo(
    () => ({
      straight: config.roulette_straight_payout,
      dozen: config.roulette_dozen_payout,
      even: config.roulette_even_payout,
    }),
    [config.roulette_straight_payout, config.roulette_dozen_payout, config.roulette_even_payout],
  );
  const canPlay =
    config.roulette_enabled &&
    !configLoading &&
    !spinning &&
    total >= minStake &&
    total <= maxStake &&
    (demo ? total <= demoWallet.balance : Boolean(profile) && (wallet === null || total <= wallet));
  const chips = useMemo(() => casinoChips(minStake, maxStake, CHIPS, FINE_CHIPS), [minStake, maxStake]);
  const activeChip = chips.includes(chip) ? chip : chips[0];

  const colorName = (color: string) =>
    color === "green" ? (th ? "เขียว" : "Green") : color === "red" ? (th ? "แดง" : "Red") : th ? "ดำ" : "Black";

  const addBet = (key: string) => {
    if (spinning) return;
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
    if (spinning) return;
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
    if (spinning) return;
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
    if (spinning) return;
    setBets({});
    setBetLog([]);
  };

  const buildBetList = (): RouletteBet[] =>
    Object.entries(bets)
      .filter(([, points]) => points > 0)
      .map(([key, points]) => ({ ...parseBetKey(key), points }));

  const finishSpin = (
    res: number,
    stakeValue: number,
    payout: number,
    balanceAfter: number | undefined,
    settled: SettledRouletteBet[],
    demoRound: boolean,
  ) => {
    const color = numberColor(res);
    const net = payout - stakeValue;
    const won = net > 0;
    setResult(res);
    setSpinning(false);
    lockRef.current = false;
    setBanner({
      won,
      text: `${res} · ${colorName(color)}`,
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    // The wheel has already stopped (wheelStop); the result jingle follows the visible landing.
    if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
    resultSoundTimer.current = window.setTimeout(() => {
      if (won) sfx.land(true);
      else sfx.land(false);
    }, 130);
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
            detail: { result: res, color, bets: settled },
          } as RoundRow,
          ...rows,
        ].slice(0, 8),
      );
    } else {
      if (typeof balanceAfter === "number") setWallet(balanceAfter);
      void reloadHistory();
    }
  };

  const spinTo = (
    res: number,
    stakeValue: number,
    payout: number,
    balanceAfter: number | undefined,
    settled: SettledRouletteBet[],
    demoRound: boolean,
  ) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 350 : 5000;
    const turns = reduced ? 1 : 5;
    const index = WHEEL_ORDER.indexOf(res as (typeof WHEEL_ORDER)[number]);
    const jitter = reduced ? 0 : (Math.random() - 0.5) * SEGMENT * 0.45;
    const desired = ((-(index + 0.5) * SEGMENT + jitter) % 360 + 360) % 360;
    const startRotation = rotation;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const delta = ((desired - currentMod) % 360 + 360) % 360;
    const total = 360 * turns + delta;
    setSpinMs(duration);
    setRotation(startRotation + total);

    // Ticks are derived from the same easing curve and segment geometry as the visible wheel.
    spinAudioStop.current?.();
    spinAudioStop.current = spinTicker({
      durationMs: duration,
      positionAt: (t) => (startRotation + total * ROULETTE_EASE(t)) / SEGMENT,
      onTick: () => sfx.spinTick(),
      onStop: () => sfx.wheelStop(),
      ticks: !reduced,
    });
    sfx.spinStart();

    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(
      () => finishSpin(res, stakeValue, payout, balanceAfter, settled, demoRound),
      duration,
    );
  };

  const play = async () => {
    if (!canPlay || lockRef.current) return;
    lockRef.current = true;
    setBanner(null);
    setResult(null);
    setSpinning(true);
    sfx.bet();

    const betList = buildBetList();
    const stakeValue = total;

    if (demo) {
      demoWallet.spend(stakeValue);
      const demoResult = Math.floor(Math.random() * 37);
      const settled = settleRoulette(betList, demoResult, payouts);
      spinTo(demoResult, stakeValue, settled.payout, undefined, settled.settled, true);
      return;
    }

    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_roulette_spin", {
      p_bets: betList,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setSpinning(false);
      lockRef.current = false;
      operationKey.current = null;
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as RoulettePayload;
    spinTo(
      Number(payload.result),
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

  const numberButton = (n: number) => {
    const key = `straight:${n}`;
    const color = numberColor(n);
    return (
      <BetSpot
        key={key}
        label={String(n)}
        amount={bets[key] ?? 0}
        disabled={spinning}
        onClick={() => placeOrRemove(key)}
        onContextMenu={(e) => {
          e.preventDefault();
          removeBet(key);
        }}
        className={cn(
          "min-h-11 font-mono text-sm",
          removeMode && "ring-1 ring-rose-400/45",
          color === "red" && "bg-[#a82b38]/80 text-white",
          color === "black" && "bg-[#1b2130]/90 text-white",
          color === "green" && "bg-[#138455]/85 text-white",
        )}
      />
    );
  };

  const outside = (key: string, label: string, className?: string) => (
    <BetSpot
      key={key}
      label={label}
      amount={bets[key] ?? 0}
      disabled={spinning}
      onClick={() => placeOrRemove(key)}
      onContextMenu={(e) => {
        e.preventDefault();
        removeBet(key);
      }}
      className={cn(className, removeMode && "ring-1 ring-rose-400/45")}
      labelClassName="text-[11px]"
    />
  );

  const history = demo ? demoRounds : realHistory;

  return (
    <ArcadeLayout
      title={th ? "รูเล็ตยุโรป" : "European Roulette"}
      sub={th ? "ศูนย์เดียว 0–36 · วางชิปได้หลายช่อง · ผลออกบนเซิร์ฟเวอร์" : "Single zero, 0–36 · multi-bet board · server-drawn result"}
      stickyStage
      stage={
        <div className="relative flex min-h-[30rem] flex-col items-center justify-center overflow-hidden px-4 py-8 sm:px-8">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 35%, #f5c24b14, transparent 58%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <RouletteWheel rotation={rotation} durationMs={spinning ? spinMs : 0} />
          <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-white/60">
            <CircleDot className="h-4 w-4 text-gold" />
            {result === null ? (
              th ? "เลือกชิปแล้ววางบนตาราง" : "Pick a chip and place it on the table"
            ) : (
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 font-mono text-sm font-black text-white",
                    numberColor(result) === "red" && "bg-[#b82f3c]",
                    numberColor(result) === "black" && "bg-[#1b2130] ring-1 ring-white/20",
                    numberColor(result) === "green" && "bg-[#15935c]",
                  )}
                >
                  {result}
                </span>
                {colorName(numberColor(result))}
              </span>
            )}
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
                    disabled={spinning}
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

            <Button variant="gold" size="lg" onClick={play} loading={spinning} disabled={!canPlay}>
              {spinning ? (th ? "กำลังหมุน…" : "Spinning…") : th ? "หมุนรูเล็ต" : "Spin roulette"}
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
              <Button variant="ghost" size="sm" onClick={undo} disabled={spinning || betLog.length === 0}>
                <Undo2 className="h-3.5 w-3.5" /> {th ? "ย้อนกลับ" : "Undo"}
              </Button>
              <Button
                variant={removeMode ? "danger" : "ghost"}
                size="sm"
                aria-pressed={removeMode}
                onClick={() => setRemoveMode((value) => !value)}
                disabled={spinning}
              >
                {th ? "ถอนชิป" : "Remove"}
              </Button>
              <Button variant="ghost" size="sm" onClick={clearBets} disabled={spinning || total === 0}>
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
                disabled={spinning}
                className="h-4 w-4 accent-amber-400"
              />
              <span>{th ? "ค้างเดิมพันไว้หลังจบรอบ" : "Keep bets for the next round"}</span>
            </label>

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "ตารางการจ่าย" : "Paytable"}
              </div>
              <div className="space-y-1 text-[11px] text-white/55">
                <div className="flex justify-between"><span>{th ? "เลขเดี่ยว" : "Straight up"}</span><span className="font-mono text-white">{payouts.straight - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "โหล / คอลัมน์" : "Dozen / column"}</span><span className="font-mono text-white">{payouts.dozen - 1}:1</span></div>
                <div className="flex justify-between"><span>{th ? "แดง-ดำ / คู่-คี่ / 1–18 / 19–36" : "Even-money bets"}</span><span className="font-mono text-white">{payouts.even - 1}:1</span></div>
              </div>
            </div>
          </Card>

          <Card className="p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "วางเดิมพัน" : "Place bets"}
              </span>
              <span className="text-[10px] text-white/30">{th ? "คลิกขวาลบชิป" : "Right-click removes"}</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <BetSpot
                label="0"
                amount={bets["straight:0"] ?? 0}
                disabled={spinning}
                onClick={() => addBet("straight:0")}
                onContextMenu={(e) => {
                  e.preventDefault();
                  removeBet("straight:0");
                }}
                className="col-span-3 min-h-10 bg-[#138455]/85 font-mono text-sm"
              />
              {Array.from({ length: 36 }, (_, i) => numberButton(i + 1))}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {outside("red", th ? "แดง" : "Red", "bg-[#a82b38]/80 text-white")}
              {outside("black", th ? "ดำ" : "Black", "bg-[#1b2130]/90 text-white")}
              {outside("odd", th ? "คี่" : "Odd")}
              {outside("even", th ? "คู่" : "Even")}
              {outside("low", "1–18")}
              {outside("high", "19–36")}
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {outside("dozen1", th ? "โหล 1" : "1st 12")}
              {outside("dozen2", th ? "โหล 2" : "2nd 12")}
              {outside("dozen3", th ? "โหล 3" : "3rd 12")}
              {outside("column1", th ? "คอลัมน์ 1" : "Column 1")}
              {outside("column2", th ? "คอลัมน์ 2" : "Column 2")}
              {outside("column3", th ? "คอลัมน์ 3" : "Column 3")}
            </div>
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row) => {
              const d = row.detail as { result?: number; color?: string; net?: number } | null;
              const net = Number(d?.net ?? Number(row.payout_value) - Number(row.stake_value));
              return `${d?.result ?? "–"} ${d?.color ?? ""} · ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))}`;
            }}
          />
        </>
      }
      mobileBar={
        <MobilePlayBar
          result={banner}
          label={removeMode ? (th ? "แตะช่องเพื่อถอนชิป" : "Tap a spot to remove") : th ? "เดิมพันรวม" : "Total stake"}
          value={`${fmt(total)} · ${fmt(activeChip)}`}
          actionLabel={spinning ? (th ? "กำลังหมุน…" : "Spinning…") : result !== null && total > 0 ? (th ? "หมุนอีกครั้ง" : "Spin again") : th ? "หมุนรูเล็ต" : "Spin roulette"}
          onAction={play}
          disabled={!canPlay}
          loading={spinning}
          secondary={
            <>
              <MobileBarButton
                label={th ? "ค้างเดิมพันไว้หลังจบรอบ" : "Keep bets for the next round"}
                active={keepBets}
                onClick={() => setKeepBets((value) => !value)}
                disabled={spinning}
              >
                {keepBets ? (th ? "✓ ค้าง" : "✓ Hold") : (th ? "□ ค้าง" : "□ Hold")}
              </MobileBarButton>
              <MobileBarButton
                label={th ? "สลับโหมดถอนชิป" : "Toggle remove mode"}
                active={removeMode}
                onClick={() => setRemoveMode((value) => !value)}
                disabled={spinning}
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
