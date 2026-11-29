"use client";
import { cn } from "@/lib/utils";

export type CoverPack = {
  slug: string;
  name: string;
  name_en: string | null;
  cover_mode: string;
  cover_url: string | null;
  era_label?: string | null;
  config?: {
    logo?: string | null;
    symbol?: string | null;
    hero_image?: string | null;
    hero_name?: string | null;
    cards_per_pack?: number;
  } | null;
};

/** TCGdex asset URLs sometimes arrive without a file extension — add .webp so they actually load. */
function asset(url?: string | null): string | null {
  if (!url) return null;
  const clean = url.trim();
  if (!clean) return null;
  if (clean.startsWith("/")) return clean;
  return /\.(webp|png|jpe?g|gif|svg|avif)$/i.test(clean) ? clean : `${clean}.webp`;
}

function hue(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

/**
 * Booster pack cover.
 * - `manual` + cover_url  -> real product photo (full bleed)
 * - otherwise             -> sealed-foil wrapper rendered from the set art:
 *                            logo forward, crimped edges, holo sweep, no card pasted in the middle.
 */
export function PackCover({ pack, className, compact = false }: { pack: CoverPack; className?: string; compact?: boolean }) {
  if ((pack.cover_mode === "manual" || pack.cover_mode === "image") && pack.cover_url) {
    return (
      <div className={cn("relative aspect-[3/4.2] w-full overflow-hidden rounded-xl bg-[#0b0d13]", className)}>
        <img src={pack.cover_url} alt={pack.name} className="h-full w-full object-cover" loading="lazy" />
        <div className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/15" />
        <div className="pointer-events-none absolute inset-0 rounded-xl shadow-[inset_0_-40px_60px_-30px_rgba(0,0,0,0.8)]" />
      </div>
    );
  }

  const h = hue(pack.slug);
  const logo = asset(pack.config?.logo);
  const symbol = asset(pack.config?.symbol);
  const hero = asset(pack.config?.hero_image);
  const cards = pack.config?.cards_per_pack ?? 10;
  const title = (pack.name_en || pack.name).replace(/\s*Booster$/i, "").replace(/^ซอง\s*/, "");
  const accent = `hsl(${h} 85% 62%)`;
  const accent2 = `hsl(${(h + 45) % 360} 85% 62%)`;

  return (
    <div
      className={cn(
        "relative aspect-[3/4.2] w-full overflow-hidden rounded-[10px] border border-white/15",
        "shadow-[0_26px_60px_-28px_rgba(0,0,0,0.95)]",
        className,
      )}
      style={{ background: "#07090f" }}
    >
      {/* real sealed-foil wrapper, recoloured per set */}
      <img
        src="/foil-pack.jpg"
        alt=""
        aria-hidden
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ filter: `hue-rotate(${h}deg) saturate(1.15) contrast(1.05)` }}
      />
      <div
        className="pointer-events-none absolute inset-0 mix-blend-soft-light"
        style={{ background: `radial-gradient(120% 70% at 50% 20%, ${accent}55, transparent 62%)` }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(3,5,10,0.72)_0%,rgba(3,5,10,0.12)_26%,rgba(3,5,10,0.08)_52%,rgba(3,5,10,0.78)_88%,rgba(3,5,10,0.92)_100%)]" />

      <div className="relative flex h-full flex-col items-center px-3 pb-4 pt-6 text-center">
        {/* set logo */}
        <div className="flex w-full items-center justify-center">
          <span className="sr-only">{title}</span>
          <span
            aria-hidden
            className="font-display text-[13px] font-extrabold uppercase leading-tight tracking-[0.12em] text-white/95 drop-shadow"
            style={{ display: logo ? "none" : undefined }}
          >
            {title}
          </span>
          {logo && (
            <img
              src={logo}
              alt=""
              aria-hidden
              onError={(e) => {
                const el = e.currentTarget;
                el.style.display = "none";
                const fallback = el.previousElementSibling as HTMLElement | null;
                if (fallback) fallback.style.display = "";
              }}
              className="max-h-[22%] w-[88%] object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.75)]"
              loading="lazy"
            />
          )}
        </div>

        {!compact && (
          <div className="mt-1 flex items-center gap-1.5 rounded-full bg-black/30 px-2 py-0.5 backdrop-blur-sm">
            {symbol && (
              <img
                src={symbol}
                alt=""
                aria-hidden
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="h-3 w-3 object-contain opacity-85"
                loading="lazy"
              />
            )}
            <span className="text-[7px] font-bold uppercase tracking-[0.26em] text-white/60">Trading Card Game</span>
          </div>
        )}

        <div className="mt-auto flex w-full flex-col items-center gap-1.5">
          <div
            className="rounded-[5px] px-2.5 py-1 shadow-[0_6px_18px_-8px_rgba(0,0,0,0.9)]"
            style={{ background: `linear-gradient(180deg, ${accent}dd, ${accent2}aa)`, color: "#0a0c12" }}
          >
            <span className="font-display text-[10px] font-black uppercase tracking-[0.14em]">
              {cards} cards
            </span>
          </div>
          <div className="w-full rounded-[4px] bg-black/60 px-2 py-1 backdrop-blur-sm">
            <div className="truncate text-[9px] font-bold text-white/85">{title}</div>
            <div className="text-[7px] font-semibold uppercase tracking-[0.28em] text-white/45">Sealed · TCGBet</div>
          </div>
        </div>
      </div>
    </div>
  );
}
