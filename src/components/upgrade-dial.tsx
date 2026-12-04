"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Zap } from "lucide-react";
import { ResultBanner, type ResultMessage } from "@/components/result-banner";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";

/**
 * Spinning odds dial.
 *
 * The ring always reads as a full 100% circle: the success zone is a green arc spanning
 * exactly `chance` percent of it (64% chance = 64% of the circle, i.e. 230°), and the rest
 * of the ring is the losing zone. The needle is thrown around, decelerates over several
 * turns and rests inside the green arc on a win or in the red arc on a loss.
 *
 * The landing angle is derived from the server's roll, so the dial can never show a win
 * that the database did not record. When the parent clears `outcome` the dial returns to
 * its preview state (live odds, needle parked at 12 o'clock).
 */

const SIZE = 226;
const CENTER = SIZE / 2;
const TICKS = 72;
const RADIUS = CENTER - 15; // arc radius
const RING_WIDTH = 11;
const SPIN_MS = 4200;

export type DialOutcome = { success: boolean; chance: number; multiplier?: number; id: number } | null;

export function upgradeResultMessage(success: boolean, multiplier: number | null | undefined, th: boolean): ResultMessage {
  return {
    won: success,
    text: success ? (th ? "อัปเกรดสำเร็จ" : "Upgrade successful") : (th ? "อัปเกรดไม่สำเร็จ" : "Upgrade unsuccessful"),
    sub: success && multiplier ? `×${multiplier.toFixed(multiplier >= 10 ? 0 : 2)}` : undefined,
  };
}

/** Zone geometry for a percentage: 64% → 230.4° starting at 12 o'clock, clockwise. */
export function zoneGeometry(chance: number) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(chance) ? chance : 0));
  return { sweep: (pct / 100) * 360, pct };
}

function polar(angleDeg: number, radius: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: CENTER + Math.cos(rad) * radius, y: CENTER + Math.sin(rad) * radius };
}

function arcPath(fromDeg: number, toDeg: number, radius: number) {
  const start = polar(fromDeg, radius);
  const end = polar(toDeg, radius);
  const large = toDeg - fromDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function normalize(deg: number) {
  return ((deg % 360) + 360) % 360;
}

export function UpgradeDial({
  chance,
  spinning,
  outcome,
  value,
  onSettled,
  resetSignal = 0,
}: {
  chance: number;
  spinning: boolean;
  outcome: DialOutcome;
  value: React.ReactNode;
  onSettled?: () => void;
  /** Bump this to park the needle without touching the parent's result state. */
  resetSignal?: number;
}) {
  const { lang } = useI18n();
  const [angle, setAngle] = useState(0);
  const [phase, setPhase] = useState<"idle" | "spinning" | "settled">("idle");
  const [landed, setLanded] = useState<boolean | null>(null);
  // Multiplier of the round on screen, so the hub can read "x3.00" instead of a bare tick.
  const [landedMultiplier, setLandedMultiplier] = useState<number | null>(null);
  const raf = useRef<number | null>(null);
  const angleRef = useRef(0);
  // Id of the outcome that has already been animated. It is deliberately NOT cleared when the
  // needle parks: the parent keeps the last outcome around, and clearing it would make every
  // re-render (e.g. picking a different target card) trigger a brand new spin.
  const handled = useRef<number | null>(null);
  const spinningNow = useRef(false);
  const lastTick = useRef(0);
  const mounted = useRef(true);
  const park = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped on every spin so the needle gradient is re-created with the new colour.
  const [needleKey, setNeedleKey] = useState(0);

  const { sweep, pct } = zoneGeometry(chance);
  const zoneEnd = sweep;

  const stopAnimation = useCallback(() => {
    if (raf.current !== null) {
      cancelAnimationFrame(raf.current);
      raf.current = null;
    }
  }, []);

  const clearPark = useCallback(() => {
    if (park.current) {
      clearTimeout(park.current);
      park.current = null;
    }
  }, []);

  // Return the dial to its preview state: needle parked at 12 o'clock, live odds in the hub.
  const parkNeedle = useCallback(() => {
    angleRef.current = 0;
    setAngle(0);
    setPhase("idle");
    setLanded(null);
  }, []);

  const spin = useCallback(
    (success: boolean, multiplier?: number) => {
      setLandedMultiplier(multiplier ?? null);
      if (spinningNow.current) return;
      spinningNow.current = true;
      stopAnimation();
      setPhase("spinning");
      setLanded(null);
      // The needle points at 12 o'clock (0°). A win lands inside the green arc, biased a
      // little toward its middle; a loss lands in the red remainder.
      const jitter = (Math.random() - 0.5) * 0.6;
      const target = success
        ? normalize(sweep / 2 + jitter * sweep)
        : normalize(sweep + (360 - sweep) * (0.35 + Math.random() * 0.3));
      const from = angleRef.current;
      // A satisfying throw: always several turns, more on a long shot.
      const turns = 4 + Math.round((1 - sweep / 360) * 4);
      const delta = normalize(target - from) + 360 * turns;
      const start = performance.now();
      setNeedleKey((k) => k + 1);

      const frame = (now: number) => {
        const t = Math.min(1, (now - start) / SPIN_MS);
        // easeOutQuint: fast launch, long slow crawl into the zone
        const eased = 1 - Math.pow(1 - t, 5);
        const next = from + delta * eased;
        angleRef.current = next;
        setAngle(next);
        if (now - lastTick.current > Math.max(45, 240 * t * t)) {
          lastTick.current = now;
          sfx.tick();
        }
        if (t < 1) {
          raf.current = requestAnimationFrame(frame);
        } else {
          raf.current = null;
          spinningNow.current = false;
          if (!mounted.current) return;
          setPhase("settled");
          setLanded(success);
          if (success) sfx.land(true);
          else sfx.crack();
          onSettled?.();
          // The wheel is a round-by-round readout: park it shortly after the landing so the
          // next attempt starts clean instead of a permanent ✓ / ✕ sitting on the dial.
          clearPark();
          park.current = setTimeout(parkNeedle, 2600);
        }
      };
      raf.current = requestAnimationFrame(frame);
    },
    [clearPark, onSettled, parkNeedle, stopAnimation, sweep],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopAnimation();
      if (park.current) clearTimeout(park.current);
    };
  }, [stopAnimation]);

  // A *new* outcome kicks off a spin. Selecting cards, changing targets, opening a panel or
  // any other re-render must never start a spin — only a fresh outcome id may do that.
  useEffect(() => {
    if (!outcome) {
      clearPark();
      const parked = requestAnimationFrame(parkNeedle);
      return () => cancelAnimationFrame(parked);
    }
    if (handled.current === outcome.id) return;
    handled.current = outcome.id;
    spin(outcome.success, outcome.multiplier);
  }, [clearPark, outcome, parkNeedle, spin]);

  // External reset (e.g. "play again") parks the needle immediately.
  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    clearPark();
    stopAnimation();
    spinningNow.current = false;
    handled.current = null; // re-arm: the next attempt is a fresh round
    parkNeedle();
  }, [clearPark, parkNeedle, resetSignal, stopAnimation]);

  const accent = landed === true ? "#34d399" : landed === false ? "#f87171" : "#f5c24b";
  const zoneColor = landed === false ? "#f87171" : "#34d399";
  const resultLabel = landed === null ? "" : landed ? (lang === "th" ? "สำเร็จ" : "WIN") : (lang === "th" ? "ไม่สำเร็จ" : "MISS");
  const resultMessage = landed === null ? null : upgradeResultMessage(landed, landedMultiplier, lang === "th");

  return (
    <div className="relative mx-auto flex flex-col items-center" style={{ width: SIZE }}>
      <div
        className="relative"
        style={{ width: SIZE, height: SIZE }}
        role="img"
        aria-label={`odds ${pct}%`}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(124,92,255,0.16),transparent_68%)]" />

        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 h-full w-full" aria-hidden>
          <circle cx={CENTER} cy={CENTER} r={RADIUS - 16} fill="rgba(8,10,16,0.72)" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />

          {/* tick ring */}
          {Array.from({ length: TICKS }).map((_, i) => {
            const deg = (360 / TICKS) * i;
            const major = i % 6 === 0;
            const outer = RADIUS + 11;
            const inner = outer - (major ? 8 : 4.5);
            const a = polar(deg, inner);
            const b = polar(deg, outer);
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={major ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.1)"}
                strokeWidth={major ? 1.6 : 1}
                strokeLinecap="round"
              />
            );
          })}

          {/* the rest of the ring is the losing zone */}
          <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke="rgba(248,113,113,0.2)" strokeWidth={RING_WIDTH} />
          {/* success zone = chance% of the circle */}
          <path
            d={arcPath(0, Math.max(0.4, zoneEnd), RADIUS)}
            fill="none"
            stroke={zoneColor}
            strokeWidth={RING_WIDTH}
            strokeLinecap="round"
            opacity={landed === false ? 0.65 : 1}
            style={{ filter: `drop-shadow(0 0 7px ${zoneColor}55)`, transition: "stroke 240ms ease, opacity 240ms ease" }}
          />
          {/* 12 o'clock marker, the start of the success zone */}
          <circle cx={CENTER} cy={CENTER - RADIUS} r={2.6} fill="#ffffff" opacity={0.85} />
        </svg>

        {/* needle */}
        <div
          className="absolute inset-0"
          style={{
            transform: `rotate(${angle}deg)`,
            transformOrigin: `${CENTER}px ${CENTER}px`,
            transition: phase === "idle" ? "transform 500ms cubic-bezier(0.22,1,0.36,1)" : undefined,
          }}
        >
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} aria-hidden>
            <defs>
              <linearGradient id={`needle-${needleKey}`} x1="0" y1={CENTER} x2="0" y2={CENTER - RADIUS} gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={accent} stopOpacity="0.1" />
                <stop offset="65%" stopColor={accent} stopOpacity="0.85" />
                <stop offset="100%" stopColor={accent} />
              </linearGradient>
            </defs>
            {/* tapered pointer from the hub out to the ring */}
            <path
              d={`M ${CENTER} ${CENTER} L ${CENTER - 4.6} ${CENTER - RADIUS * 0.62} Q ${CENTER} ${CENTER - RADIUS - 4} ${CENTER + 4.6} ${CENTER - RADIUS * 0.62} Z`}
              fill={`url(#needle-${needleKey})`}
              style={{ filter: `drop-shadow(0 0 6px ${accent}77)` }}
            />
            <circle cx={CENTER} cy={CENTER - RADIUS - 1} r="3.6" fill={accent} style={{ filter: `drop-shadow(0 0 8px ${accent})` }} />
            <circle cx={CENTER} cy={CENTER} r="5" fill="#0b0d14" stroke={accent} strokeWidth="2" />
          </svg>
        </div>

        {/* hub readout */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex h-[118px] w-[118px] flex-col items-center justify-center rounded-full border border-white/[0.07] bg-[#0b0d14]/92 text-center backdrop-blur-sm">
            {landed !== null ? (
              <>
                <span className={`text-[11px] font-bold uppercase tracking-wide ${landed ? "text-emerald-200" : "text-red-200"}`}>
                  {resultLabel}
                </span>
                <span className={`font-display text-[1.45rem] font-extrabold leading-none tabular-nums ${landed ? "text-emerald-300" : "text-red-300"}`}>
                  {landed && landedMultiplier ? `x${landedMultiplier.toFixed(landedMultiplier >= 10 ? 0 : 2)}` : "✕"}
                </span>
                <span className="mt-1 text-[9px] font-semibold tabular-nums text-white/40">
                  {pct}%{landedMultiplier ? ` · ${Math.round(pct)}% odds` : ""}
                </span>
              </>
            ) : (
              <>
                <Zap className={`h-3.5 w-3.5 ${spinning ? "animate-pulse text-gold" : "text-gold/70"}`} />
                <span className="mt-1 font-display text-[1.7rem] font-extrabold leading-none tabular-nums text-white">
                  {pct}
                  <span className="ml-0.5 text-sm font-bold text-white/40">%</span>
                </span>
                <span className="mt-1 max-w-[92px] text-[8.5px] font-medium uppercase leading-3 tracking-[0.08em] text-white/35">
                  {value}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
      <ResultBanner compact className="mt-3" won={resultMessage?.won ?? null} text={resultMessage?.text ?? ""} sub={resultMessage?.sub} />
    </div>
  );
}
