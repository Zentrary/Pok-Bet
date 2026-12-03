"use client";

import { cn } from "@/lib/utils";
import { POKDENG_RANKS, POKDENG_SUITS } from "@/lib/pokdeng";

/** Standard 52-card face. Codes 0..51, rank A..K in each suit. */
export function PlayingCard({
  code,
  faceDown = false,
  delay = 0,
  highlight = false,
  className,
}: {
  code?: number;
  faceDown?: boolean;
  delay?: number;
  highlight?: boolean;
  className?: string;
}) {
  const rank = code === undefined ? 0 : code % 13;
  const suit = code === undefined ? 0 : Math.floor(code / 13) % 4;
  const red = suit === 1 || suit === 2;
  const label = code === undefined ? "Card back" : `${POKDENG_RANKS[rank]} ${POKDENG_SUITS[suit]}`;

  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "pk-card relative flex h-[5.4rem] w-[3.15rem] shrink-0 flex-col justify-between overflow-hidden rounded-xl border bg-gradient-to-br from-[#fffdf6] via-[#f5f0e3] to-[#ddd6c4] p-1.5 shadow-[0_14px_28px_-10px_rgba(0,0,0,0.75)] transition-transform sm:h-28 sm:w-[4.4rem] sm:p-2",
        faceDown ? "border-emerald-200/40" : "border-white/70",
        highlight && "ring-2 ring-gold shadow-[0_0_30px_-6px_#f5c24b]",
        className,
      )}
      style={delay > 0 ? { animationDelay: `${delay}ms` } : undefined}
    >
      {faceDown || code === undefined ? (
        <CardBackDesign />
      ) : (
        <>
          <div className={cn("font-display text-sm font-black leading-[1.05] sm:text-xl", red ? "text-red-600" : "text-slate-900")}>
            {POKDENG_RANKS[rank]}
            <div className="text-[11px] sm:text-base">{POKDENG_SUITS[suit]}</div>
          </div>
          <div className={cn("self-center text-2xl drop-shadow-sm sm:text-4xl", red ? "text-red-500" : "text-slate-800")}>
            {POKDENG_SUITS[suit]}
          </div>
          <div className={cn("rotate-180 self-end font-display text-sm font-black leading-[1.05] sm:text-xl", red ? "text-red-600" : "text-slate-900")}>
            {POKDENG_RANKS[rank]}
            <div className="text-[11px] sm:text-base">{POKDENG_SUITS[suit]}</div>
          </div>
        </>
      )}
    </div>
  );
}

/** Self-contained emerald/gold card back (no network request). */
export function CardBackDesign() {
  return (
    <div className="absolute inset-0 overflow-hidden rounded-[inherit] bg-[#06231d]">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,#145a43_0%,#082d24_48%,#03110e_100%)]" />
      <div className="absolute inset-[6%] rounded-[9px] border border-emerald-200/30" />
      <div className="absolute inset-[10%] rounded-[7px] border border-gold/40" />
      <div className="absolute inset-[12%] opacity-30 [background-image:repeating-linear-gradient(45deg,#f5c24b_0_1px,transparent_1px_7px),repeating-linear-gradient(-45deg,#f5c24b_0_1px,transparent_1px_7px)]" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/60 bg-emerald-950/80 shadow-[0_0_22px_-4px_#f5c24b] sm:h-12 sm:w-12">
          <span className="text-lg text-gold sm:text-xl">♠</span>
        </div>
      </div>
    </div>
  );
}

/** Hand total / multiplier chip shown above each hand zone. */
export function HandBadge({
  label,
  value,
  multiplier,
  tone = "blue",
  winner = false,
  th,
}: {
  label: string;
  value: number | null;
  multiplier?: number;
  tone?: "blue" | "red";
  winner?: boolean;
  th: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-2xl border px-3 py-2 transition-all duration-500",
        winner
          ? tone === "blue"
            ? "border-sky-300/60 bg-sky-400/[0.12] shadow-[0_0_36px_-8px_rgba(56,189,248,0.6)]"
            : "border-rose-300/60 bg-rose-400/[0.12] shadow-[0_0_36px_-8px_rgba(251,113,133,0.6)]"
          : "border-white/[0.08] bg-black/25",
      )}
    >
      <span
        className={cn(
          "rounded-md px-2 py-0.5 font-display text-[10px] font-extrabold uppercase tracking-[0.14em]",
          tone === "blue" ? "bg-sky-500/20 text-sky-200" : "bg-rose-500/20 text-rose-200",
        )}
      >
        {label}
      </span>
      <span className="flex h-8 min-w-8 items-center justify-center rounded-full border border-white/15 bg-black/40 px-2 font-display text-base font-black tabular-nums text-white">
        {value === null ? "–" : value}
      </span>
      <span className="text-[10px] text-white/35">{th ? "แต้ม" : "pts"}</span>
      {multiplier && multiplier > 1 ? (
        <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 font-mono text-[10px] font-black text-gold">
          ×{multiplier}
        </span>
      ) : null}
    </div>
  );
}