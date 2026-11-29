"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Owned = { species: string; owned: number; image_small: string | null; last_at: string | null };
type Species = { species: string; card_count: number; set_count: number; image_small: string | null };

const PAGE = 60;

export default function CollectionBookPage() {
  const { lang, t } = useI18n();
  const { profile } = useAuth();
  const [tab, setTab] = useState<"mine" | "all">("mine");
  const [owned, setOwned] = useState<Owned[] | null>(null);
  const [rows, setRows] = useState<Species[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const allCount = total ?? 0;
  const pageCount = Math.max(1, Math.ceil(allCount / PAGE));

  useEffect(() => {
    if (!profile) return;
    void supabase
      .from("tcg_v_user_species")
      .select("species,owned,image_small,last_at")
      .eq("user_id", profile.id)
      .order("owned", { ascending: false })
      .limit(2000)
      .then(({ data }) => setOwned((data as Owned[]) ?? []));
  }, [profile]);

  useEffect(() => {
    if (!profile || tab !== "all") return;
    let alive = true;
    void (async () => {
      setRows(null);
      let query = supabase
        .from("tcg_v_species")
        .select("species,card_count,set_count,image_small", { count: "exact" })
        .order("species", { ascending: true })
        .range((page - 1) * PAGE, page * PAGE - 1);
      if (q.trim()) query = query.ilike("species", `%${q.trim()}%`);
      const { data, count } = await query;
      if (!alive) return;
      setRows((data as Species[]) ?? []);
      setTotal(count ?? null);
    })();
    return () => {
      alive = false;
    };
  }, [profile, tab, q, page]);

  const ownedMap = useMemo(() => {
    const m = new Map<string, Owned>();
    (owned ?? []).forEach((r) => m.set(r.species, r));
    return m;
  }, [owned]);

  const totalOwnedCards = (owned ?? []).reduce((s, r) => s + r.owned, 0);
  const catalogSize = 4572;

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block">
          <Button>{t("nav.login")}</Button>
        </Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
            <BookOpen className="h-3.5 w-3.5" /> {lang === "th" ? "สมุดสะสม" : "Collection book"}
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">
            {lang === "th" ? "สมุดบันทึกการ์ดของฉัน" : "My card notebook"}
          </h1>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <div className="font-display text-2xl font-extrabold text-gold">{fmt(totalOwnedCards)}</div>
            <div className="text-[10px] uppercase tracking-wide text-white/35">{lang === "th" ? "ใบทั้งหมด" : "Cards held"}</div>
          </div>
          <div>
            <div className="font-display text-2xl font-extrabold">
              {owned?.length ?? 0}
              <span className="text-sm font-semibold text-white/25"> / {fmt(catalogSize)}</span>
            </div>
            <div className="text-[10px] uppercase tracking-wide text-white/35">{lang === "th" ? "ชนิดที่เคยได้" : "Species seen"}</div>
          </div>
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-2 border-b border-white/8 pb-3">
        {(
          [
            ["mine", lang === "th" ? "การ์ดที่ฉันมี" : "My cards"],
            ["all", lang === "th" ? "แค็ตตาล็อกทั้งหมด" : "Full catalog"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => {
              setTab(key);
              setPage(1);
            }}
            className={`rounded-lg px-3 py-1.5 text-sm transition ${
              tab === key ? "bg-white/10 text-white" : "text-white/50 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
        {tab === "all" && (
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/25" />
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder={lang === "th" ? "ค้นหาชื่อการ์ด" : "Search a card"}
              className="pl-9"
            />
          </div>
        )}
      </div>

      {tab === "mine" && (owned === null ? <TileSkeletons /> : owned.length === 0 ? <EmptyState lang={lang} /> : (
        <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {owned.map((r) => (
            <Tile key={r.species} name={r.species} image={r.image_small} owned={r.owned} lang={lang} />
          ))}
        </div>
      ))}

      {tab === "all" && (rows === null ? <TileSkeletons /> : (
        <>
          <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {rows.map((r) => (
              <Tile
                key={r.species}
                name={r.species}
                image={r.image_small}
                owned={ownedMap.get(r.species)?.owned ?? 0}
                lang={lang}
              />
            ))}
          </div>
          {rows.length === 0 && (
            <p className="py-16 text-center text-sm text-white/40">
              {lang === "th" ? "ไม่พบการ์ดที่ค้นหา" : "No cards match that search."}
            </p>
          )}
          {total !== null && pageCount > 1 && (
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
                aria-label={lang === "th" ? "หน้าก่อน" : "Previous page"}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {Array.from({ length: pageCount }, (_, i) => i + 1)
                .filter((n) => n === 1 || n === pageCount || Math.abs(n - page) <= 1)
                .flatMap((n, idx, arr) =>
                  idx > 0 && n - arr[idx - 1] > 1 ? ["…", n] : [n],
                )
                .map((n, i) =>
                  n === "…" ? (
                    <span key={`e${i}`} className="px-1 text-sm text-white/35">…</span>
                  ) : (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPage(Number(n))}
                      className={
                        n === page
                          ? "h-9 min-w-9 rounded-lg border border-violet-400/60 bg-violet-500/20 px-2 text-sm font-semibold text-white"
                          : "h-9 min-w-9 rounded-lg border border-white/10 bg-white/5 px-2 text-sm font-semibold text-white/55 transition hover:border-white/25 hover:text-white"
                      }
                    >
                      {n}
                    </button>
                  ),
                )}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                disabled={page === pageCount}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 transition enabled:hover:border-white/25 enabled:hover:text-white disabled:opacity-30"
                aria-label={lang === "th" ? "หน้าถัดไป" : "Next page"}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="ml-2 text-xs text-white/40">
                {lang === "th" ? `หน้า ${page} / ${pageCount}` : `Page ${page} / ${pageCount}`}
              </span>
            </div>
          )}
        </>
      ))}
    </div>
  );
}

function Tile({ name, image, owned, lang }: { name: string; image: string | null; owned: number; lang: string }) {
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
        <span className="truncate text-[11px] font-medium text-white/80">{name}</span>
        {owned > 0 ? (
          <span className="flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
            <Check className="h-2.5 w-2.5" />×{owned}
          </span>
        ) : (
          <span className="shrink-0 text-[9px] text-white/25">{lang === "th" ? "ยังไม่เคยได้" : "not yet"}</span>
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

function EmptyState({ lang }: { lang: string }) {
  return (
    <Card className="mt-8 p-12 text-center text-sm text-white/45">
      {lang === "th" ? "สมุดยังว่างอยู่ — เปิดซองแล้วการ์ดที่ได้จะถูกบันทึกที่นี่อัตโนมัติ" : "Your notebook is empty — pulls are recorded here automatically."}
      <div className="mt-4">
        <Link href="/packs">
          <Button variant="gold">{lang === "th" ? "เลือกซองการ์ด" : "Browse packs"}</Button>
        </Link>
      </div>
    </Card>
  );
}
