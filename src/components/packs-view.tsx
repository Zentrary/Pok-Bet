"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownWideNarrow, ChevronLeft, ChevronRight, Images, Layers, Package, Search, SlidersHorizontal } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Input, Skeleton, Badge, Card } from "@/components/ui";
import { PackCard, type PackRow } from "@/components/pack-card";
import { cn, fmt } from "@/lib/utils";

const PER_PAGE = 25;

type SortKey = "new" | "old" | "price" | "featured";

export default function PacksView({ initialPacks = null }: { initialPacks?: PackRow[] | null }) {
  const { t, lang } = useI18n();
  const [all, setAll] = useState<PackRow[] | null>(initialPacks);
  const [q, setQ] = useState("");
  const [series, setSeries] = useState("all");
  const [sort, setSort] = useState<SortKey>("new");
  const [status, setStatus] = useState<"sellable" | "all">("sellable");
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<{ packs: number; sets: number; cards: number } | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_packs")
        .select("id,slug,name,name_en,price_points,cards_per_pack,status,cover_mode,cover_url,set_logo,set_symbol,hero_image,hero_name,series_name,release_date,is_featured,sort_order,set_id")
        .neq("status", "archived")
        .limit(500);
      if (data && data.length) setAll(data as PackRow[]);
      const { data: s } = await supabase.rpc("tcg_public_stats");
      if (s) setStats({ packs: Number(s.packs ?? 0), sets: Number(s.sets ?? 0), cards: Number(s.cards ?? 0) });
    };
    void load();
  }, []);

  const seriesList = useMemo(() => {
    const counts = new Map<string, number>();
    (all ?? []).forEach((p) => {
      if (!p.series_name) return;
      counts.set(p.series_name, (counts.get(p.series_name) ?? 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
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

  const pageCount = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(Math.max(1, page), pageCount);

  const gridRef = useRef<HTMLDivElement>(null);
  const goToPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), pageCount));
    requestAnimationFrame(() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };


  // Horizontal chip strip: mouse wheel scrolls sideways on desktop.
  const chipRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chipRowRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const nudgeChips = (dir: 1 | -1) => chipRowRef.current?.scrollBy({ left: dir * 280, behavior: "smooth" });

  const chip = (active: boolean) =>
    cn(
      "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap",
      active
        ? "border-transparent bg-gradient-to-r from-violet-500/45 to-cyan-500/35 text-white shadow-[0_0_16px_-4px_rgba(124,92,255,0.75)] ring-1 ring-violet-400/40"
        : "border-white/10 bg-white/[0.04] text-white/50 hover:border-white/25 hover:text-white",
    );

  const sortOptions: { key: SortKey; th: string; en: string }[] = [
    { key: "new", th: "ใหม่สุด", en: "Newest" },
    { key: "old", th: "เก่าสุด", en: "Oldest" },
    { key: "price", th: "ราคา", en: "Price" },
    { key: "featured", th: "แนะนำ", en: "Featured" },
  ];

  const pageItems = useMemo(() => {
    const nums: number[] = [];
    const from = Math.max(1, safePage - 2);
    const to = Math.min(pageCount, from + 4);
    for (let i = Math.max(1, to - 4); i <= to; i++) nums.push(i);
    return nums;
  }, [safePage, pageCount]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{t("packs.title")}</h1>
        <div className="flex items-center gap-2 text-xs text-white/40">
          <Badge>{filtered.length} {lang === "th" ? "ซอง" : "packs"}</Badge>
        </div>
      </div>

      {/* catalog size at a glance: packs on sale, card sets, and every card in the database */}
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {[
          { icon: Package, label: lang === "th" ? "ซองในระบบ" : "Packs", value: stats ? fmt(stats.packs) : "—" },
          { icon: Layers, label: lang === "th" ? "ชุดการ์ด" : "Card sets", value: stats ? fmt(stats.sets) : "—" },
          { icon: Images, label: lang === "th" ? "การ์ดทั้งหมด" : "All cards", value: stats ? fmt(stats.cards) : "—" },
        ].map((s) => (
          <Card key={s.label} className="flex items-center gap-2.5 p-3 sm:gap-3 sm:p-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-violet">
              <s.icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-base font-bold tabular-nums sm:text-lg">{s.value}</div>
              <div className="truncate text-[10px] text-white/40 sm:text-[11px]">{s.label}</div>
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder={t("packs.search.ph")}
            className="pl-9"
          />
        </div>
        <div
          className="flex shrink-0 items-center gap-0.5 self-start rounded-xl border border-white/10 bg-black/30 p-1 sm:self-auto"
          role="group"
          aria-label={lang === "th" ? "เรียงลำดับ" : "Sort"}
        >
          <ArrowDownWideNarrow className="ml-1.5 mr-0.5 h-3.5 w-3.5 shrink-0 text-white/40" aria-hidden />
          {sortOptions.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => {
                setSort(o.key);
                setPage(1);
              }}
              className={cn(
                "rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap",
                sort === o.key
                  ? "bg-gradient-to-r from-violet-500/45 to-cyan-500/30 text-white shadow-[0_0_14px_-4px_rgba(124,92,255,0.7)]"
                  : "text-white/45 hover:text-white",
              )}
            >
              {lang === "th" ? o.th : o.en}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2.5 flex items-center gap-1">
        <button
          type="button"
          onClick={() => nudgeChips(-1)}
          aria-label={lang === "th" ? "เลื่อนซ้าย" : "Scroll left"}
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/55 transition hover:border-white/20 hover:text-white sm:flex"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div
          ref={chipRowRef}
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-14px),transparent)] [&::-webkit-scrollbar]:hidden"
        >
          <button type="button" onClick={() => { setStatus("sellable"); setPage(1); }} className={chip(status === "sellable")}>
            {lang === "th" ? "เปิดขาย" : "On sale"}
          </button>
          <button type="button" onClick={() => { setStatus("all"); setPage(1); }} className={chip(status === "all")}>
            {lang === "th" ? "ทั้งหมด" : "All"}
          </button>
          <span className="mx-1 h-4 w-px shrink-0 bg-white/15" aria-hidden />
          <button type="button" onClick={() => { setSeries("all"); setPage(1); }} className={chip(series === "all")}>
            {lang === "th" ? "ทุกซีรีส์" : "All series"}
          </button>
          {seriesList.map(([s, n]) => (
            <button key={s} type="button" onClick={() => { setSeries(s); setPage(1); }} className={chip(series === s)}>
              {s}
              <span className={cn("ml-1.5 rounded-full px-1.5 py-[1px] text-[9px] font-bold tabular-nums", series === s ? "bg-black/30 text-white/80" : "bg-white/10 text-white/40")}>
                {n}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => nudgeChips(1)}
          aria-label={lang === "th" ? "เลื่อนขวา" : "Scroll right"}
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/55 transition hover:border-white/20 hover:text-white sm:flex"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div ref={gridRef} className="mt-4 grid grid-cols-2 gap-3 scroll-mt-24 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {!all
          ? Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4.9] w-full rounded-2xl" />)
          : filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE).map((p) => <PackCard key={p.id} pack={p} />)}
      </div>

      {all && filtered.length === 0 && (
        <div className="mt-16 text-center text-sm text-white/40">
          <SlidersHorizontal className="mx-auto mb-3 h-8 w-8 opacity-40" />
          {lang === "th" ? "ไม่พบซองที่ตรงกับตัวกรอง ลองล้างตัวกรองดู" : "No packs match your filters."}
        </div>
      )}

      {all && pageCount > 1 && (
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => goToPage(safePage - 1)}
            disabled={safePage === 1}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
            aria-label={lang === "th" ? "หน้าก่อน" : "Previous page"}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          {pageItems[0] > 1 && <span className="px-1 text-sm text-white/35">…</span>}
          {pageItems.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => goToPage(n)}
              className={cn(
                "h-9 min-w-9 rounded-lg border px-2 text-sm font-semibold transition",
                n === safePage
                  ? "border-violet-400/60 bg-violet-500/20 text-white"
                  : "border-white/10 bg-white/5 text-white/55 hover:border-white/25 hover:text-white",
              )}
            >
              {n}
            </button>
          ))}
          {pageItems[pageItems.length - 1] < pageCount && <span className="px-1 text-sm text-white/35">…</span>}
          <button
            type="button"
            onClick={() => goToPage(safePage + 1)}
            disabled={safePage === pageCount}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
            aria-label={lang === "th" ? "หน้าถัดไป" : "Next page"}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="ml-2 text-xs text-white/40">
            {lang === "th" ? `หน้า ${safePage} / ${pageCount}` : `Page ${safePage} / ${pageCount}`}
          </span>
        </div>
      )}
    </div>
  );
}
