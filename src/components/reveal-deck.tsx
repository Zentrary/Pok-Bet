"use client";
import { useCallback, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { CardBack } from "@/components/card-back";
import { cn, fmt } from "@/lib/utils";
import type { PullCard } from "@/lib/supabase";

const HOLD_MS = 620;

function tierFx(tier: string) {
  if (tier === "secret") return "fx-frame fx-secret";
  if (tier === "illustration") return "fx-frame fx-illustration";
  if (tier === "ultra") return "fx-frame fx-ultra";
  if (tier === "rare") return "fx-frame fx-rare";
  return "";
}

export function RevealDeck({
  pulls,
  lang,
  isRevealed,
  onFlip,
}: {
  pulls: PullCard[];
  lang: string;
  isRevealed: (id: string) => boolean;
  onFlip: (card: PullCard) => void;
}) {
  const [holding, setHolding] = useState<string | null>(null);

  const revealed = useMemo(() => pulls.filter((p) => isRevealed(p.vault_item_id)), [pulls, isRevealed]);
  const held = holding ? pulls.find((p) => p.vault_item_id === holding) ?? null : null;
  const next = pulls.find((p) => !isRevealed(p.vault_item_id)) ?? null;
  const top = held ?? next;

  const tap = useCallback(
    (card: PullCard) => {
      if (holding) return;
      setHolding(card.vault_item_id);
      onFlip(card);
      window.setTimeout(() => setHolding(null), HOLD_MS);
    },
    [holding, onFlip],
  );

  const behind = useMemo(() => {
    if (!top) return [];
    const idx = pulls.findIndex((p) => p.vault_item_id === top.vault_item_id);
    return pulls
      .slice(idx + 1, idx + 4)
      .map((card, i) => ({ card, depth: i + 1 }))
      .reverse();
  }, [pulls, top]);

  const pile = revealed.filter((p) => p.vault_item_id !== holding).slice(-9);
  const rare = top && (top.tier === "secret" || top.tier === "illustration" || top.tier === "ultra");

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-between">
      <div className="relative flex w-full flex-1 items-center justify-center [perspective:1500px]">
        {/* aura behind the deck, reacts to the card that is on top */}
        <div
          className="pointer-events-none absolute h-[68%] w-[68%] rounded-full blur-[64px] transition-all duration-500"
          style={{
            background: `radial-gradient(circle, ${top?.tier_color ?? "#7c5cff"}${rare ? "77" : "44"}, transparent 68%)`,
            transform: holding ? "scale(1.18)" : "scale(1)",
          }}
        />
        {holding && <div className="pointer-events-none absolute h-64 w-64 animate-burst rounded-full bg-[radial-gradient(circle,#ffffff88,transparent_62%)]" />}

        {behind.map(({ card, depth }) => (
          <div
            key={card.vault_item_id}
            className="absolute w-[62vw] max-w-[268px] transition-all duration-500"
            style={{
              transform: `translateY(${depth * 12}px) scale(${1 - depth * 0.05}) rotate(${depth * -2}deg)`,
              zIndex: 20 - depth,
              opacity: 0.85 - depth * 0.16,
            }}
          >
            <div className="aspect-[5/7] w-full">
              <CardBack />
            </div>
          </div>
        ))}

        {top && (
          <button
            key={top.vault_item_id}
            type="button"
            onClick={() => tap(top)}
            disabled={Boolean(holding)}
            aria-label={top.name}
            className={cn(
              "group absolute w-[74vw] max-w-[312px] [transform-style:preserve-3d] transition-transform duration-300 active:scale-[0.985]",
              holding ? "scale-[1.05]" : "scale-100",
            )}
            style={{
              zIndex: 30,
              transitionTimingFunction: "cubic-bezier(.2,.8,.2,1)",
            }}
          >
            <div
              className="relative aspect-[5/7] w-full [transform-style:preserve-3d]"
              style={{
                transform: holding ? "rotateY(180deg)" : "rotateY(0deg)",
                transition: "transform 560ms cubic-bezier(.2,.75,.15,1)",
              }}
            >
              {/* back */}
              <div className="absolute inset-0 [backface-visibility:hidden]">
                <div className="absolute -inset-3 rounded-2xl bg-gradient-to-b from-white/10 to-transparent opacity-60 blur-md" />
                <CardBack glow={top.tier_color} />
              </div>

              {/* face */}
              <div
                className={cn(
                  "absolute inset-0 overflow-hidden rounded-2xl border bg-[#0b0d13] [backface-visibility:hidden]",
                  tierFx(top.tier),
                )}
                style={{
                  transform: "rotateY(180deg)",
                  borderColor: `${top.tier_color}88`,
                  boxShadow: `0 28px 80px -32px ${top.tier_color}, 0 0 46px -18px ${top.tier_color}aa`,
                }}
              >
                <CardImage src={top.image_large || top.image_small} alt={top.name} className="rounded-2xl" />
                {top.tier !== "common" && <div className="pointer-events-none absolute inset-0 holo-shine opacity-30" />}
                {holding && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: "linear-gradient(115deg, transparent 34%, rgba(255,255,255,0.55) 50%, transparent 66%)",
                      animation: "fx-shine 900ms ease-out",
                    }}
                  />
                )}
                <div
                  className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-3 py-2"
                  style={{ background: "linear-gradient(0deg,#000000e6,#00000000)" }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-white">{top.name}</span>
                    <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: top.tier_color }}>
                      {lang === "th" ? top.tier_name_th : top.tier_name_en}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-gold">
                    {fmt(top.buyback_points)}
                  </span>
                </div>
              </div>
            </div>
          </button>
        )}
      </div>

      <div className="mt-4 flex h-16 w-full items-center justify-center gap-1.5 px-1">
        {pile.map((card, i) => (
          <div
            key={card.vault_item_id}
            className={cn("relative h-14 w-[38px] overflow-hidden rounded-[6px] border transition-all duration-300", tierFx(card.tier))}
            style={{
              borderColor: `${card.tier_color}77`,
              transform: `rotate(${(i - (pile.length - 1) / 2) * 3.4}deg) translateY(${Math.abs(i - (pile.length - 1) / 2) * 1.6}px)`,
              opacity: 0.7 + i * 0.03,
              animation: `float-up 300ms cubic-bezier(.2,.8,.2,1) both`,
            }}
          >
            <CardImage src={card.image_small} alt={card.name} className="rounded-[6px]" />
          </div>
        ))}
        {revealed.length > pile.length && (
          <span className="ml-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-white/50">
            +{revealed.length - pile.length}
          </span>
        )}
      </div>

      <p className="flex items-center gap-1.5 pb-1 text-[11px] text-white/35">
        <Sparkles className="h-3 w-3 text-gold/70" />
        {lang === "th" ? "แตะที่การ์ดเพื่อพลิก" : "Tap the card to flip"}
      </p>
    </div>
  );
}
