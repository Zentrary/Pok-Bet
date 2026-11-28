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

function hue(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

export function PackCover({ pack, className, compact = false }: { pack: CoverPack; className?: string; compact?: boolean }) {
  if (pack.cover_mode === "manual" && pack.cover_url) {
    return (
      <div className={cn("relative aspect-[3/4.2] w-full overflow-hidden rounded-xl bg-[#12141b]", className)}>
        
        <img src={pack.cover_url} alt={pack.name} className="h-full w-full object-cover" loading="lazy" />
      </div>
    );
  }

  const h = hue(pack.slug);
  const logo = pack.config?.logo;
  const symbol = pack.config?.symbol;
  const hero = pack.config?.hero_image;
  const cards = pack.config?.cards_per_pack ?? 10;
  const label = pack.name.replace(/^ซอง\s*/, "");

  return (
    <div
      className={cn(
        "relative aspect-[3/4.2] w-full overflow-hidden rounded-xl border border-white/12",
        "shadow-[0_18px_44px_-26px_rgba(0,0,0,0.95)]",
        className,
      )}
      style={{
        background: `linear-gradient(168deg, hsl(${h} 42% 16%) 0%, #0a0c12 46%, hsl(${(h + 26) % 360} 38% 13%) 100%)`,
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.55]"
        style={{
          backgroundImage: `repeating-linear-gradient(115deg, rgba(255,255,255,0.055) 0 1px, transparent 1px 7px)`,
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-[linear-gradient(180deg,rgba(255,255,255,0.16),transparent)]" />
      <div className="pointer-events-none absolute -left-1/3 top-1/4 h-40 w-2/3 rotate-[24deg] bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.11),transparent)] blur-md" />

      <div className="absolute inset-x-0 top-0 h-[6px] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.28)_0_2px,transparent_2px_5px)] opacity-70" />
      <div className="absolute inset-x-0 bottom-0 h-[6px] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.28)_0_2px,transparent_2px_5px)] opacity-70" />

      <div className="relative flex h-full flex-col px-3 pb-3 pt-4">
        <div className="flex items-start justify-between gap-1">
          {logo ? (

            <img
              src={`${logo}.webp`}
              alt={label}
              loading="lazy"
              className={cn("w-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.7)]", compact ? "max-h-6 max-w-[62%]" : "max-h-9 max-w-[68%]")}
            />
          ) : (
            <span className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-white/75">{label}</span>
          )}
          {symbol && (

            <img src={`${symbol}.webp`} alt="" loading="lazy" className={cn("object-contain opacity-70", compact ? "h-4 w-4" : "h-5 w-5")} />
          )}
        </div>

        <div className="relative mt-2 flex flex-1 items-center justify-center">
          {hero ? (

            <img
              src={hero}
              alt={pack.config?.hero_name ?? label}
              loading="lazy"
              className="max-h-[74%] w-auto rotate-[-3deg] rounded-[3px] shadow-[0_12px_26px_-10px_rgba(0,0,0,0.95)] ring-1 ring-white/25 transition-transform duration-500 group-hover:rotate-0"
            />
          ) : (
            <span className="font-display text-center text-[11px] leading-tight text-white/55">{label}</span>
          )}
        </div>

        <div className="relative mt-1">
          <div className="truncate font-display text-[11px] font-bold leading-tight text-white/90">
            {pack.name_en || label}
          </div>
          <div className="mt-1 flex items-center justify-between gap-1">
            <span className="rounded-[3px] border border-white/15 px-1.5 py-[1px] text-[8px] font-bold uppercase tracking-[0.14em] text-white/60">
              {cards} {cards > 1 ? "CARDS" : "CARD"}
            </span>
            <span className="font-display text-[8px] font-bold uppercase tracking-[0.18em] text-white/35">TCGBet</span>
          </div>
        </div>
      </div>
    </div>
  );
}
