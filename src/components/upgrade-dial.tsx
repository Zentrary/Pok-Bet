"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Zap } from "lucide-react";
import { sfx } from "@/lib/sound";

/**
 * Spinning odds dial.
 *
 * The dial is a "spin the needle" upgrade: a red landing zone sits at the top, sized
 * by the player's success chance, and a needle is thrown around the ring, easing out
 * until it rests inside or outside that zone. The visual position of the needle is
 * derived from the server's roll, so the animation always tells the truth about the
 * result — it can never land in the green zone on a lost attempt.
 */

const SIZE = 220;
const CENTER = SIZE / 2;
const TICKS = 60;
const ZONE_SWEEP = 26; // degrees the landing zone spans at 100% chance
const MIN_SWEEP = 7; // never render a zone thinner than this
const SPIN_MS = 3400;

export type DialOutcome = { success: boolean; chance: number; id: number } | null;

function normalize(deg: number) {
  return ((deg % 360) + 360) % 360;
}

export function UpgradeDial({
  chance,
  spinning,
  outcome,
  value,
  onSettled,
}: {
  chance: number;
  spinning: boolean;
  outcome: DialOutcome;
  value: React.ReactNode;
  onSettled?: (success: boolean) => void;
}) {
  const [angle, setAngle] = useState(0);
  const [phase, setPhase] = useState<"idle" | "spinning" | "settled">("idle");
  const [landed, setLanded] = useState<boolean | null>(null);
  const raf = useRef<number | null>(null);
  const angleRef = useRef(0);
  const settledFor = useRef<number | null>(null);
  const lastTick = useRef(0);

  const sweep = Math.max(MIN_SWEEP, (Math.max(0, Math.min(100, chance)) / 100) * ZONE_SWEEP);
  const zoneFrom = 270 - sweep / 2; // top of the ring, the zone straddles 12 o'clock
  const zoneTo = 270 + sweep / 2;

  const stopAnimation = useCallback(() => {
    if (raf.current !== null) {
      cancelAnimationFrame(raf.current);
      raf.current = null;
    }
  }, []);

  const spin = useCallback(
    (success: boolean) => {
      stopAnimation();
      setPhase("spinning");
      setLanded(null);
      // The needle is drawn pointing at 12 o'clock, so CSS 0deg is the middle of the
      // landing zone. A win lands there; a loss lands in the opposite half.
      const target = success ? 0 : 180;
      const jitter = success ? (Math.random() - 0.5) * sweep * 0.5 : (Math.random() - 0.5) * 40;
      const from = angleRef.current;
      // Always travel at least six full turns so every attempt looks like a real spin.
      const delta = normalize(target + jitter - from) + 360 * 6;
      const start = performance.now();

      const frame = (now: number) => {
        const t = Math.min(1, (now - start) / SPIN_MS);
        // easeOutQuint: fast launch, long slow crawl into the zone
        const eased = 1 - Math.pow(1 - t, 5);
        const next = from + delta * eased;
        angleRef.current = next;
        setAngle(next);
        if (now - lastTick.current > Math.max(45, 260 * t * t)) {
          lastTick.current = now;
          sfx.tick();
        }
        if (t < 1) {
          raf.current = requestAnimationFrame(frame);
        } else {
          raf.current = null;
          setPhase("settled");
          setLanded(success);
          sfx.land(success);
          onSettled?.(success);
        }
      };
      raf.current = requestAnimationFrame(frame);
    },
    [onSettled, sweep],
  );

  // A new outcome kicks off a spin; the same outcome never animates twice.
  useEffect(() => {
    if (!outcome) {
      // Defer so the reset happens after this render pass.
      const reset = requestAnimationFrame(() => {
        setLanded(null);
        setPhase("idle");
      });
      return () => cancelAnimationFrame(reset);
    }
    if (settledFor.current === outcome.id) return;
    settledFor.current = outcome.id;
    spin(outcome.success);
  }, [outcome, spin]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const accent = landed === true ? "#34d399" : landed === false ? "#f87171" : "#f5c24b";
  const zoneColor = landed === false ? "#f87171" : "#34d399";

  return (
    <div
      className="relative mx-auto flex items-center justify-center"
      style={{ width: SIZE, height: SIZE }}
      role="img"
      aria-label={spinning ? "spinning" : `odds ${chance}%`}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(124,92,255,0.18),transparent_66%)]" />

      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 h-full w-full" aria-hidden>
        {/* dial face */}
        <circle cx={CENTER} cy={CENTER} r={CENTER - 8} fill="rgba(8,10,16,0.85)" stroke="rgba(255,255,255,0.06)" strokeWidth="1.5" />
        <circle cx={CENTER} cy={CENTER} r={CENTER - 20} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />

        {/* tick ring */}
        {Array.from({ length: TICKS }).map((_, i) => {
          const deg = (360 / TICKS) * i - 90;
          const major = i % 5 === 0;
          const outer = CENTER - 24;
          const inner = outer - (major ? 9 : 5);
          const rad = (deg * Math.PI) / 180;
          return (
            <line
              key={i}
              x1={CENTER + Math.cos(rad) * inner}
              y1={CENTER + Math.sin(rad) * inner}
              x2={CENTER + Math.cos(rad) * outer}
              y2={CENTER + Math.sin(rad) * outer}
              stroke={major ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.1)"}
              strokeWidth={major ? 1.6 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* landing zone */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={CENTER - 15}
          fill="none"
          stroke={zoneColor}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${((sweep / 360) * 2 * Math.PI * (CENTER - 15)).toFixed(2)} ${(2 * Math.PI * (CENTER - 15)).toFixed(2)}`}
          transform={`rotate(${zoneFrom} ${CENTER} ${CENTER})`}
          opacity={landed === false ? 0.55 : 0.95}
          style={{ filter: `drop-shadow(0 0 8px ${zoneColor}66)` }}
        />
      </svg>

      {/* needle */}
      <div
        className="absolute inset-0"
        style={{
          transform: `rotate(${angle}deg)`,
          transformOrigin: `${CENTER}px ${CENTER}px`,
          transition: phase === "idle" ? "transform 400ms ease-out" : undefined,
        }}
      >
        <div
          className="absolute left-1/2"
          style={{
            top: CENTER - (CENTER - 14),
            height: CENTER - 14,
            width: 2,
            marginLeft: -1,
            background: `linear-gradient(to bottom, ${accent}, ${accent}22)`,
            borderRadius: 2,
            boxShadow: `0 0 10px ${accent}aa`,
          }}
        />
        <div
          className="absolute rounded-full"
          style={{
            left: CENTER - 4,
            top: CENTER - (CENTER - 14) - 3,
            height: 8,
            width: 8,
            background: accent,
            boxShadow: `0 0 12px ${accent}`,
          }}
        />
      </div>

      {/* hub + readout */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="flex h-[122px] w-[122px] flex-col items-center justify-center rounded-full border border-white/[0.07] bg-[#0b0d14]/90 text-center backdrop-blur-sm">
          {landed !== null ? (
            <>
              <span className={`text-[10px] font-bold uppercase tracking-[0.14em] ${landed ? "text-emerald-300" : "text-red-300"}`}>
                {landed ? "WIN" : "MISS"}
              </span>
              <span className="font-display text-[1.6rem] font-extrabold leading-none tabular-nums text-white">
                {landed ? "✓" : "✕"}
              </span>
            </>
          ) : (
            <>
              <Zap className={`h-3.5 w-3.5 ${spinning ? "animate-pulse text-gold" : "text-gold/70"}`} />
              <span className="mt-1 font-display text-[1.85rem] font-extrabold leading-none tabular-nums text-white">
                {chance}
                <span className="ml-0.5 text-sm font-bold text-white/40">%</span>
              </span>
              <span className="mt-1 max-w-[92px] text-[8.5px] font-medium uppercase leading-3 tracking-[0.1em] text-white/35">
                {value}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
