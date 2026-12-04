import { cn } from "@/lib/utils";

export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["♠", "♥", "♦", "♣"];

export function RankCard({ rank, suit: suitIndex, bust, small }: { rank: number; suit: number; bust?: boolean; small?: boolean }) {
  const suit = SUITS[suitIndex % 4];
  const red = suit === "♥" || suit === "♦";
  const hot = rank >= 11;
  const warm = rank >= 8 && rank < 11;
  return (
    <div
      className={cn(
        "relative flex flex-col justify-between overflow-hidden rounded-xl border bg-gradient-to-br from-[#fdfcf8] to-[#d9d4e8] text-[#241f3a] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.7)]",
        hot ? "border-gold" : warm ? "border-violet/70" : "border-white/40",
        small ? "h-16 w-11 p-1.5" : "h-44 w-32 p-3 sm:h-52 sm:w-40 sm:p-4",
        bust && "outline outline-2 outline-red-400",
        !small && "hilo-card-deal",
      )}
      style={{ animation: small ? undefined : "hilo-deal 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.2)" }}
    >
      <div className={cn("relative z-10 self-start font-display font-black leading-none", small ? "text-sm" : "text-3xl sm:text-4xl", red ? "text-red-500" : "text-[#241f3a]")}>
        {RANKS[rank]}
        <div className={small ? "text-[10px]" : "text-lg"}>{suit}</div>
      </div>
      <div className={cn("absolute inset-0 flex items-center justify-center", small ? "text-base" : "text-6xl sm:text-7xl", red ? "text-red-400" : "text-[#3a3358]")}>
        {suit}
      </div>
      {!small && (
        <div className={cn("relative z-10 self-end rotate-180 text-center font-display text-xl font-black leading-none sm:text-2xl", red ? "text-red-500" : "text-[#241f3a]")}>
          {RANKS[rank]}
          <div className="text-sm">{suit}</div>
        </div>
      )}
    </div>
  );
}
