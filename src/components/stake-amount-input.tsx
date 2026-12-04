"use client";

import type { CSSProperties } from "react";
import { Coins } from "lucide-react";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

/**
 * CHANGED (Round 49): the bet-amount control, rebuilt BC.Game-style and shared by every
 * points-stake game (Crash, Mines, Exchange, and the StakeBuilder top-up). The old control
 * was two rows of +100/+500/+1k/+5k and −100/−500/−1k/−5k chips — noisy and asymmetric.
 * This is one field: type the amount, halve/double it with the stacked ½ / 2× buttons on
 * the right edge (exactly where the reference sites put them), or tap a preset chip to set
 * the amount outright. It is purely an input control — validation and economics stay with
 * each game's existing state (`pointsText` → `points`), so no stake rule changed.
 */
export function StakeAmountInput({
  value,
  onChange,
  disabled = false,
  th,
  accent = "#22d3ee",
  max,
  min,
  presets = [100, 500, 1000, 5000],
  label,
  compact = false,
  onClear,
}: {
  /** the raw text in the field (games keep their own `pointsText` state) */
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  th: boolean;
  /** hex accent for the focus ring, active preset and ½/2× hover */
  accent?: string;
  /** ceiling for the MAX chip and the 2× clamp; omit to hide MAX */
  max?: number;
  /** minimum stake, shown as the placeholder hint */
  min?: number;
  presets?: number[];
  label?: string;
  compact?: boolean;
  /**
   * CHANGED: optional "clear the bet" button inside the field. Only rendered when a caller
   * passes it, so games that do not want one keep exactly the previous control.
   */
  onClear?: () => void;
}) {
  const amount = Math.max(0, Math.floor(Number(value) || 0));
  const minStake = min !== undefined ? Math.max(1, Math.floor(min)) : 1;
  const clampMax = (n: number) => (max !== undefined ? Math.min(n, Math.max(0, Math.floor(max))) : n);
  const set = (n: number) => {
    sfx.click();
    onChange(String(clampMax(Math.max(0, Math.floor(n)))) || "");
  };
  // Keep presets param accepted for backwards compatibility with callers.
  void presets;

  return (
    <div style={{ "--acc": accent } as CSSProperties}>
      {label && (
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-white/55">{label}</span>
          {max !== undefined && (
            <span className="text-[10px] font-bold tracking-wide text-white/45">
              MAX {fmt(Math.max(0, Math.floor(max)))}
            </span>
          )}
        </div>
      )}

      {/* CHANGED: [MIN] [Input] [MAX] single-row control without preset chips */}
      <div
        className={`flex items-stretch overflow-hidden rounded-xl border border-white/12 bg-black/40 transition focus-within:border-[var(--acc)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--acc)_18%,transparent)] ${
          disabled ? "opacity-50" : ""
        }`}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => set(minStake)}
          aria-label={th ? "เดิมพันต่ำสุด" : "Minimum stake"}
          className={`flex shrink-0 items-center justify-center border-r border-white/10 font-bold tracking-wide transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 ${
            compact ? "px-3 text-[11px]" : "px-4 text-xs"
          } ${amount === minStake ? "bg-white/[0.08] text-white" : "text-white/65"}`}
        >
          MIN
        </button>

        <span className="flex items-center pl-2.5" aria-hidden>
          <Coins className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} style={{ color: accent }} />
        </span>
        <input
          className={`tnum w-full min-w-0 bg-transparent px-2 text-center font-display font-extrabold text-white outline-none placeholder:text-white/25 ${
            compact ? "h-10 text-base" : "h-12 text-xl"
          }`}
          inputMode="numeric"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder={String(minStake)}
          aria-label={label ?? (th ? "จำนวนเดิมพัน" : "Stake amount")}
        />
        {onClear && (
          <button
            type="button"
            disabled={disabled || value === ""}
            onClick={() => {
              sfx.click();
              onClear();
            }}
            aria-label={th ? "ล้างจำนวนเดิมพัน" : "Clear the stake"}
            title={th ? "ล้างจำนวนเดิมพัน" : "Clear the stake"}
            className="flex w-9 shrink-0 items-center justify-center border-l border-white/10 text-base font-bold text-white/45 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
          >
            ×
          </button>
        )}

        {max !== undefined && (
          <button
            type="button"
            disabled={disabled || max <= 0}
            onClick={() => set(max)}
            aria-label={th ? "เดิมพันสูงสุด" : "Maximum stake"}
            className={`flex shrink-0 items-center justify-center border-l border-white/10 font-bold tracking-wide transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 ${
              compact ? "px-3 text-[11px]" : "px-4 text-xs"
            } ${amount > 0 && amount === clampMax(max) ? "bg-white/[0.08] text-white" : "text-white/65"}`}
          >
            MAX
          </button>
        )}
      </div>
    </div>
  );
}
