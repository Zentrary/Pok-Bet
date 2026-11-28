"use client";
import Link from "next/link";
import { PackCover, type CoverPack } from "@/components/pack-cover";
import { Badge } from "@/components/ui";
import { fmt } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

export type PackRow = {
  id: string;
  slug: string;
  name: string;
  name_en: string | null;
  price_points: number;
  cards_per_pack: number;
  status: string;
  cover_mode: string;
  cover_url: string | null;
  set_logo: string | null;
  set_symbol: string | null;
  hero_image: string | null;
  hero_name: string | null;
  series_name: string | null;
  release_date: string | null;
  is_featured: boolean;
};

export function toCover(p: PackRow): CoverPack {
  return {
    slug: p.slug,
    name: p.name,
    name_en: p.name_en,
    cover_mode: p.cover_mode,
    cover_url: p.cover_url,
    config: {
      logo: p.set_logo,
      symbol: p.set_symbol,
      hero_image: p.hero_image,
      hero_name: p.hero_name,
      cards_per_pack: p.cards_per_pack,
    },
  };
}

const statusStyle: Record<string, string> = {
  active: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  paused: "border-amber-400/30 bg-amber-500/10 text-amber-300",
  sold_out: "border-red-400/30 bg-red-500/10 text-red-300",
  draft: "border-white/15 bg-white/5 text-white/60",
  archived: "border-white/10 bg-white/5 text-white/40",
};

export function PackCard({ pack }: { pack: PackRow }) {
  const { t, lang } = useI18n();
  const statusLabel =
    pack.status === "active"
      ? lang === "th" ? "เปิดขาย" : "On sale"
      : pack.status === "paused"
        ? t("pack.paused")
        : pack.status === "sold_out"
          ? t("pack.soldout")
          : t("pack.draft");

  return (
    <Link href={`/packs/${pack.slug}`} className="group block">
      <div className="relative overflow-hidden rounded-2xl border border-white/8 bg-[#0c0e13]/80 p-2.5 transition duration-300 group-hover:-translate-y-1 group-hover:border-white/20 group-hover:shadow-[0_24px_60px_-30px_#7c5cffaa]">
        <PackCover pack={toCover(pack)} />
        <div className="px-1 pt-2.5 pb-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-semibold text-white/90">
                {lang === "th" ? pack.name : pack.name_en || pack.name}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-white/40">
                {pack.series_name || "—"} {pack.release_date ? `· ${pack.release_date.slice(0, 4)}` : ""}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-display text-sm font-bold text-gold">{fmt(pack.price_points)}</div>
              <div className="text-[10px] text-white/35">{t("common.points")}</div>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Badge className={statusStyle[pack.status]}>{statusLabel}</Badge>
            <Badge>{pack.cards_per_pack} {lang === "th" ? "ใบ" : "cards"}</Badge>
          </div>
        </div>
      </div>
    </Link>
  );
}
