"use client";
import { useCallback, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { cn, fmt } from "@/lib/utils";
import type { PullCard } from "@/lib/supabase";

const HOLD_MS = 560;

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

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-between">
      <div className="relative flex w-full flex-1 items-center justify-center [perspective:1400px]">
        <div className="pointer-events-none absolute h-64 w-64 rounded-full bg-violet/20 blur-[70px]" />

        {behind.map(({ card, depth }) => (
          <div
            key={card.vault_item_id}
            className="absolute w-[62vw] max-w-[268px] transition-all duration-500"
            style={{
              transform: `translateY(${depth * 11}px) scale(${1 - depth * 0.045}) rotate(${depth * -1.6}deg)`,
              zIndex: 20 - depth,
              opacity: 0.9 - depth * 0.12,
            }}
          >
            <CardBack />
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
              "group absolute w-[72vw] max-w-[300px] [transform-style:preserve-3d] transition-transform duration-500",
              holding ? "scale-[1.04]" : "scale-100",
            )}
            style={{ zIndex: 30 }}
          >
            <div
              className="relative aspect-[5/7] w-full transition-transform duration-500 [transform-style:preserve-3d]"
              style={{ transform: holding ? "rotateY(180deg)" : "rotateY(0deg)" }}
            >
              <div className="absolute inset-0 [backface-visibility:hidden]">
                <CardBack glow={top.tier_color} />
              </div>
              <div
                className="absolute inset-0 overflow-hidden rounded-2xl border bg-[#0b0d13] [backface-visibility:hidden]"
                style={{
                  transform: "rotateY(180deg)",
                  borderColor: `${top.tier_color}88`,
                  boxShadow: `0 24px 70px -30px ${top.tier_color}, 0 0 40px -18px ${top.tier_color}aa`,
                }}
              >
                <CardImage src={top.image_large || top.image_small} alt={top.name} className="rounded-2xl" />
                {top.tier !== "common" && <div className="pointer-events-none absolute inset-0 holo-shine opacity-35" />}
                <div
                  className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-3 py-2"
                  style={{ background: "linear-gradient(0deg,#000000dd,#00000000)" }}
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

      <div className="mt-4 flex h-14 w-full items-center justify-center gap-1.5">
        {pile.map((card, i) => (
          <div
            key={card.vault_item_id}
            className="h-12 w-[34px] overflow-hidden rounded-[5px] border transition-all duration-300"
            style={{
              borderColor: `${card.tier_color}66`,
              transform: `rotate(${(i - (pile.length - 1) / 2) * 4}deg) translateY(${Math.abs(i - (pile.length - 1) / 2) * 1.4}px)`,
              opacity: 0.55 + i * 0.05,
            }}
          >
            <CardImage src={card.image_small} alt={card.name} className="rounded-[5px]" />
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

function CardBack({ glow }: { glow?: string }) {
  return (
    <div
      className="relative aspect-[5/7] w-full overflow-hidden rounded-2xl border border-white/12"
      style={{
        background: "linear-gradient(155deg,#171b28 0%,#0a0c12 55%,#1d2436 100%)",
        boxShadow: glow ? `0 20px 60px -34px ${glow}` : "0 20px 50px -34px #000",
      }}
    >
      <div className="absolute inset-0 opacity-50 [background-image:radial-gradient(circle_at_28%_18%,#7c5cff55,transparent_58%),radial-gradient(circle_at_72%_82%,#22d3ee33,transparent_58%)]" />
      <div className="absolute inset-3 rounded-xl border border-white/8" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
        <span className="font-display text-[11px] font-extrabold uppercase tracking-[0.32em] text-white/45">TCGBet</span>
        <span className="h-px w-10 bg-white/15" />
      </div>
      <div className="pointer-events-none absolute -inset-x-8 -top-16 h-40 rotate-12 bg-gradient-to-b from-white/10 to-transparent blur-xl" />
    </div>
  );
}
