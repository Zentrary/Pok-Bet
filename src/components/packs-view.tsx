"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownWideNarrow, Search, SlidersHorizontal } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Input, Skeleton, Button, Badge } from "@/components/ui";
import { PackCard, type PackRow } from "@/components/pack-card";
import { cn } from "@/lib/utils";

const PAGE = 36;

type SortKey = "new" | "old" | "price" | "featured";

export default function PacksView({ initialPacks = null }: { initialPacks?: PackRow[] | null }) {
  const { t, lang } = useI18n();
  const [all, setAll] = useState<PackRow[] | null>(initialPacks);
  const [q, setQ] = useState("");
  const [series, setSeries] = useState("all");
  const [sort, setSort] = useState<SortKey>("new");
  const [status, setStatus] = useState<"sellable" | "all">("sellable");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_packs")
        .select("id,slug,name,name_en,price_points,cards_per_pack,status,cover_mode,cover_url,set_logo,set_symbol,hero_image,hero_name,series_name,release_date,is_featured,sort_order,set_id")
        .neq("status", "archived")
        .limit(500);
      if (data && data.length) setAll(data as PackRow[]);
    };
    void load();
  }, []);

  const seriesList = useMemo(() => {
    const s = new Set<string>();
    (all ?? []).forEach((p) => p.series_name && s.add(p.series_name));
    return Array.from(s).sort();
  }, [all]);

  const filtered = useMemo(() => {
    if (!all) return [];
    let rows = all;
    if (status === "sellable") rows = rows.filter((p) => p.status === "active");
    if (series !== "all") rows = rows.filter((p) => p.series_name === series);
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter(
        (p) =>
          p.name.toLowerCase().includes(needle) ||
          (p.name_en ?? "").toLowerCase().includes(needle) ||
          (p.hero_name ?? "").toLowerCase().includes(needle) ||
          (p.series_name ?? "").toLowerCase().includes(needle),
      );
    }
    const sorted = [...rows];
    if (sort === "price") sorted.sort((a, b) => a.price_points - b.price_points);
    else if (sort === "featured") sorted.sort((a, b) => Number(b.is_featured) - Number(a.is_featured));
    else if (sort === "old") sorted.sort((a, b) => (a.release_date ?? "").localeCompare(b.release_date ?? ""));
    else sorted.sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
    return sorted;
  }, [all, q, series, sort, status]);

  const chip = (active: boolean) =>
    cn(
      "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap",
      active
        ? "border-violet-400/60 bg-violet-500/20 text-white"
        : "border-white/10 bg-white/5 text-white/55 hover:border-white/20 hover:text-white",
    );

  const sortOptions: { key: SortKey; th: string; en: string }[] = [
    { key: "new", th: "ใหม่→เก่า", en: "Newest" },
    { key: "old", th: "เก่า→ใหม่", en: "Oldest" },
    { key: "price", th: "ราคาน้อย→มาก", en: "Price low→high" },
    { key: "featured", th: "แนะนำ", en: "Featured" },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{t("packs.title")}</h1>
        <div className="flex items-center gap-2 text-xs text-white/40">
          <Badge>{filtered.length} {lang === "th" ? "ซอง" : "packs"}</Badge>
          {all && <Badge>{all.length} {lang === "th" ? "ในระบบ" : "total"}</Badge>}
        </div>
      </div>

      <div className="relative mt-5">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("packs.search.ph")} className="pl-9" />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button type="button" onClick={() => setStatus("sellable")} className={chip(status === "sellable")}>
            {lang === "th" ? "เปิดขาย" : "On sale"}
          </button>
          <button type="button" onClick={() => setStatus("all")} className={chip(status === "all")}>
            {lang === "th" ? "ทั้งหมด" : "All"}
          </button>
          <span className="mx-1 h-4 w-px shrink-0 bg-white/10" aria-hidden />
          <button type="button" onClick={() => setSeries("all")} className={chip(series === "all")}>
            {lang === "th" ? "ทุกซีรีส์" : "All series"}
          </button>
          {seriesList.map((s) => (
            <button key={s} type="button" onClick={() => setSeries(s)} className={chip(series === s)}>
              {s}
            </button>
          ))}
          <span className="mx-1 h-4 w-px shrink-0 bg-white/10" aria-hidden />
          {sortOptions
            .filter((o) => o.key !== "new" && o.key !== "old")
            .map((o) => (
              <button key={o.key} type="button" onClick={() => setSort(o.key)} className={chip(sort === o.key)}>
                {lang === "th" ? o.th : o.en}
              </button>
            ))}
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-black/30 p-1" role="group" aria-label={lang === "th" ? "เรียงลำดับ" : "Sort"}>
          <ArrowDownWideNarrow className="ml-1.5 h-3.5 w-3.5 text-white/40" aria-hidden />
          <button
            type="button"
            onClick={() => setSort("new")}
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap",
              sort === "new" ? "bg-violet-500/30 text-white" : "text-white/50 hover:text-white",
            )}
          >
            {lang === "th" ? "ใหม่→เก่า" : "Newest"}
          </button>
          <button
            type="button"
            onClick={() => setSort("old")}
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap",
              sort === "old" ? "bg-violet-500/30 text-white" : "text-white/50 hover:text-white",
            )}
          >
            {lang === "th" ? "เก่า→ใหม่" : "Oldest"}
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {!all
          ? Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4.9] w-full rounded-2xl" />)
          : filtered.slice(0, limit).map((p) => <PackCard key={p.id} pack={p} />)}
      </div>

      {all && filtered.length === 0 && (
        <div className="mt-16 text-center text-sm text-white/40">
          <SlidersHorizontal className="mx-auto mb-3 h-8 w-8 opacity-40" />
          {lang === "th" ? "ไม่พบซองที่ตรงกับตัวกรอง ลองล้างตัวกรองดู" : "No packs match your filters."}
        </div>
      )}

      {all && filtered.length > limit && (
        <div className="mt-8 flex justify-center">
          <Button variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
            {lang === "th" ? "โหลดเพิ่ม" : "Load more"}
          </Button>
        </div>
      )}
    </div>
  );
}
