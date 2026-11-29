"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function CardImage({
  src,
  alt,
  className,
  sizes,
  fallbackSrc,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  /** tried automatically when the main scan 404s (e.g. high-res → low-res) */
  fallbackSrc?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [used, setUsed] = useState<string | null>(null);
  const current = used ?? src ?? null;

  return (
    <div className={cn("relative aspect-[5/7] w-full overflow-hidden rounded-lg bg-[#12141b]", className)}>
      {!loaded && !failed && <div className="shimmer absolute inset-0" />}
      {current && !failed ? (

        <img
          src={current}
          alt={alt}
          loading="lazy"
          decoding="async"
          sizes={sizes}
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (fallbackSrc && current !== fallbackSrc) {
              setUsed(fallbackSrc);
              setLoaded(false);
            } else {
              setFailed(true);
            }
          }}
          className={cn("h-full w-full object-contain transition-opacity duration-500", loaded ? "opacity-100" : "opacity-0")}
        />
      ) : (
        // last-resort fallback: the generated card-back design instead of a bare
        // "no scan" plate — every card in the DB now ships a real image, so this
        // should never be the thing the player actually sees
        <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[radial-gradient(120%_90%_at_50%_0%,#182a56_0%,#0d1836_45%,#060a16_100%)] p-2 text-center">
          <div className="pointer-events-none absolute inset-[6%] rounded-[10px] border border-gold/25" />
          <div className="pointer-events-none absolute inset-[9%] rounded-[8px] border border-gold/12" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[52%] w-[52%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[conic-gradient(from_0deg,rgba(56,189,248,0.4),rgba(124,92,255,0.35),rgba(245,194,75,0.3),rgba(56,189,248,0.4))] opacity-40 blur-md" />
          <span className="font-display text-[9px] font-black tracking-[0.18em] text-gold/75">TCGBET</span>
          <span className="mt-1 line-clamp-3 px-1 text-[11px] font-medium text-white/70">{alt}</span>
        </div>
      )}
    </div>
  );
}
