"use client";
import { useEffect, useMemo, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Input, Select, Skeleton, Button, Badge } from "@/components/ui";
import { PackCard, type PackRow } from "@/components/pack-card";

const PAGE = 36;

export default function PacksView({ initialPacks = null }: { initialPacks?: PackRow[] | null }) {
  const { t, lang } = useI18n();
  const [all, setAll] = useState<PackRow[] | null>(initialPacks);
  const [q, setQ] = useState("");
  const [series, setSeries] = useState("all");
  const [sort, setSort] = useState("new");
  const [status, setStatus] = useState("sellable");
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
    if (status === "all") rows = rows;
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
    else sorted.sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
    return sorted;
  }, [all, q, series, sort, status]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{t("packs.title")}</h1>
          <p className="mt-1.5 text-sm text-white/45">{t("packs.sub")}</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-white/40">
          <Badge>{filtered.length} {lang === "th" ? "ซอง" : "packs"}</Badge>
          {all && <Badge>{all.length} {lang === "th" ? "ในระบบ" : "total"}</Badge>}
        </div>
      </div>

      <div className="mt-6 grid gap-2 sm:grid-cols-[1fr_180px_170px_150px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("packs.search.ph")} className="pl-9" />
        </div>
        <Select value={series} onChange={(e) => setSeries(e.target.value)}>
          <option value="all">{t("common.all")}</option>
          {seriesList.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">{t("packs.sort.new")}</option>
          <option value="price">{t("packs.sort.price")}</option>
          <option value="featured">{t("packs.sort.featured")}</option>
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="sellable">{lang === "th" ? "เปิดขาย" : "On sale"}</option>
          <option value="all">{lang === "th" ? "ทุกสถานะ" : "All statuses"}</option>
        </Select>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
