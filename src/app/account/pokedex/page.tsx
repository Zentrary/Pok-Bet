"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type SetIndex = {
  set_id: string;
  set_name: string;
  series_id: string;
  series_name: string;
  series_sort: number;
  release_date: string | null;
  symbol_url: string | null;
  total: number | null;
  card_count: number;
  species_count: number;
};

type SetProgress = { set_id: string; species_owned: number; last_at: string | null };

type CardRow = {
  card_id: string;
  species: string;
  rarity: string | null;
  rarity_tier: string | null;
  image_small: string | null;
  image_large: string | null;
  market_price_thb: number | null;
  buyback_points: number | null;
  is_chase: boolean | null;
};

const CARDS_PER_PAGE = 60;

type SetSort = "release-desc" | "release-asc" | "progress" | "name";
type CardSort = "price-desc" | "owned-desc" | "owned-asc" | "name";

export default function CollectionBookPage() {
  const { lang, t } = useI18n();
  const { profile } = useAuth();
  const th = lang === "th";

  const [tab, setTab] = useState<"mine" | "all">("mine");
  const [sets, setSets] = useState<SetIndex[] | null>(null);
  const [progress, setProgress] = useState<Map<string, SetProgress>>(new Map());
  const [owned, setOwned] = useState<Map<string, number>>(new Map());
  const [speciesTotal, setSpeciesTotal] = useState(0);
  const [totalOwnedCards, setTotalOwnedCards] = useState(0);

  const [setSort, setSetSort] = useState<SetSort>("release-desc");
  const [q, setQ] = useState("");

  const [openSet, setOpenSet] = useState<SetIndex | null>(null);
  const [cards, setCards] = useState<CardRow[] | null>(null);
  const [cardSort, setCardSort] = useState<CardSort>("price-desc");
  const [cardQ, setCardQ] = useState("");
  const [cardPage, setCardPage] = useState(1);

  useEffect(() => {
    if (!profile) return;
    void supabase
      .from("tcg_v_set_index")
      .select("set_id,set_name,series_id,series_name,series_sort,release_date,symbol_url,total,card_count,species_count")
      .then(({ data }) => setSets((data as SetIndex[]) ?? []));
    void supabase
      .from("tcg_v_user_set_progress")
      .select("set_id,species_owned,last_at")
      .eq("user_id", profile.id)
      .then(({ data }) => {
        const m = new Map<string, SetProgress>();
        (data as SetProgress[]).forEach((r) => m.set(r.set_id, r));
        setProgress(m);
      });
    void supabase
      .from("tcg_v_user_species")
      .select("species,owned,last_at")
      .eq("user_id", profile.id)
      .order("owned", { ascending: false })
      .limit(3000)
      .then(({ data }) => {
        const rows = (data as { species: string; owned: number; last_at: string | null }[]) ?? [];
        const m = new Map<string, number>();
        let cards = 0;
        rows.forEach((r) => {
          m.set(r.species, r.owned);
          cards += r.owned;
        });
        setOwned(m);
        setTotalOwnedCards(cards);
      });
    void supabase
      .from("tcg_v_species")
      .select("species", { count: "exact", head: true })
      .then(({ count }) => setSpeciesTotal(count ?? 0));
  }, [profile]);

  const progressOf = (s: SetIndex) => progress.get(s.set_id)?.species_owned ?? 0;

  const shownSets = useMemo(() => {
    if (!sets) return [];
    let rows = sets;
    if (tab === "mine") rows = rows.filter((s) => progressOf(s) > 0);
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter((s) => `${s.set_name} ${s.series_name}`.toLowerCase().includes(needle));
    }
    const sorted = [...rows];
    if (setSort === "release-desc") sorted.sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
    else if (setSort === "release-asc") sorted.sort((a, b) => (a.release_date ?? "").localeCompare(b.release_date ?? ""));
    else if (setSort === "progress") sorted.sort((a, b) => progressOf(b) / (b.species_count || 1) - progressOf(a) / (a.species_count || 1));
    else sorted.sort((a, b) => a.set_name.localeCompare(b.set_name));
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets, progress, tab, q, setSort]);

  const openSetById = async (s: SetIndex) => {
    setOpenSet(s);
    setCards(null);
    setCardQ("");
    setCardPage(1);
    const { data } = await supabase.rpc("tcg_set_cards", { p_set_id: s.set_id });
    setCards((data as CardRow[]) ?? []);
  };

  const filteredCards = useMemo(() => {
    if (!cards) return [];
    let rows = cards;
    if (cardQ.trim()) {
      const needle = cardQ.trim().toLowerCase();
      rows = rows.filter((c) => c.species.toLowerCase().includes(needle) || (c.rarity ?? "").toLowerCase().includes(needle));
    }
    const sorted = [...rows];
    if (cardSort === "price-desc") sorted.sort((a, b) => (b.market_price_thb ?? 0) - (a.market_price_thb ?? 0));
    else if (cardSort === "owned-desc") sorted.sort((a, b) => (owned.get(b.species) ?? 0) - (owned.get(a.species) ?? 0));
    else if (cardSort === "owned-asc") sorted.sort((a, b) => (owned.get(a.species) ?? 0) - (owned.get(b.species) ?? 0));
    else sorted.sort((a, b) => a.species.localeCompare(b.species));
    return sorted;
  }, [cards, cardQ, cardSort, owned]);

  const cardPageCount = Math.max(1, Math.ceil(filteredCards.length / CARDS_PER_PAGE));
  const safeCardPage = Math.min(cardPage, cardPageCount);
  const cardPageItems = useMemo(() => {
    const nums: number[] = [];
    const from = Math.max(1, safeCardPage - 2);
    const to = Math.min(cardPageCount, from + 4);
    for (let i = Math.max(1, to - 4); i <= to; i++) nums.push(i);
    return nums;
  }, [safeCardPage, cardPageCount]);

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{th ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block">
          <Button>{t("nav.login")}</Button>
        </Link>
      </div>
    );

  const setSortOptions: { key: SetSort; label: string }[] = [
    { key: "release-desc", label: th ? "ชุดใหม่→เก่า" : "Newest sets" },
    { key: "release-asc", label: th ? "ชุดเก่า→ใหม่" : "Oldest sets" },
    { key: "progress", label: th ? "ครบมาก→น้อย" : "Most complete" },
    { key: "name", label: th ? "ชื่อ A–Z" : "Name A–Z" },
  ];
  const cardSortOptions: { key: CardSort; label: string }[] = [
    { key: "price-desc", label: th ? "หายาก→ธรรมดา" : "Rarest first" },
    { key: "owned-desc", label: th ? "ที่มีเยอะ→น้อย" : "Most owned" },
    { key: "owned-asc", label: th ? "ที่มีน้อย→เยอะ" : "Least owned" },
    { key: "name", label: th ? "ชื่อ A–Z" : "Name A–Z" },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
            <BookOpen className="h-3.5 w-3.5" /> {th ? "สมุดสะสม" : "Collection book"}
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">
            {th ? "สมุดบันทึกการ์ดของฉัน" : "My card notebook"}
          </h1>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <div className="font-display text-2xl font-extrabold text-gold">{fmt(totalOwnedCards)}</div>
            <div className="text-[10px] uppercase tracking-wide text-white/35">{th ? "ใบทั้งหมด" : "Cards held"}</div>
          </div>
          <div>
            <div className="font-display text-2xl font-extrabold">
              {owned.size}
              <span className="text-sm font-semibold text-white/25"> / {fmt(speciesTotal)}</span>
            </div>
            <div className="text-[10px] uppercase tracking-wide text-white/35">{th ? "ชนิดที่เคยได้" : "Species seen"}</div>
          </div>
        </div>
      </div>

      {openSet ? (
        <>
          <button
            type="button"
            onClick={() => setOpenSet(null)}
            className="mt-5 inline-flex items-center gap-1.5 text-xs text-white/45 transition hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับไปเลือกชุด" : "Back to sets"}
          </button>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-extrabold">{openSet.set_name}</h2>
              <div className="mt-0.5 text-xs text-white/40">
                {openSet.series_name}
                {openSet.release_date ? ` · ${openSet.release_date.slice(0, 4)}` : ""} · {fmt(openSet.card_count)} {th ? "ใบในชุด" : "cards"}
              </div>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/25" />
              <Input
                value={cardQ}
                onChange={(e) => {
                  setCardQ(e.target.value);
                  setCardPage(1);
                }}
                placeholder={th ? "ค้นหาในชุดนี้" : "Search within set"}
                className="pl-9"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {cardSortOptions.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => setCardSort(o.key)}
                className={
                  cardSort === o.key
                    ? "rounded-lg border border-violet-400/60 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-white"
                    : "rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/55 transition hover:border-white/25 hover:text-white"
                }
              >
                {o.label}
              </button>
            ))}
          </div>

          {cards === null ? (
            <TileSkeletons />
          ) : (
            <>
              <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {filteredCards.slice((safeCardPage - 1) * CARDS_PER_PAGE, safeCardPage * CARDS_PER_PAGE).map((c) => (
                  <Tile
                    key={c.card_id}
                    name={c.species}
                    sub={c.rarity || undefined}
                    image={c.image_small}
                    owned={owned.get(c.species) ?? 0}
                    lang={lang}
                  />
                ))}
              </div>
              {filteredCards.length === 0 && (
                <p className="py-16 text-center text-sm text-white/40">{th ? "ไม่พบการ์ดที่ค้นหา" : "No cards match that search."}</p>
              )}
              {cardPageCount > 1 && (
                <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCardPage(Math.max(1, safeCardPage - 1))}
                    disabled={safeCardPage === 1}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
                    aria-label={th ? "หน้าก่อน" : "Previous page"}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {cardPageItems.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCardPage(n)}
                      className={
                        n === safeCardPage
                          ? "h-9 min-w-9 rounded-lg border border-violet-400/60 bg-violet-500/20 px-2 text-sm font-semibold text-white"
                          : "h-9 min-w-9 rounded-lg border border-white/10 bg-white/5 px-2 text-sm font-semibold text-white/55 transition hover:border-white/25 hover:text-white"
                      }
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCardPage(Math.min(cardPageCount, safeCardPage + 1))}
                    disabled={safeCardPage === cardPageCount}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
                    aria-label={th ? "หน้าถัดไป" : "Next page"}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="ml-2 text-xs text-white/40">
                    {th ? `หน้า ${safeCardPage} / ${cardPageCount}` : `Page ${safeCardPage} / ${cardPageCount}`}
                  </span>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="mt-7 flex flex-wrap items-center gap-2 border-b border-white/8 pb-3">
            {(
              [
                ["mine", th ? "การ์ดที่ฉันมี" : "My cards"],
                ["all", th ? "แค็ตตาล็อกทั้งหมด" : "Full catalog"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => {
                  setTab(key);
                  setQ("");
                }}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  tab === key ? "bg-white/10 text-white" : "text-white/50 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
            <div className="relative ml-auto w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/25" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={th ? "ค้นหาชุด / ซีรีส์" : "Search sets"}
                className="pl-9"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-white/35">{th ? "เรียงตาม:" : "Sort:"}</span>
            {setSortOptions.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => setSetSort(o.key)}
                className={
                  setSort === o.key
                    ? "rounded-lg border border-violet-400/60 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-white"
                    : "rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/55 transition hover:border-white/25 hover:text-white"
                }
              >
                {o.label}
              </button>
            ))}
          </div>

          {sets === null ? (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
          ) : shownSets.length === 0 ? (
            <Card className="mt-8 p-12 text-center text-sm text-white/45">
              {tab === "mine"
                ? th
                  ? "สมุดยังว่างอยู่ — เปิดซองแล้วการ์ดที่ได้จะถูกบันทึกที่นี่อัตโนมัติ"
                  : "Your notebook is empty — pulls are recorded here automatically."
                : th
                  ? "ไม่พบชุดที่ค้นหา"
                  : "No sets match that search."}
              {tab === "mine" && (
                <div className="mt-4">
                  <Link href="/packs">
                    <Button variant="gold">{th ? "เลือกซองการ์ด" : "Browse packs"}</Button>
                  </Link>
                </div>
              )}
            </Card>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shownSets.map((s) => {
                const own = progressOf(s);
                const pct = s.species_count ? Math.round((own / s.species_count) * 100) : 0;
                return (
                  <button
                    key={s.set_id}
                    type="button"
                    onClick={() => void openSetById(s)}
                    className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-left transition hover:border-white/25 hover:bg-white/[0.06]"
                  >
                    {s.symbol_url ? (
                      <img
                        src={s.symbol_url}
                        alt=""
                        loading="lazy"
                        className="h-10 w-10 shrink-0 object-contain"
                        onError={(e) => {
                          e.currentTarget.style.visibility = "hidden";
                        }}
                      />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 text-[10px] font-bold text-white/40">
                        {s.set_name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-white/90">{s.set_name}</div>
                      <div className="mt-0.5 truncate text-[11px] text-white/40">
                        {s.series_name}
                        {s.release_date ? ` · ${s.release_date.slice(0, 4)}` : ""}
                      </div>
                      {tab === "mine" ? (
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div className="h-full rounded-full bg-emerald-400/80" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="shrink-0 text-[10px] font-semibold text-emerald-300/90">
                            {own}/{s.species_count}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1 text-[10px] text-white/35">
                          {fmt(s.card_count)} {th ? "ใบ" : "cards"}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Tile({ name, sub, image, owned, lang }: { name: string; sub?: string; image: string | null; owned: number; lang: string }) {
  const th = lang === "th";
  return (
    <div className={`group relative overflow-hidden rounded-xl border ${owned > 0 ? "border-white/12 bg-white/[0.04]" : "border-white/6 bg-white/[0.015]"}`}>
      <div className={`relative aspect-[5/7] ${owned > 0 ? "" : "opacity-40 grayscale"}`}>
        {image ? (
          <img src={image} alt={name} loading="lazy" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center px-2 text-center text-[10px] text-white/30">{name}</div>
        )}
      </div>
      <div className="flex items-center justify-between gap-1 border-t border-white/6 px-2 py-1.5">
        <span className="min-w-0">
          <span className="block truncate text-[11px] font-medium text-white/80">{name}</span>
          {sub && <span className="block truncate text-[9px] text-white/35">{sub}</span>}
        </span>
        {owned > 0 ? (
          <span className="flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
            <Check className="h-2.5 w-2.5" />×{owned}
          </span>
        ) : (
          <span className="shrink-0 text-[9px] text-white/25">{th ? "ยังไม่เคยได้" : "not yet"}</span>
        )}
      </div>
    </div>
  );
}

function TileSkeletons() {
  return (
    <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
      {Array.from({ length: 12 }).map((_, i) => (
        <Skeleton key={i} className="aspect-[5/7] w-full rounded-xl" />
      ))}
    </div>
  );
}
