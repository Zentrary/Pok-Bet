"use client";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Build the ordered list of URLs to try for one card scan. TCGdex hosts scans
 * as /{locale}/{serie}/{set}/{localId}/{high|low}.webp, and a scan that is
 * missing in one locale/size often exists in another — so instead of jumping
 * straight to the TCGBET placeholder we walk the full chain: own size/locale
 * variants first, then the other locales (en preferred), then the caller's
 * explicit fallbackSrc. URLs from other CDNs pass through untouched.
 */
export function imageCandidates(src?: string | null, fallbackSrc?: string | null): string[] {
  const out: string[] = [];
  const push = (u?: string | null) => {
    if (u && !out.includes(u)) out.push(u);
  };
  push(src);
  const m = src?.match(/^(https:\/\/assets\.tcgdex\.net\/)([a-z-]+)(\/[^/]+\/[^/]+\/[^/]+)\/(high|low)\.webp$/);
  if (m) {
    const [, host, locale, path, size] = m;
    const otherSize = size === "high" ? "low" : "high";
    push(`${host}${locale}${path}/${otherSize}.webp`);
    for (const loc of ["en", "it", "fr", "de", "es", "pt"]) {
      if (loc === locale) continue;
      push(`${host}${loc}${path}/${size}.webp`);
      push(`${host}${loc}${path}/${otherSize}.webp`);
    }
  }
  push(fallbackSrc);
  return out;
}

export function CardImage({
  src,
  alt,
  className,
  sizes,
  fallbackSrc,
  loading = "lazy",
}: {
  src?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  /** tried after the generated size/locale variants (e.g. high-res scan) */
  fallbackSrc?: string | null;
  /** Visible overlay art should not depend on a scroll event to start loading. */
  loading?: "lazy" | "eager";
}) {
  const candidates = useMemo(() => imageCandidates(src, fallbackSrc), [src, fallbackSrc]);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const current = candidates[idx] ?? null;
  const failed = current === null || idx >= candidates.length;

  return (
    <div className={cn("relative aspect-[5/7] w-full overflow-hidden rounded-lg bg-[#12141b]", className)}>
      {!loaded && !failed && <div className="shimmer absolute inset-0" />}
      {current && !failed ? (
        <img
          src={current}
          alt={alt}
          loading={loading}
          decoding="async"
          sizes={sizes}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setIdx((i) => i + 1);
          }}
          className={cn("h-full w-full object-contain transition-opacity duration-500", loaded ? "opacity-100" : "opacity-0")}
        />
      ) : (
        // Last resort: the card-back design instead of a bare "no scan" plate.
        // Cards whose scan exists in any TCGdex locale never reach this branch.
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
