"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function CardImage({
  src,
  alt,
  className,
  sizes,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  return (
    <div className={cn("relative aspect-[5/7] w-full overflow-hidden rounded-lg bg-[#12141b]", className)}>
      {!loaded && !failed && <div className="shimmer absolute inset-0" />}
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          sizes={sizes}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn("h-full w-full object-contain transition-opacity duration-500", loaded ? "opacity-100" : "opacity-0")}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#1a1d27] to-[#0e1016] p-2 text-center">
          <span className="text-[10px] uppercase tracking-wide text-white/30">no scan</span>
          <span className="line-clamp-3 text-[11px] font-medium text-white/60">{alt}</span>
        </div>
      )}
    </div>
  );
}
