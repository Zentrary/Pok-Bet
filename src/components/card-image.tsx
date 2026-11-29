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
        <div className="relative flex h-full w-full flex-col items-center justify-center gap-1.5 overflow-hidden bg-[radial-gradient(120%_90%_at_50%_0%,#182a56_0%,#0d1836_45%,#060a16_100%)] p-2 text-center">
          <div className="pointer-events-none absolute inset-[6%] rounded-[10px] border border-gold/25" />
          <div className="pointer-events-none absolute inset-[9%] rounded-[8px] border border-gold/12" />
          <span className="font-display text-[9px] font-black tracking-[0.18em] text-gold/75">TCGBET</span>
          <span className="text-[9px] uppercase tracking-wide text-white/30">no scan</span>
          <span className="line-clamp-3 text-[11px] font-medium text-white/70">{alt}</span>
        </div>
      )}
    </div>
  );
}
