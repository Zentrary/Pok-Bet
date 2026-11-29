"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { PACK_ART_SLUGS, packArtUrl } from "@/lib/pack-art";

export type PackCoverStyle = "photo" | "generated";

let cachedStyle: PackCoverStyle | undefined;

/** admin-controlled pack art style (tcg_settings.pack_cover_style) — photo by default */
export function usePackCoverStyle(): PackCoverStyle {
  const [style, setStyle] = useState<PackCoverStyle>(cachedStyle ?? "photo");
  useEffect(() => {
    if (cachedStyle !== undefined) return;
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .eq("key", "pack_cover_style")
      .maybeSingle()
      .then(({ data }) => {
        const value = String(data?.value ?? "").replace(/^"|"$/g, "");
        cachedStyle = value === "generated" ? "generated" : "photo";
        setStyle(cachedStyle);
      });
  }, []);
  return style;
}

export type CoverPack = {
  slug: string;
  name: string;
  name_en: string | null;
  config?: {
    logo?: string | null;
    symbol?: string | null;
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

function cleanTitle(raw: string) {
  return raw
    .replace(/^ซอง\s*/, "")
    .replace(/\s*(booster(\s*pack)?|pack|ซอง)\s*$/i, "")
    .trim() || raw;
}

const crimpStyle: React.CSSProperties = {
  height: "max(7px, 4.5cqw)",
  flexShrink: 0,
  background:
    "repeating-linear-gradient(90deg, rgba(255,255,255,0.34) 0 max(3px,1cqw), rgba(0,0,0,0.35) max(3px,1cqw) max(6px,2cqw))",
  boxShadow:
    "inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(0,0,0,0.5), 0 2px 6px rgba(0,0,0,0.35)",
};

/**
 * Sealed booster-pack cover — one consistent generated design for every pack.
 * Foil wrapper recoloured per set; identity is the set logo (or the set name in
 * large metallic type) — no pasted card art, no product photos.
 * Type scales with the real cover width via container-query units.
 */
export function PackCover({ pack, className }: { pack: CoverPack; className?: string }) {
  const h = hue(pack.slug);
  const style = usePackCoverStyle();
  const logo = asset(pack.config?.logo);
  const symbol = asset(pack.config?.symbol);
  const cards = pack.config?.cards_per_pack ?? 10;
  const title = cleanTitle(pack.name_en || pack.name);
  const [logoOk, setLogoOk] = useState(Boolean(logo));
  const [foilOk, setFoilOk] = useState(true);
  const [photoOk, setPhotoOk] = useState(true);
  const accent = `hsl(${h} 85% 62%)`;
  const accent2 = `hsl(${(h + 50) % 360} 90% 66%)`;

  // Real booster-pack photography first, generated design as fallback.
  // Admin can force the generated design via tcg_settings.pack_cover_style = "generated".
  const hasPhoto = style === "photo" && PACK_ART_SLUGS.has(pack.slug) && photoOk;

  return (
    <div
      className={cn(
        "relative aspect-[3/4.2] w-full overflow-hidden rounded-[10px] border border-white/15",
        "shadow-[0_26px_60px_-28px_rgba(0,0,0,0.95)]",
        className,
      )}
      style={{
        containerType: "inline-size",
        background: `radial-gradient(120% 80% at 50% 12%, ${accent}40, transparent 60%), linear-gradient(165deg, #171b26 0%, #0a0d14 55%, #10141d 100%)`,
      }}
    >
      {hasPhoto && (
        <img
          src={packArtUrl(pack.slug)}
          alt={title}
          onError={() => setPhotoOk(false)}
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
        />
      )}
      {!hasPhoto && (
      <>
      {/* recoloured foil wrapper */}
      {foilOk && (
        <img
          src="/foil-pack.jpg"
          alt=""
          aria-hidden
          loading="lazy"
          onError={() => setFoilOk(false)}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ filter: `hue-rotate(${h}deg) saturate(1.1) contrast(1.06)` }}
        />
      )}
      {/* tint + diagonal sheen + legibility gradient */}
      <div
        className="pointer-events-none absolute inset-0 mix-blend-soft-light"
        style={{ background: `radial-gradient(120% 70% at 50% 22%, ${accent}55, transparent 62%)` }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-60 mix-blend-screen"
        style={{
          background:
            "linear-gradient(112deg, transparent 26%, rgba(255,255,255,0.09) 42%, rgba(255,255,255,0.02) 55%, transparent 72%)",
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(3,5,10,0.55)_0%,rgba(3,5,10,0.08)_30%,rgba(3,5,10,0.12)_58%,rgba(3,5,10,0.82)_100%)]" />

      <div className="relative flex h-full flex-col">
        {/* crimped top seal */}
        <div style={crimpStyle} aria-hidden />
        <div className="h-px w-full shrink-0 bg-white/15" aria-hidden />

        {/* identity: set logo or set name — exactly one */}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-[7cqw] text-center">
          {logo && logoOk ? (
            <img
              src={logo}
              alt={title}
              onError={() => setLogoOk(false)}
              className="max-h-[46%] w-[86%] object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.8)]"
              loading="lazy"
            />
          ) : (
            <div className="flex w-full flex-col items-center gap-[2.5cqw]">
              <span
                className="font-display font-black uppercase leading-[1.14] text-balance break-words drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]"
                style={{
                  fontSize: "clamp(15px, 10.5cqw, 40px)",
                  letterSpacing: "0.05em",
                  backgroundImage: `linear-gradient(180deg, #ffffff 0%, #eef2fa 38%, #aeb7ca 62%, #f4f7fc 100%)`,
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  color: "transparent",
                }}
              >
                {title}
              </span>
              <span
                aria-hidden
                className="h-[3px] w-[46%] rounded-full"
                style={{ background: `linear-gradient(90deg, transparent, ${accent2}, transparent)` }}
              />
            </div>
          )}

          <div
            className="mt-[4cqw] flex items-center gap-[1.6cqw] rounded-lg border border-white/15 bg-black/35 px-[4cqw] py-[1.6cqw] backdrop-blur-sm"
            style={{ maxWidth: "92%" }}
          >
            {symbol && (
              <img
                src={symbol}
                alt=""
                aria-hidden
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="object-contain opacity-85"
                style={{ height: "max(8px, 3.4cqw)", width: "max(8px, 3.4cqw)" }}
                loading="lazy"
              />
            )}
            <span
              className="font-bold uppercase text-white/65"
              style={{ fontSize: "max(6px, 3.1cqw)", letterSpacing: "0.3em" }}
            >
              Trading Card Game
            </span>
          </div>
        </div>

        {/* meta strip */}
        <div className="mx-auto mb-[4.5cqw] flex w-[84%] items-center justify-between rounded-[5px] border border-white/10 bg-black/55 px-[3.5cqw] py-[2.2cqw] backdrop-blur-sm">
          <span
            className="font-display font-black uppercase"
            style={{ fontSize: "max(7px, 3.8cqw)", letterSpacing: "0.14em", color: accent2 }}
          >
            {cards} cards
          </span>
          <span
            className="font-semibold uppercase text-white/50"
            style={{ fontSize: "max(6px, 3cqw)", letterSpacing: "0.26em" }}
          >
            Sealed · TCGBet
          </span>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
