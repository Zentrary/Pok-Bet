"use client";

import { cn } from "@/lib/utils";

export type ResultMessage = { won: boolean; text: string; sub?: string };

/**
 * A compact visual copy for controls that can be far from the stage on a phone.
 * The stage's ResultBanner is the single live announcement for screen readers.
 */
export function ResultSummary({ result, className }: { result: ResultMessage | null; className?: string }) {
  if (!result) return null;
  return (
    <div
      aria-hidden="true"
      data-result-summary
      className={cn(
        "flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg border px-3 py-1.5 text-left",
        result.won ? "border-emerald-400/50 bg-[#073a2f]" : "border-red-400/50 bg-[#461a20]",
        className,
      )}
    >
      <span className={cn("min-w-0 break-words text-xs font-bold leading-snug", result.won ? "text-emerald-100" : "text-red-100")}>
        {result.text}
      </span>
      {result.sub && <span className="min-w-0 break-words text-[11px] font-semibold leading-snug text-white">{result.sub}</span>}
    </div>
  );
}

/** A readable result in the stage's normal flow, never on top of the game. */
export function ResultBanner({
  won,
  text,
  sub,
  compact = false,
  mobileLast = false,
  className,
}: {
  won: boolean | null;
  text: string;
  sub?: string;
  compact?: boolean;
  /** In a column stage, keep the result near the controls below it on narrow screens. */
  mobileLast?: boolean;
  className?: string;
}) {
  if (won === null) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        "pointer-events-none relative z-10 flex w-full min-w-0 shrink-0 justify-center",
        !compact && "mb-4",
        mobileLast && "order-last mt-4 mb-0 lg:order-none lg:mt-0 lg:mb-4",
        className,
      )}
    >
      <div
        className={cn(
          "min-w-0 max-w-full break-words rounded-xl border px-5 py-2.5 text-center shadow-[0_8px_24px_rgba(0,0,0,0.25)] motion-safe:animate-[arcade-pop_0.3s_ease-out]",
          compact && "px-3 py-1.5",
          won ? "border-emerald-400/60 bg-[#073a2f]" : "border-red-400/60 bg-[#461a20]",
        )}
      >
        <div className={cn("font-display font-extrabold leading-snug", compact ? "text-sm" : "text-lg", won ? "text-emerald-100" : "text-red-100")}>
          {text}
        </div>
        {sub && <div className="text-xs font-semibold leading-snug text-white">{sub}</div>}
      </div>
      <style>{`@keyframes arcade-pop { from { opacity: 0; transform: translateY(-8px) scale(0.96); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
