"use client";

import { Coins, FlaskConical, RotateCcw, Wallet } from "lucide-react";
import { DEMO_START_BALANCE, useDemoWallet, usePlayMode } from "@/lib/demo";
import { sfx } from "@/lib/sound";
import { fmt } from "@/lib/utils";

/**
 * The real/demo switch shown on game pages. Pack opening uses its own separate
 * free-preview switch instead of a pretend balance. Game demo is simulated against a pretend balance; see
 * `src/lib/demo.tsx`.
 */
export function PlayModeToggle({ th, hideBalance = false, disabled = false }: { th: boolean; hideBalance?: boolean; disabled?: boolean }) {
  const { mode, setMode } = usePlayMode();
  const { balance, refill } = useDemoWallet();
  const demo = mode === "demo";

  return (
    <div className="relative mt-3 flex flex-wrap items-center gap-2 max-[560px]:w-full">
      <div
        className="grid w-60 max-w-full grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-black/30 p-1"
        role="tablist"
        aria-label={th ? "ประเภทการเล่น" : "Play type"}
      >
        <button
          type="button"
          role="tab"
          aria-selected={!demo}
          disabled={disabled}
          onClick={() => {
            sfx.click();
            setMode("real");
          }}
          className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition ${
            !demo ? "bg-white text-ink shadow" : "text-white/50 hover:text-white/80"
          }`}
        >
          <Wallet className="h-3.5 w-3.5" /> {th ? "เล่นจริง" : "Real play"}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={demo}
          disabled={disabled}
          onClick={() => {
            sfx.click();
            setMode("demo");
          }}
          className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold transition ${
            demo
              ? "bg-gradient-to-r from-amber-400 to-gold text-[#1a1405] shadow-[0_6px_18px_-6px_rgba(245,194,75,0.7)]"
              : "text-white/50 hover:text-white/80"
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5" /> {th ? "เดโม่" : "Demo"}
        </button>
      </div>

      {/* CHANGED: card-only games can hide the unrelated demo points wallet. */}
      {demo && !hideBalance && (
        <div className="flex min-w-0 max-w-full items-center gap-2 max-[560px]:basis-full min-[560px]:flex-1">
          <span
            className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-amber-300/25 bg-amber-300/[0.07] px-2.5 py-1.5 text-[11px] tabular-nums text-amber-100/80 max-sm:gap-1 max-sm:px-1.5"
            title={`${th ? "ยอดเดโม่" : "Demo balance"}: ${fmt(balance)}`}
          >
            <Coins className="h-3.5 w-3.5 shrink-0 text-gold" />
            <span className="sr-only">{th ? "ยอดเดโม่" : "Demo balance"}: </span>
            <span aria-hidden className="hidden shrink-0 sm:inline">{th ? "ยอดเดโม่" : "Demo balance"}</span>
            <span aria-hidden className="shrink-0 sm:hidden">{th ? "เดโม่" : "Demo"}</span>
            <span className="truncate font-display font-extrabold text-gold">{fmt(balance)}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              sfx.click();
              refill();
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-white/65 transition hover:bg-white/[0.08] hover:text-white"
          >
            <RotateCcw className="h-3 w-3" /> {th ? `เติม ${fmt(DEMO_START_BALANCE)}` : `Refill ${fmt(DEMO_START_BALANCE)}`}
          </button>
        </div>
      )}
    </div>
  );
}
