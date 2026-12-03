import { cn } from "@/lib/utils";

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** Shared ivory die used by the casino dice boards. `rolling` uses the global dice-tumble keyframe. */
export function DiceFace({
  value,
  rolling = false,
  className,
}: {
  value: number;
  rolling?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid h-20 w-20 grid-cols-3 grid-rows-3 gap-1 rounded-2xl border border-white/60 bg-gradient-to-br from-white via-[#f4f0e6] to-[#d8d2c4] p-2.5 shadow-[0_14px_35px_-12px_rgba(0,0,0,0.7)] sm:h-24 sm:w-24",
        rolling && "dice-tumble",
        className,
      )}
      aria-label={`Die ${value}`}
      role="img"
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-full w-full rounded-full",
            PIPS[value]?.includes(i)
              ? "bg-[#18140d] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)]"
              : "bg-transparent",
          )}
        />
      ))}
    </div>
  );
}