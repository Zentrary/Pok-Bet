"use client";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Hand, Star } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { CardBack } from "@/components/card-back";
import { preloadImages } from "@/lib/preload";
import { cn, fmt } from "@/lib/utils";
import type { OpeningCard } from "@/lib/pack-demo";

function tierFx(tier: string) {
  if (tier === "secret") return "fx-frame fx-secret";
  if (tier === "illustration") return "fx-frame fx-illustration";
  if (tier === "ultra") return "fx-frame fx-ultra";
  if (tier === "rare") return "fx-frame fx-rare";
  return "";
}

const FLIP_MS = 560;

/**
 * One card at a time. The card sits face-down in a spotlight, flips on tap and
 * stays readable until the player asks for the next one — no automatic
 * rapid-fire wall of cards.
 */
export function RevealDeck({
  pulls,
  lang,
  cursor,
  isRevealed,
  onFlip,
  onNext,
}: {
  pulls: OpeningCard[];
  lang: string;
  cursor: number;
  isRevealed: (id: string) => boolean;
  onFlip: (card: OpeningCard) => void;
  onNext: () => void;
}) {
  const card = pulls[Math.min(cursor, pulls.length - 1)] as OpeningCard | undefined;
  const [flipping, setFlipping] = useState(false);
  const open = card ? isRevealed(card.reveal_id) : false;

  // warm the next few faces so the flip never lands on a blank card
  useEffect(() => {
    const ahead = pulls.slice(cursor + 1, cursor + 4).map((c) => c.image_large || c.image_small || "");
    void preloadImages(ahead, { timeout: 6000 });
  }, [cursor, pulls]);

  // A new card always starts face-down. Reset during render (React's documented
  // "adjust state when a prop changes" pattern) instead of an effect that renders twice.
  const [flippedFor, setFlippedFor] = useState(card?.reveal_id ?? null);
  if (flippedFor !== (card?.reveal_id ?? null)) {
    setFlippedFor(card?.reveal_id ?? null);
    if (flipping) setFlipping(false);
  }

  const tap = () => {
    if (!card) return;
    if (!open) {
      setFlipping(true);
      onFlip(card);
      window.setTimeout(() => setFlipping(false), FLIP_MS);
      return;
    }
    onNext();
  };

  const revealed = useMemo(() => pulls.filter((p) => isRevealed(p.reveal_id)), [pulls, isRevealed]);
  const behind = pulls.slice(cursor + 1, cursor + 3);
  const aura = card?.tier_color ?? "#7c5cff";
  const rare = card ? ["secret", "illustration", "ultra"].includes(card.tier) : false;

  return (
    <div className="flex h-full w-full flex-col items-center">
      <div className="reveal-stage relative flex w-full flex-1 items-center justify-center [perspective:1600px]">
        <div
          className="pointer-events-none absolute h-[62%] w-[62%] rounded-full blur-[68px] transition-all duration-700"
          style={{
            background: `radial-gradient(circle, ${aura}${rare ? "88" : "55"}, transparent 68%)`,
            transform: open ? "scale(1.2)" : "scale(1)",
            opacity: open ? 1 : 0.55,
          }}
        />

        {behind.map((b, i) => (
          <div
            key={b.reveal_id}
            className="absolute w-[58vw] max-w-[250px] opacity-45 transition-all duration-500"
            style={{
              transform: `translateY(${34 + i * 16}px) scale(${0.94 - i * 0.05}) rotate(${(i + 1) * 2.4}deg)`,
              zIndex: 5 - i,
              filter: "blur(0.4px)",
              maxWidth: "min(250px, max(60px, calc(71.43dvh - 10rem)))",
            }}
          >
            <div className="aspect-[5/7] w-full">
              <CardBack />
            </div>
          </div>
        ))}

        {card && (
          <button
            key={card.reveal_id}
            type="button"
            onClick={tap}
            aria-label={open ? (lang === "th" ? "ใบถัดไป" : "Next card") : card.name}
            className="group relative z-20 w-[72vw] max-w-[300px] cursor-pointer [transform-style:preserve-3d] transition-transform duration-300 active:scale-[0.99]"
            style={{ animation: "card-rise 420ms cubic-bezier(.2,.8,.2,1) both", maxWidth: "min(300px, max(60px, calc(71.43dvh - 10rem)))" }}
          >
            <div
              className="relative aspect-[5/7] w-full [transform-style:preserve-3d]"
              style={{
                transform: open ? "rotateY(180deg)" : "rotateY(0deg)",
                transition: `transform ${FLIP_MS}ms cubic-bezier(.22,.7,.15,1)`,
              }}
            >
              {/* back */}
              <div className="absolute inset-0 [backface-visibility:hidden]">
                <div className="absolute -inset-3 rounded-[22px] bg-gradient-to-b from-white/10 to-transparent opacity-60 blur-lg" />
                <CardBack glow={open ? undefined : aura} />
                {!open && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/75 backdrop-blur">
                      <Hand className="h-3 w-3" />
                      {lang === "th" ? "แตะเพื่อเปิด" : "Tap to open"}
                    </span>
                  </span>
                )}
              </div>

              {/* face */}
              <div
                className={cn(
                  "absolute inset-0 overflow-hidden rounded-2xl border bg-[#0b0d13] [backface-visibility:hidden]",
                  tierFx(card.tier),
                )}
                style={{
                  transform: "rotateY(180deg)",
                  borderColor: `${aura}88`,
                  boxShadow: `0 32px 90px -34px ${aura}, 0 0 50px -20px ${aura}aa`,
                }}
              >
                <CardImage
                  src={card.image_large || card.image_small}
                  fallbackSrc={card.image_small}
                  alt={card.name}
                  loading="eager"
                  className="rounded-2xl"
                />
                {card.tier !== "common" && <div className="pointer-events-none absolute inset-0 holo-shine opacity-25" />}
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: "linear-gradient(115deg, transparent 36%, rgba(255,255,255,0.5) 50%, transparent 64%)",
                    animation: flipping || open ? "fx-shine 900ms ease-out" : undefined,
                    opacity: flipping ? 1 : 0,
                  }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-3 py-2"
                  style={{ background: "linear-gradient(0deg,#000000f0,#00000000)" }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-white">{card.name}</span>
                    <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: aura }}>
                      {lang === "th" ? card.tier_name_th : card.tier_name_en}
                    </span>
                  </span>
                  {card.mode === "real" && (
                    <span className="shrink-0 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold text-gold">
                      {fmt(card.buyback_points)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {open && (
              <span className="pointer-events-none absolute -bottom-11 left-1/2 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white/80 backdrop-blur">
                {lang === "th" ? "แตะอีกครั้ง = ใบถัดไป" : "Tap again for the next card"}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            )}
          </button>
        )}
      </div>

      <div className="mt-3 flex w-full items-center justify-center">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto px-1 pb-1">
          {revealed.slice(-12).map((c) => (
            <div
              key={c.reveal_id}
              className={cn("relative h-12 w-[33px] shrink-0 overflow-hidden rounded-[5px] border", tierFx(c.tier))}
              style={{ borderColor: `${c.tier_color}77`, animation: "float-up 300ms cubic-bezier(.2,.8,.2,1) both" }}
            >
              <CardImage src={c.image_small} alt={c.name} className="rounded-[5px]" />
            </div>
          ))}
        </div>
      </div>

      <p className="mt-1 flex items-center gap-1.5 pb-1 text-[11px] text-white/30">
        <Star className="h-3 w-3 text-gold/70" />
        {lang === "th" ? "เปิดทีละใบ — ภาพชัดทุกใบ" : "One card at a time — every face loads"}
      </p>
    </div>
  );
}
