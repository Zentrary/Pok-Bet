"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownNarrowWide, ArrowUpNarrowWide, Minus } from "lucide-react";
import { Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { fmt } from "@/lib/utils";

/**
 * Card-browser filter bar shared by both sides of the upgrade game (your vault and the
 * target picker): price range boxes, quick price buckets and a sort control.
 *
 * The range boxes are the important part: the catalogue repeats the same buyback value
 * hundreds of times, so "scroll until you find 5,500" was hopeless. Typing a min/max pins
 * the list to a window such as 5,500–6,500 before it is fetched.
 */

export type PriceSort = "price-desc" | "price-asc" | "name-asc" | "newest";

export type PriceRange = { min: string; max: string };

/**
 * Buckets follow the real catalogue shape: 23,912 cards, ~19.2k under 50 pts and almost all of
 * the rest between 5 and 1,000 — so the useful ranges are fine-grained at the low end.
 * `max: 0` means "no upper bound".
 */
const BUCKETS: { id: string; min: number; max: number; label: [string, string] }[] = [
  { id: "b1", min: 0, max: 5, label: ["ต่ำกว่า 5", "Under 5"] },
  { id: "b2", min: 5, max: 50, label: ["5 – 50", "5 – 50"] },
  { id: "b3", min: 50, max: 150, label: ["50 – 150", "50 – 150"] },
  { id: "b4", min: 150, max: 500, label: ["150 – 500", "150 – 500"] },
  { id: "b5", min: 500, max: 1000, label: ["500 – 1K", "500 – 1K"] },
  { id: "b6", min: 1000, max: 2500, label: ["1K – 2.5K", "1K – 2.5K"] },
  { id: "b7", min: 2500, max: 5500, label: ["2.5K – 5.5K", "2.5K – 5.5K"] },
  { id: "b8", min: 5500, max: 0, label: ["5.5K ขึ้นไป", "5.5K and up"] },
];

/**
 * Draft state lives here so typing "5" then "5" then "0" does not fire three fetches; the
 * committed range is only pushed up (debounced) once the player stops typing.
 */
export function PriceFilterBar({
  range,
  onRangeChange,
  sort,
  onSortChange,
  sorts,
  onReset,
  unitLabel,
}: {
  range: PriceRange;
  onRangeChange: (next: PriceRange) => void;
  sort: PriceSort;
  onSortChange: (next: PriceSort) => void;
  sorts: { value: PriceSort; label: [string, string] }[];
  onReset?: () => void;
  unitLabel: string;
}) {
  const { lang } = useI18n();
  const th = lang === "th";
  const [draft, setDraft] = useState<PriceRange>(range);

  // Keep the boxes in sync when a bucket or a reset changes the committed range. Deferred to
  // the next frame so this never sets state during the effect pass.
  const lastRange = useRef(range);
  useEffect(() => {
    if (lastRange.current.min === range.min && lastRange.current.max === range.max) return;
    lastRange.current = range;
    const frame = requestAnimationFrame(() => setDraft(range));
    return () => cancelAnimationFrame(frame);
  }, [range]);

  const activeBucket = useMemo(
    () => BUCKETS.find((b) => String(b.min) === range.min && String(b.max || "") === range.max)?.id ?? "",
    [range],
  );

  const commit = (next: PriceRange) => {
    setDraft(next);
    const clean: PriceRange = {
      min: next.min.replace(/[^\d]/g, "").slice(0, 7),
      max: next.max.replace(/[^\d]/g, "").slice(0, 7),
    };
    // swap silently if the player types them the wrong way round
    if (clean.min && clean.max && Number(clean.min) > Number(clean.max)) {
      onRangeChange({ min: clean.max, max: clean.min });
      return;
    }
    onRangeChange(clean);
  };

  const pickBucket = (id: string) => {
    const bucket = BUCKETS.find((b) => b.id === id);
    if (!bucket) {
      onRangeChange({ min: "", max: "" });
      setDraft({ min: "", max: "" });
      return;
    }
    const next = { min: String(bucket.min), max: bucket.max ? String(bucket.max) : "" };
    setDraft(next);
    onRangeChange(next);
  };

  const hasRange = Boolean(range.min || range.max);

  return (
    <div className="space-y-2">
      {/* price range boxes */}
      <div>
        <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-white/35">
          <span>{th ? "ช่วงราคา" : "Price range"}</span>
          {hasRange && (
            <button
              type="button"
              onClick={() => {
                onRangeChange({ min: "", max: "" });
                setDraft({ min: "", max: "" });
              }}
              className="text-[10px] normal-case tracking-normal text-white/40 underline decoration-white/20 underline-offset-2 transition hover:text-white/80"
            >
              {th ? "ล้างช่วงราคา" : "Clear range"}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            className="h-9 text-xs tabular-nums"
            inputMode="numeric"
            value={draft.min}
            onChange={(event) => commit({ ...draft, min: event.target.value })}
            placeholder={th ? "ต่ำสุด" : "Min"}
            aria-label={th ? "ราคาต่ำสุด" : "Minimum price"}
          />
          <Minus className="h-3 w-3 shrink-0 text-white/25" />
          <Input
            className="h-9 text-xs tabular-nums"
            inputMode="numeric"
            value={draft.max}
            onChange={(event) => commit({ ...draft, max: event.target.value })}
            placeholder={th ? "สูงสุด" : "Max"}
            aria-label={th ? "ราคาสูงสุด" : "Maximum price"}
          />
        </div>
        <div className="mt-1 text-[9px] text-white/25">
          {hasRange
            ? `${th ? "แสดง" : "Showing"} ${range.min ? fmt(Number(range.min)) : "0"} – ${range.max ? fmt(Number(range.max)) : "∞"} ${unitLabel}`
            : th
              ? `ทุกช่วงราคา · ${unitLabel}`
              : `All prices · ${unitLabel}`}
        </div>
      </div>

      {/* quick buckets */}
      <div className="flex flex-wrap gap-1">
        {BUCKETS.map((bucket) => {
          const active = activeBucket === bucket.id;
          return (
            <button
              key={bucket.id}
              type="button"
              onClick={() => pickBucket(active ? "" : bucket.id)}
              className={`rounded-md border px-1.5 py-1 text-[10px] font-medium tabular-nums transition ${
                active
                  ? "border-violet/60 bg-violet/20 text-white"
                  : "border-white/[0.08] bg-white/[0.02] text-white/45 hover:border-white/20 hover:text-white/80"
              }`}
            >
              {th ? bucket.label[0] : bucket.label[1]}
            </button>
          );
        })}
      </div>

      {/* sort */}
      <div className="flex items-center gap-1.5">
        {sort === "price-desc" ? (
          <ArrowDownNarrowWide className="h-3.5 w-3.5 shrink-0 text-cyan/70" />
        ) : (
          <ArrowUpNarrowWide className="h-3.5 w-3.5 shrink-0 text-white/30" />
        )}
        <Select
          className="h-9 text-xs"
          value={sort}
          onChange={(event) => onSortChange(event.target.value as PriceSort)}
          aria-label={th ? "เรียงลำดับ" : "Sort"}
        >
          {sorts.map((option) => (
            <option key={option.value} value={option.value}>
              {th ? option.label[0] : option.label[1]}
            </option>
          ))}
        </Select>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="shrink-0 rounded-md border border-white/10 px-2 py-2 text-[10px] text-white/40 transition hover:border-white/25 hover:text-white/80"
          >
            {th ? "ทั้งหมด" : "All"}
          </button>
        )}
      </div>
    </div>
  );
}
