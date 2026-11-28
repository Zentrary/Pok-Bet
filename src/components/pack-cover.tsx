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

function hashAccent(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

/**
 * Official-Style Foil Pack Renderer.
 * Composes the real set logo + real hero card artwork + set symbol inside one
 * consistent foil design — used when no official booster artwork is available.
 */
export function PackCover({ pack, className }: { pack: CoverPack; className?: string }) {
  if (pack.cover_mode === "manual" && pack.cover_url) {
    return (
      <div className={cn("relative aspect-[3/4.15] w-full overflow-hidden rounded-2xl bg-[#12141b]", className)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pack.cover_url} alt={pack.name} className="h-full w-full object-cover" loading="lazy" />
      </div>
    );
  }

  const hue = hashAccent(pack.slug);
  const logo = pack.config?.logo;
  const symbol = pack.config?.symbol;
  const hero = pack.config?.hero_image;
  const cardsLine = `${pack.config?.cards_per_pack ?? 10} CARDS`;
  const label = pack.name_en || pack.name;

  return (
    <div
      className={cn("group relative aspect-[3/4.15] w-full overflow-hidden rounded-2xl border border-white/10 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]", className)}
      style={{
        background: `linear-gradient(160deg, hsl(${hue} 55% 12%) 0%, #0d0f15 42%, hsl(${(hue + 40) % 360} 60% 16%) 100%)`,
      }}
    >
      {/* foil sweep */}
      <div className="pointer-events-none absolute inset-0 opacity-70">
        <div className="absolute -inset-x-10 -top-24 h-72 rotate-[18deg] bg-gradient-to-b from-white/20 via-white/0 to-transparent blur-2xl" />
        <div className="absolute inset-y-0 -left-1/3 w-1/2 rotate-12 bg-gradient-to-r from-transparent via-white/12 to-transparent transition-transform duration-700 group-hover:translate-x-24" />
      </div>
      {/* crimped top */}
      <div className="absolute inset-x-0 top-0 h-5 bg-[repeating-linear-gradient(90deg,#ffffff22_0_3px,#ffffff08_3px_6px)] opacity-60" />
      <div className="absolute inset-x-0 bottom-0 h-5 bg-[repeating-linear-gradient(90deg,#ffffff22_0_3px,#ffffff08_3px_6px)] opacity-60" />

      <div className="relative flex h-full flex-col justify-between p-3 sm:p-4">
        <div className="flex items-start justify-between gap-2">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${logo}.webp`} alt={label} className="max-h-10 w-auto max-w-[70%] object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]" loading="lazy" />
          ) : (
            <span className="font-display text-xs font-bold uppercase tracking-wide text-white/80">{label}</span>
          )}
          {symbol && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${symbol}.webp`} alt="" className="h-6 w-6 object-contain opacity-80" loading="lazy" />
          )}
        </div>

        <div className="relative my-1 flex flex-1 items-center justify-center">
          {hero ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={hero}
              alt={pack.config?.hero_name || label}
              loading="lazy"
              className="max-h-full w-auto rotate-[-4deg] rounded-md shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)] ring-1 ring-white/20 transition-transform duration-500 group-hover:rotate-0 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="font-display text-center text-sm text-white/50">{label}</div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="rounded-full border border-white/15 bg-black/40 px-2 py-0.5 text-[9px] font-bold tracking-widest text-white/70">
            {cardsLine}
          </div>
          <div className="text-right text-[9px] font-semibold uppercase tracking-widest text-white/40">TCGBet</div>
        </div>
      </div>
    </div>
  );
}
