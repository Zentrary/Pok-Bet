"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Coins, Search, Star } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Select, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type CardRow = {
  id: string;
  name: string;
  local_id: string | null;
  set_id: string;
  rarity: string | null;
  rarity_tier: string | null;
  image_small: string | null;
  market_price_thb: number | null;
  buyback_points: number | null;
  buyback_override: boolean | null;
  is_chase: boolean | null;
  image_status: string | null;
};

type Series = { id: string; name: string };
type SetRow = { id: string; name: string; series_id: string };
type Tier = { code: string; name_th: string; name_en: string };

const PAGE_SIZE = 48;

export default function AdminCards() {
  const { lang } = useI18n();
  const { push } = useToast();
  const th = lang === "th";

  const [q, setQ] = useState("");
  const [seriesId, setSeriesId] = useState("");
  const [setId, setSetId] = useState("");
  const [tier, setTier] = useState("");
  const [quick, setQuick] = useState<"all" | "chase" | "override" | "noimage">("all");
  const [sort, setSort] = useState<"name" | "price" | "buyback">("name");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const [series, setSeries] = useState<Series[]>([]);
  const [sets, setSets] = useState<SetRow[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [rows, setRows] = useState<CardRow[] | null>(null);
  const [editing, setEditing] = useState<CardRow | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.from("tcg_series").select("id,name").order("sort_order").then(({ data }) => setSeries((data as Series[]) ?? []));
    void supabase.from("tcg_sets").select("id,name,series_id").order("name").then(({ data }) => setSets((data as SetRow[]) ?? []));
    void supabase.from("tcg_rarity_tiers").select("code,name_th,name_en").order("sort_order").then(({ data }) => setTiers((data as Tier[]) ?? []));
  }, []);

  const search = useCallback(async () => {
    setRows(null);
    let query = supabase
      .from("tcg_cards")
      .select("id,name,local_id,set_id,rarity,rarity_tier,image_small,market_price_thb,buyback_points,buyback_override,is_chase,image_status", { count: "exact" });
    if (setId) query = query.eq("set_id", setId);
    if (tier) query = query.eq("rarity_tier", tier);
    if (quick === "chase") query = query.eq("is_chase", true);
    if (quick === "override") query = query.eq("buyback_override", true);
    if (quick === "noimage") query = query.eq("image_status", "missing");
    const needle = q.trim();
    if (needle) {
      query = query.or(`name.ilike.%${needle}%,local_id.ilike.%${needle}%`);
    }
    if (sort === "name") query = query.order("name").order("local_id");
    else if (sort === "price") query = query.order("market_price_thb", { ascending: false, nullsFirst: false }).order("name");
    else query = query.order("buyback_points", { ascending: false, nullsFirst: false }).order("name");

    const from = (page - 1) * PAGE_SIZE;
    const { data, error, count } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) {
      push(error.message, "error");
      setRows([]);
      return;
    }
    setRows((data as CardRow[]) ?? []);
    setTotal(count ?? 0);
  }, [q, setId, tier, quick, sort, page, push]);

  useEffect(() => {
    const timer = setTimeout(() => void search(), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const setOptions = seriesId ? sets.filter((s) => s.series_id === seriesId) : sets;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_update_card", {
      p_card: editing.id,
      p_buyback: Number(value),
      p_override: true,
      p_exclude_pack: null,
      p_excluded: null,
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "อัปเดตราคาขายคืนแล้ว" : "Buyback updated", "success");
    setEditing(null);
    void search();
  };

  /**
   * Round 55: park / restore one card. Status lives in image_status, the same flag the
   * pack picker reads — parked cards stay in the catalog and in players' vaults; they
   * just stop dropping while their scan is missing (or while the operator says so).
   */
  const toggleEnabled = async () => {
    if (!editing || busy) return;
    const enable = editing.image_status === "missing";
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_set_card_enabled", { p_card: editing.id, p_enabled: enable });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(enable ? (th ? "เปิดการ์ดใบนี้กลับมาแล้ว" : "Card restored") : (th ? "พักการ์ดใบนี้ไว้แล้ว — จะไม่ดรอปจากซอง" : "Card parked — it will not drop from packs"), "success");
    setEditing({ ...editing, image_status: enable ? "ok" : "missing" });
    void search();
  };

  const chip = (key: typeof quick, label: string) => (
    <button
      key={key}
      type="button"
      onClick={() => {
        setQuick(key);
        setPage(1);
      }}
      className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-semibold transition ${
        quick === key ? "border-violet-400/50 bg-violet-500/20 text-white" : "border-white/10 bg-white/5 text-white/50 hover:text-white/80"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{th ? "จัดการการ์ด (Master)" : "Master Card Manager"}</h1>
          <p className="mt-1 text-xs text-white/40">{th ? "กรองตามซีรีส์ / ชุด / ความหายาก แล้วกดการ์ดเพื่อตั้งราคาขายคืน" : "Filter by series / set / rarity, then click a card to set its buyback value."}</p>
        </div>
        <Badge>{th ? `${fmt(total)} การ์ด` : `${fmt(total)} cards`}</Badge>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[1fr_190px_190px_160px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input
            className="pl-9"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder={th ? "ค้นหาชื่อการ์ด หรือรหัสในชุด (เช่น 151, base1-4)…" : "Search card name or local id…"}
          />
        </div>
        <Select
          value={seriesId}
          onChange={(e) => {
            setSeriesId(e.target.value);
            setSetId("");
            setPage(1);
          }}
        >
          <option value="">{th ? "ทุกซีรีส์" : "All series"}</option>
          {series.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </Select>
        <Select
          value={setId}
          onChange={(e) => {
            setSetId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{th ? seriesId ? "ทุกชุดในซีรีส์นี้" : "ทุกชุด" : seriesId ? "All sets in series" : "All sets"}</option>
          {setOptions.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </Select>
        <Select
          value={tier}
          onChange={(e) => {
            setTier(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{th ? "ทุกความหายาก" : "All rarities"}</option>
          {tiers.map((t) => (
            <option key={t.code} value={t.code}>{th ? t.name_th : t.name_en}</option>
          ))}
        </Select>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {chip("all", th ? "ทั้งหมด" : "All")}
        {chip("chase", th ? "★ การ์ดเด่น (Chase)" : "★ Chase")}
        {chip("override", th ? "ตั้งราคาเอง (Override)" : "Price override")}
        {chip("noimage", th ? "พักไว้ · ไม่มีรูป" : "Parked · no image")}
        <span className="ml-auto" />
        <Select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as typeof sort);
            setPage(1);
          }}
          className="h-9 w-52 max-w-full text-xs"
        >
          <option value="name">{th ? "เรียง: ชื่อ A→Z" : "Sort: name A→Z"}</option>
          <option value="price">{th ? "เรียง: ราคาตลาดสูง→ต่ำ" : "Sort: market price high→low"}</option>
          <option value="buyback">{th ? "เรียง: ราคาขายคืนสูง→ต่ำ" : "Sort: buyback high→low"}</option>
        </Select>
      </div>

      {rows === null ? (
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="aspect-[5/7]" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-4 p-10 text-center text-sm text-white/40">{th ? "ไม่พบการ์ด — ลองเปลี่ยนหมวดหมู่หรือคำค้น" : "No cards found — try different filters."}</Card>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {rows.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setEditing(c);
                setValue(String(c.buyback_points ?? 0));
              }}
              className={`group relative overflow-hidden rounded-xl border border-white/8 bg-black/30 p-1.5 text-left transition hover:border-violet-400/50 ${c.image_status === "missing" ? "opacity-60" : ""}`}
            >
              {c.image_small ? (
                <img src={c.image_small} alt={c.name} className="aspect-[5/7] w-full rounded-lg object-contain" loading="lazy" />
              ) : (
                <div className="aspect-[5/7] rounded-lg bg-white/5" />
              )}
              <div className="px-1 pt-1.5">
                <div className="truncate text-xs font-medium text-white/85">{c.name}</div>
                <div className="mt-0.5 flex items-center justify-between text-[10px]">
                  <span className="truncate text-white/40">{c.set_id} · {c.rarity_tier}</span>
                  <span className="flex shrink-0 items-center gap-0.5 text-gold"><Coins className="h-3 w-3" />{fmt(c.buyback_points ?? 0)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1">
                  {c.image_status === "missing" && <Badge className="border-red-400/30 bg-red-500/10 px-1.5 py-0 text-[9px] text-red-300">{th ? "พักไว้ · ไม่มีรูป" : "parked · no image"}</Badge>}
                  {c.is_chase && <Star className="h-3 w-3 text-gold" />}
                  {c.buyback_override && <Badge className="border-violet-400/30 bg-violet-500/10 px-1.5 py-0 text-[9px] text-violet-200">{th ? "ตั้งเอง" : "override"}</Badge>}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {rows !== null && rows.length > 0 && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            <ChevronLeft className="h-4 w-4" /> {th ? "ก่อนหน้า" : "Prev"}
          </Button>
          <span className="text-xs text-white/50">{th ? `หน้า ${page} / ${pageCount}` : `Page ${page} / ${pageCount}`}</span>
          <Button size="sm" variant="ghost" disabled={page >= pageCount} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>
            {th ? "ถัดไป" : "Next"} <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)}>
        <div className="p-6">
          <div className="flex gap-4">
            {editing?.image_small && (
              <img src={editing.image_small} alt="" className="h-40 w-28 rounded-lg object-contain" />
            )}
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold">{editing?.name}</h3>
              <div className="mt-1 space-y-1 text-[11px] text-white/45">
                <div>{editing?.set_id} · {editing?.local_id}</div>
                <div className="flex items-center gap-1">{editing?.rarity} <ArrowRight className="h-3 w-3" /> <span className="text-violet-300">{editing?.rarity_tier}</span></div>
                <div>{th ? "ราคาตลาด" : "Market"} ฿{fmt(editing?.market_price_thb ?? 0)}</div>
              </div>
            </div>
          </div>
          <label className="mt-4 block text-xs text-white/50">
            {th ? "ราคาขายคืน (พอยต์)" : "Buyback value (pts)"}
            <Input className="mt-1" type="number" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <button
            type="button"
            onClick={() => void toggleEnabled()}
            disabled={busy}
            className="mt-4 flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-left transition hover:border-white/25 disabled:opacity-50"
          >
            <span>
              <span className="block text-sm font-semibold text-white/85">
                {editing?.image_status === "missing" ? (th ? "การ์ดใบนี้พักอยู่" : "This card is parked") : (th ? "การ์ดใบนี้เปิดใช้งานอยู่" : "This card is live")}
              </span>
              <span className="mt-0.5 block text-[11px] leading-4 text-white/40">
                {editing?.image_status === "missing"
                  ? th ? "ไม่ดรอปจากซองและเกมสุ่ม (การ์ดยังอยู่ครบในเว็บ/คลัง) — กดเพื่อเปิดกลับ" : "Out of every pack/game draw (still in the catalog and vaults) — tap to restore"
                  : th ? "กดเพื่อพักการ์ด: หยุดดรอปจากซองทันที โดยไม่ลบการ์ดออกจากเว็บ" : "Tap to park it: stops dropping from packs at once, without deleting it"}
              </span>
            </span>
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${editing?.image_status === "missing" ? "bg-white/15" : "bg-emerald-500/80"}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${editing?.image_status === "missing" ? "left-0.5" : "left-[22px]"}`} />
            </span>
          </button>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>{th ? "ยกเลิก" : "Cancel"}</Button>
            <Button onClick={save} loading={busy}>{th ? "บันทึก" : "Save"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
