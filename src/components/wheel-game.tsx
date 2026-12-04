"use client";

import { useEffect, useRef, useState } from "react";
import { Disc3 } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";
import { spinTicker, WHEEL_EASE } from "@/lib/wheel-audio";

/**
 * Wheel (Round 52): 15 segments — odd red ×2, even black ×2, segment 15 green ×14 —
 * exactly the server's tcg_wheel_play. Call a colour, watch the wheel carry the
 * drawn segment under the pin. (7/15 + 7/15 + 1/15 with those payouts is a
 * 93.3% return by construction; there is no separate edge knob.)
 */

type Color = "red" | "black" | "green";

const SEGMENTS = 15;
const SEG_DEG = 360 / SEGMENTS;

function segColor(seg: number): Color {
  if (seg === 15) return "green";
  return seg % 2 === 1 ? "red" : "black";
}

const FILL: Record<Color, string> = { red: "#c2333f", black: "#232838", green: "#1d9e62" };
const TEXT_ON: Record<Color, string> = { red: "#ffd9dc", black: "#9aa3b8", green: "#d2ffe6" };

function wedgePath(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return `${(cx + r * Math.cos(rad)).toFixed(2)},${(cy + r * Math.sin(rad)).toFixed(2)}`;
  };
  return `M ${cx},${cy} L ${p(a0)} A ${r},${r} 0 0 1 ${p(a1)} Z`;
}

export function WheelGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("wheel", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [color, setColor] = useState<Color>("red");
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [landed, setLanded] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const operationKey = useRef<string | null>(null);
  const spinAudioStop = useRef<(() => void) | null>(null);
  const resultTimer = useRef<number | null>(null);
  const resultSoundTimer = useRef<number | null>(null);

  useEffect(() => () => {
    spinAudioStop.current?.();
    if (resultTimer.current) window.clearTimeout(resultTimer.current);
    if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
  }, []);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.wheel_max_stake || 10000);
  const balance = demo ? demoWallet.balance : wallet;
  const canPlay =
    config.wheel_enabled &&
    !configLoading &&
    !spinning &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const settle = (seg: number, stakeValue: number) => {
    const hit = segColor(seg);
    const won = hit === color;
    const mult = hit === "green" ? 14 : 2;
    const payout = won ? Math.floor(stakeValue * mult) : 0;
    return { hit, won, mult, payout };
  };

  const spinTo = (seg: number, stakeValue: number, payoutKnown: number | null, balanceAfter?: number) => {
    const duration = 4300;
    const jitter = (Math.random() * 14 - 7); // stay well inside the wedge
    const desiredMod = ((-(seg - 0.5) * SEG_DEG + jitter) % 360 + 360) % 360;
    const startRotation = rotation;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const delta = ((desiredMod - currentMod) % 360 + 360) % 360;
    const total = 360 * 5 + delta;
    setRotation(startRotation + total);

    // The visual transition uses WHEEL_EASE; derive each notch from that same
    // curve so the click happens when a wedge actually crosses the pin.
    spinAudioStop.current?.();
    spinAudioStop.current = spinTicker({
      durationMs: duration,
      positionAt: (t) => (startRotation + total * WHEEL_EASE(t)) / SEG_DEG,
      onTick: () => sfx.spinTick(),
      onStop: () => sfx.wheelStop(),
    });
    sfx.spinStart();

    if (resultTimer.current) window.clearTimeout(resultTimer.current);
    resultTimer.current = window.setTimeout(() => {
      setSpinning(false);
      setLanded(seg);
      const { hit, won, payout } = settle(seg, stakeValue);
      const finalPayout = payoutKnown ?? payout;
      const colorName = hit === "green" ? (th ? "เขียว" : "Green") : hit === "red" ? (th ? "แดง" : "Red") : th ? "ดำ" : "Black";
      if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
      resultSoundTimer.current = window.setTimeout(() => sfx.land(won), 130);
      if (won) {
        setBanner({ won: true, text: `${colorName} ×${hit === "green" ? 14 : 2}`, sub: `+${fmt(finalPayout)} ${th ? "พอยต์" : "points"}` });
      } else {
        setBanner({ won: false, text: colorName, sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}` });
      }
      if (demo) {
        if (finalPayout > 0) demoWallet.gain(finalPayout);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won,
              stake_value: stakeValue,
              payout_value: finalPayout,
              detail: { segment: seg, color: hit, choice: color },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof balanceAfter === "number") setWallet(balanceAfter);
        void reloadHistory();
      }
    }, duration);
  };

  const play = async () => {
    if (!canPlay) return;
    setBanner(null);
    setLanded(null);
    setSpinning(true);
    sfx.bet();
    if (demo) {
      demoWallet.spend(points);
      const seg = 1 + Math.floor(Math.random() * SEGMENTS);
      const { won, payout } = settle(seg, points);
      spinTo(seg, points, payout);
      void won;
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_wheel_play", {
      p_points: points,
      p_color: color,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setSpinning(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as { segment: number; payout_points: number; balance?: number };
    // The balance lands with the result, not with the tap: applying it while the
    // wheel is still spinning gives the outcome away early.
    spinTo(Number(payload.segment), points, Number(payload.payout_points), payload.balance);
  };

  const colorOptions: { value: Color; label: string; mult: number; chance: string }[] = [
    { value: "red", label: th ? "แดง" : "Red", mult: 2, chance: "46.7%" },
    { value: "black", label: th ? "ดำ" : "Black", mult: 2, chance: "46.7%" },
    { value: "green", label: th ? "เขียว" : "Green", mult: 14, chance: "6.7%" },
  ];

  return (
    <ArcadeLayout
      title={th ? "วงล้อแรร์" : "Wheel"}
      sub={th ? "วงล้อ 15 ช่อง — แดง/ดำ จ่าย ×2 ช่องเขียวช่องเดียวจ่าย ×14" : "15 segments — red/black pay ×2, the one green pays ×14"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center justify-center overflow-hidden px-4 py-10">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 46%, #ec489914, transparent 58%)" }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="relative">
            {/* pin */}
            <div className="absolute left-1/2 top-[-10px] z-20 -translate-x-1/2">
              <div
                className="h-0 w-0 border-x-[11px] border-t-[18px] border-x-transparent border-t-gold drop-shadow-[0_2px_6px_rgba(245,194,75,0.6)]"
                style={spinning ? { animation: "wheel-pin 0.28s ease-in-out infinite alternate" } : undefined}
              />
            </div>
            <svg viewBox="0 0 320 320" className="h-72 w-72 sm:h-80 sm:w-80" role="img" aria-label="Wheel">
              <circle cx="160" cy="160" r="158" fill="#12141f" />
              <circle cx="160" cy="160" r="154" fill="none" stroke="#f5c24b33" strokeWidth="2" />
              <g
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transformOrigin: "160px 160px",
                  transition: spinning ? "transform 4.3s cubic-bezier(0.12, 0.75, 0.06, 1)" : undefined,
                }}
              >
                {Array.from({ length: SEGMENTS }, (_, i) => {
                  const seg = i + 1;
                  const c = segColor(seg);
                  const mid = (seg - 0.5) * SEG_DEG;
                  const rad = ((mid - 90) * Math.PI) / 180;
                  const lx = 160 + 118 * Math.cos(rad);
                  const ly = 160 + 118 * Math.sin(rad);
                  return (
                    <g key={seg}>
                      <path d={wedgePath(160, 160, 150, i * SEG_DEG, (i + 1) * SEG_DEG)} fill={FILL[c]} stroke="#0b0d14" strokeWidth="1.5" />
                      <text
                        x={lx}
                        y={ly}
                        fill={TEXT_ON[c]}
                        fontSize={c === "green" ? 17 : 14}
                        fontWeight="800"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        transform={`rotate(${mid} ${lx} ${ly})`}
                        style={{ fontFamily: "var(--font-mono, monospace)" }}
                      >
                        ×{c === "green" ? 14 : 2}
                      </text>
                      {landed === seg && (
                        <path d={wedgePath(160, 160, 150, i * SEG_DEG, (i + 1) * SEG_DEG)} fill="none" stroke="#ffffff" strokeWidth="3" opacity="0.85" />
                      )}
                    </g>
                  );
                })}
              </g>
              {/* hub */}
              <circle cx="160" cy="160" r="42" fill="#1a1408" stroke="#f5c24b55" strokeWidth="2" />
              <circle cx="160" cy="160" r="30" fill="#f5c24b" />
              <path d="M130 160a30 30 0 0 1 60 0z" fill="#d8404a" />
              <rect x="130" y="156" width="60" height="7" fill="#171225" />
              <circle cx="160" cy="160" r="10" fill="#171225" />
              <circle cx="160" cy="160" r="6" fill="#f4f1ea" />
            </svg>
            <style>{`@keyframes wheel-pin { from { transform: rotate(-9deg); } to { transform: rotate(9deg); } }`}</style>
          </div>

          <div className="mt-6 flex items-center gap-2 text-sm text-white/50">
            <Disc3 className={cn("h-4 w-4 text-pink-300", spinning && "animate-spin")} />
            {landed !== null && !spinning
              ? `${th ? "หยุดที่ช่อง" : "Landed on"} ${landed} · ${
                  segColor(landed) === "green" ? (th ? "เขียว" : "Green") : segColor(landed) === "red" ? (th ? "แดง" : "Red") : th ? "ดำ" : "Black"
                }`
              : th
                ? "เลือกสีแล้วกดหมุน"
                : "Pick a colour and spin"}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={spinning} />
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "แทงสี" : "Your colour"}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {colorOptions.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    disabled={spinning}
                    onClick={() => setColor(o.value)}
                    className={cn(
                      "rounded-xl border px-2 py-2 text-center transition",
                      color === o.value ? "border-white/50 bg-white/10" : "border-white/[0.08] bg-black/25 hover:bg-white/[0.06]",
                      spinning && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <span
                      className="mx-auto block h-3.5 w-3.5 rounded-full border border-white/25"
                      style={{ background: FILL[o.value] }}
                    />
                    <span className="mt-1 block text-xs font-bold text-white">{o.label}</span>
                    <span className="block font-mono text-[10px] text-white/45">
                      ×{o.mult} · {o.chance}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {spinning ? (th ? "กำลังหมุน…" : "Spinning…") : th ? "หมุนวงล้อ" : "Spin"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { segment?: number; color?: string } | null;
              const name = (c?: string) =>
                c === "green" ? (th ? "เขียว" : "Green") : c === "red" ? (th ? "แดง" : "Red") : c === "black" ? (th ? "ดำ" : "Black") : "";
              return d?.segment ? `${th ? "ช่อง" : "Seg"} ${d.segment} · ${name(d.color)}` : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
