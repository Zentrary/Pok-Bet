"use client";

import { useRef, useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsible filter panel for the card browsers.
 *
 * The filter block (search, tier, set, price range, sort) eats a lot of vertical space, and on a
 * fixed-height page that space comes out of the card grid. Collapsed, this shows a single slim bar
 * with the active-filter count; expanded, it reveals the form and lifts the card grid's height so
 * the same number of cards stay visible.
 */
export function FilterDrawer({
  title,
  activeCount,
  defaultOpen = false,
  children,
}: {
  title: [string, string];
  activeCount: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyRef = useRef<HTMLDivElement>(null);

  return (
    <div className="border-b border-white/[0.07]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[11px] font-semibold text-white/55 transition hover:bg-white/[0.03] hover:text-white/85"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-white/35" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-display text-xs font-bold text-white/70">{title[0]}</span>
        </span>
        {activeCount > 0 && (
          <span className="shrink-0 rounded-full bg-violet/25 px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-violet-100">
            {activeCount}
          </span>
        )}
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-white/30 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div ref={bodyRef} className="space-y-2 px-3 pb-3">
          {children}
        </div>
      )}
    </div>
  );
}
