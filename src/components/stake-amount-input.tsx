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
  const clampMax = (n: number) => (max !== undefined ? Math.min(n, Math.max(0, Math.floor(max))) : n);
  const set = (n: number) => {
    sfx.click();
    onChange(String(clampMax(Math.max(0, Math.floor(n)))) || "");
  };

  const chipCls = `rounded-lg border font-semibold tabular-nums transition disabled:opacity-40 ${
    compact ? "h-7 text-[10px]" : "h-8 text-[11px]"
  }`;

  return (
    <div style={{ "--acc": accent } as CSSProperties}>
      {label && (
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-white/55">{label}</span>
          {max !== undefined && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => set(max)}
              className="text-[10px] font-bold tracking-wide text-white/50 underline decoration-white/25 underline-offset-2 transition hover:text-white disabled:opacity-40"
              style={{ textDecorationColor: `${accent}66` }}
            >
              MAX {fmt(Math.max(0, Math.floor(max)))}
            </button>
          )}
        </div>
      )}

      {/* amount field with the stacked ½ / 2× steppers on the right edge */}
      <div
        className={`flex items-stretch overflow-hidden rounded-xl border border-white/12 bg-black/40 transition focus-within:border-[var(--acc)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--acc)_18%,transparent)] ${
          disabled ? "opacity-50" : ""
        }`}
      >
        <span className="flex items-center pl-3" aria-hidden>
          <Coins className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} style={{ color: accent }} />
        </span>
        <input
          className={`tnum w-full min-w-0 bg-transparent text-center font-display font-extrabold text-white outline-none placeholder:text-white/25 ${
            compact ? "h-10 text-base" : "h-12 text-xl"
          }`}
          inputMode="numeric"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder={min !== undefined ? String(min) : "0"}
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
        <div className="flex shrink-0 flex-col border-l border-white/10">
          <button
            type="button"
            disabled={disabled || amount <= 0}
            onClick={() => set(Math.floor(amount / 2))}
            aria-label={th ? "ครึ่งหนึ่ง" : "Half"}
            className={`flex flex-1 items-center justify-center border-b border-white/10 font-bold tabular-nums text-white/60 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 ${
              compact ? "px-2.5 text-[10px]" : "px-3.5 text-[11px]"
            }`}
          >
            ½
          </button>
          <button
            type="button"
            disabled={disabled || amount <= 0}
            onClick={() => set(amount * 2)}
            aria-label={th ? "สองเท่า" : "Double"}
            className={`flex flex-1 items-center justify-center font-bold tabular-nums text-white/60 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40 ${
              compact ? "px-2.5 text-[10px]" : "px-3.5 text-[11px]"
            }`}
          >
            2×
          </button>
        </div>
      </div>

      {/* preset chips set the amount outright (the active one lights up) */}
      <div className={`mt-1.5 grid gap-1 ${max !== undefined ? "grid-cols-5" : "grid-cols-4"}`}>
        {presets.map((preset) => {
          const active = amount === preset;
          return (
            <button
              key={preset}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => set(preset)}
              className={chipCls}
              style={
                active
                  ? { borderColor: `${accent}99`, background: `${accent}1f`, color: "#fff" }
                  : { borderColor: "rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.55)" }
              }
            >
              {preset >= 1000 ? `${preset / 1000}k` : preset}
            </button>
          );
        })}
        {max !== undefined && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={amount > 0 && amount === clampMax(max)}
            onClick={() => set(max)}
            className={chipCls}
            style={
              amount > 0 && amount === clampMax(max)
                ? { borderColor: `${accent}99`, background: `${accent}1f`, color: "#fff" }
                : { borderColor: "rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.55)" }
            }
          >
            MAX
          </button>
        )}
      </div>
    </div>
  );
}
