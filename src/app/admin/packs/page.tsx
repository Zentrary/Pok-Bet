"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Gauge, Pause, Play, Power, Search, Star } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Select, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Pack = {
  id: string;
  slug: string;
  name: string;
  name_en: string | null;
  price_points: number;
  status: string;
  is_featured: boolean;
  stock_total: number | null;
  stock_sold: number | null;
  per_user_daily_limit: number | null;
  cards_per_pack: number;
  pool_size: number;
  cover_url: string | null;
  hero_image: string | null;
  set_logo: string | null;
  set_symbol: string | null;
  cover_mode: string;
  series_name: string | null;
  set_name: string | null;
};

export default function AdminPacks() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Pack[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<Pack | null>(null);
  const [form, setForm] = useState({ price: "", stock: "", daily: "", featured: false });
  const [busy, setBusy] = useState(false);
  const [store, setStore] = useState("open");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const run = async (cols: string) => {
      let query = supabase
        .from("tcg_v_packs")
        .select(cols)
        .order("is_featured", { ascending: false })
        .order("name");
      if (status !== "all") query = query.eq("status", status);
      return query.limit(400);
    };
    const FULL = "id,slug,name,name_en,price_points,status,is_featured,stock_total,stock_sold,per_user_daily_limit,cards_per_pack,pool_size,cover_url,hero_image,set_logo,set_symbol,cover_mode,series_name,set_name";
    const FALLBACK = "id,slug,name,name_en,price_points,status,is_featured,stock_total,stock_sold,cards_per_pack,pool_size,cover_url,hero_image,set_logo,set_symbol,cover_mode,series_name,set_name";
    let { data, error } = await run(FULL);
    if (error && /per_user_daily_limit|column|does not exist|PGRST204|42703/i.test(error.message)) {
      // View may not have been migrated yet — retry without the new column.
      const retry = await run(FALLBACK);
      data = retry.data;
      error = retry.error;
    }
    if (error) {
      push(error.message, "error");
      return;
    }
    setRows(
      ((data as unknown as Pack[]) ?? []).map((r) => ({
        ...r,
        per_user_daily_limit: r.per_user_daily_limit ?? null,
      })),
    );
  }, [status, push]);

  useDeferredEffect(() => load(), [load]);

  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("value")
      .eq("key", "store_status")
      .maybeSingle()
      .then(({ data }) => setStore(String(data?.value ?? "open").replace(/"/g, "")));
  }, []);

  const filtered = useMemo(
    () => (q ? (rows ?? []).filter((r) => `${r.name} ${r.name_en} ${r.set_name}`.toLowerCase().includes(q.toLowerCase())) : rows ?? []),
    [rows, q],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / 25));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * 25, safePage * 25);

  const setPackStatus = async (p: Pack, next: string) => {
    if (next === "archived" || next === "paused") {
      const ok = await confirm({
        title: lang === "th" ? `เปลี่ยนสถานะเป็น ${next}?` : `Set status to ${next}?`,
        body:
          lang === "th"
            ? "ซองที่ปิดอยู่จะเปิดให้เล่นไม่ได้ทันที จนกว่าจะเปลี่ยนกลับเป็น active"
            : "Players can no longer open this pack until it is active again.",
        details: [{ label: lang === "th" ? p.name : p.name_en || p.name, from: p.status, to: next }],
        confirmText: lang === "th" ? "ยืนยัน" : "Confirm",
        tone: "danger",
      });
      if (!ok) return;
    }
    const { error } = await supabase.rpc("tcg_admin_set_pack_status", { p_pack: p.id, p_status: next });
    if (error) {
      push(error.message, "error");
      return;
    }
    setRows((prev) => prev?.map((r) => (r.id === p.id ? { ...r, status: next } : r)) ?? null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_update_pack", {
      p_pack: editing.id,
      p_price: form.price ? Number(form.price) : null,
      p_stock: form.stock ? Number(form.stock) : null,
      p_daily_limit: form.daily ? Number(form.daily) : null,
      p_featured: form.featured,
    });
    if (error) {
      setBusy(false);
      push(error.message, "error");
      return;
    }
    setBusy(false);
    push(t("common.save"), "success");
    setEditing(null);
    void load();
  };

  const bulk = async (next: string) => {
    const ok = await confirm({
      title:
        next === "active"
          ? lang === "th" ? "เปิดขายทุกซอง?" : "Activate every pack?"
          : lang === "th" ? "หยุดขายทุกซอง?" : "Pause every pack?",
      body:
        lang === "th"
          ? "มีผลกับทุกซองในระบบพร้อมกัน — ตรวจสอบให้แน่ใจก่อนยืนยัน"
          : "This changes every pack in the catalogue at once.",
      confirmText: lang === "th" ? "ยืนยัน" : "Confirm",
      tone: next === "active" ? "default" : "danger",
    });
    if (!ok) return;
    const { data, error } = await supabase.rpc("tcg_admin_bulk_status", { p_status: next, p_from_status: null, p_series: null });
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? `อัปเดต ${data?.updated ?? 0} ซอง` : `Updated ${data?.updated ?? 0} packs`, "success");
    void load();
  };

  const killSwitch = async () => {
    const next = store === "open" ? "maintenance" : "open";
    const ok = await confirm({
      title:
        next === "maintenance"
          ? lang === "th" ? "ปิดร้านชั่วคราว?" : "Put the store into maintenance?"
          : lang === "th" ? "เปิดร้านกลับมา?" : "Reopen the store?",
      body:
        next === "maintenance"
          ? lang === "th"
            ? "ผู้เล่นจะเปิดซองไม่ได้จนกว่าจะเปิดร้านอีกครั้ง"
            : "Players cannot open packs until the store is reopened."
          : lang === "th"
            ? "ร้านจะกลับมาเปิดขายตามปกติทันที"
            : "The storefront starts selling again immediately.",
      confirmText: next === "maintenance" ? (lang === "th" ? "ปิดร้าน" : "Maintenance") : lang === "th" ? "เปิดร้าน" : "Reopen",
      tone: next === "maintenance" ? "danger" : "gold",
    });
    if (!ok) return;
    const { error } = await supabase.rpc("tcg_admin_kill_switch", {
      p_enabled: next === "maintenance",
      p_message: lang === "th" ? "ปิดปรับปรุงชั่วคราว อีกไม่นานกลับมา" : "Temporarily under maintenance.",
    });
    if (error) {
      push(error.message, "error");
      return;
    }
    setStore(next);
    push(lang === "th" ? `ร้านอยู่ในโหมด ${next}` : `Store is now ${next}`, "success");
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.packs")}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => void bulk("active")}><Play className="h-3.5 w-3.5" /> {lang === "th" ? "เปิดทั้งหมด" : "Activate all"}</Button>
          <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => void bulk("paused")}><Pause className="h-3.5 w-3.5" /> {lang === "th" ? "หยุดทั้งหมด" : "Pause all"}</Button>
          <Button size="sm" variant={store === "open" ? "danger" : "gold"} className="whitespace-nowrap" onClick={killSwitch}>
            <Power className="h-3.5 w-3.5" /> {store === "open" ? t("admin.kill") : lang === "th" ? "เปิดร้าน" : "Open store"}
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_170px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input className="pl-9" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={lang === "th" ? "ค้นหาซอง / ชุด" : "Search pack or set"} />
        </div>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="all">{lang === "th" ? "ทุกสถานะ" : "All statuses"}</option>
          <option value="active">active</option>
          <option value="paused">paused</option>
          <option value="draft">draft</option>
          <option value="sold_out">sold_out</option>
          <option value="archived">archived</option>
        </Select>
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-white/40">
        {lang === "th" ? `${filtered.length} ซอง · หน้า ${safePage}/${pageCount} (25 ต่อหน้า)` : `${filtered.length} packs · page ${safePage}/${pageCount} (25 per page)`}
      </div>

      {rows === null ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (
        <>
        <div className="hidden md:block">
        <Card className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-[11px] uppercase tracking-wide text-white/35">
                <tr>
                  <th className="px-3 py-2">{lang === "th" ? "ซอง" : "Pack"}</th>
                  <th className="px-3 py-2">{lang === "th" ? "ราคา" : "Price"}</th>
                  <th className="px-3 py-2">Cards</th>
                  <th className="px-3 py-2">{lang === "th" ? "สต็อก" : "Stock"}</th>
                  <th className="px-3 py-2">{lang === "th" ? "สถานะ" : "Status"}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {pageRows.map((p) => (
                  <tr key={p.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="h-14 w-11 overflow-hidden rounded bg-white/5">
                          {p.hero_image && (

                            <img src={p.hero_image} alt="" className="h-full w-full object-contain" loading="lazy" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 truncate font-medium text-white/85">
                            {p.is_featured && <Star className="h-3 w-3 shrink-0 text-gold" />}
                            {lang === "th" ? p.name : p.name_en || p.name}
                          </div>
                          <div className="truncate text-[11px] text-white/35">{p.set_name} · {p.slug}</div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-gold">{fmt(p.price_points)}</td>
                    <td className="px-3 py-2.5 text-white/60">{p.cards_per_pack}</td>
                    <td className="px-3 py-2.5 text-white/60">{p.stock_sold ?? 0}/{p.stock_total ?? "∞"}</td>
                    <td className="px-3 py-2.5">
                      <select
                        value={p.status}
                        onChange={(e) => void setPackStatus(p, e.target.value)}
                        className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px]"
                      >
                        <option value="active">active</option>
                        <option value="paused">paused</option>
                        <option value="draft">draft</option>
                        <option value="sold_out">sold_out</option>
                        <option value="archived">archived</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Link href={`/admin/rates?pack=${p.id}`}>
                          <Button size="sm" variant="ghost"><Gauge className="h-3.5 w-3.5" /></Button>
                        </Link>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditing(p);
                            setForm({
                              price: String(p.price_points),
                              stock: String(p.stock_total ?? ""),
                              daily: String(p.per_user_daily_limit ?? ""),
                              featured: p.is_featured,
                            });
                          }}
                        >
                          {lang === "th" ? "แก้ไข" : "Edit"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        </div>

        {/* mobile: card per pack so status + actions are reachable without sideways scrolling */}
        <div className="mt-4 space-y-2 md:hidden">
          {pageRows.map((p) => (
            <Card key={p.id} className="p-3.5">
              <div className="flex items-center gap-3">
                <div className="h-14 w-11 shrink-0 overflow-hidden rounded bg-white/5">
                  {p.hero_image && (
                    <img src={p.hero_image} alt="" className="h-full w-full object-contain" loading="lazy" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-sm font-medium text-white/85">
                    {p.is_featured && <Star className="h-3 w-3 shrink-0 text-gold" />}
                    <span className="truncate">{lang === "th" ? p.name : p.name_en || p.name}</span>
                  </div>
                  <div className="truncate text-[11px] text-white/35">{p.set_name} · {p.slug}</div>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-white/8 bg-black/25 px-2 py-1.5">
                  <div className="text-[9px] uppercase tracking-wide text-white/40">{lang === "th" ? "ราคา" : "Price"}</div>
                  <div className="font-mono text-xs font-semibold text-gold">{fmt(p.price_points)}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-black/25 px-2 py-1.5">
                  <div className="text-[9px] uppercase tracking-wide text-white/40">Cards</div>
                  <div className="font-mono text-xs text-white/70">{p.cards_per_pack}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-black/25 px-2 py-1.5">
                  <div className="text-[9px] uppercase tracking-wide text-white/40">{lang === "th" ? "สต็อก" : "Stock"}</div>
                  <div className="font-mono text-xs text-white/70">{p.stock_sold ?? 0}/{p.stock_total ?? "∞"}</div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <select
                  value={p.status}
                  onChange={(e) => void setPackStatus(p, e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-[11px]"
                >
                  <option value="active">active</option>
                  <option value="paused">paused</option>
                  <option value="draft">draft</option>
                  <option value="sold_out">sold_out</option>
                  <option value="archived">archived</option>
                </select>
                <Link href={`/admin/rates?pack=${p.id}`}>
                  <Button size="sm" variant="ghost" className="min-h-10"><Gauge className="h-3.5 w-3.5" /></Button>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-10 whitespace-nowrap"
                  onClick={() => {
                    setEditing(p);
                    setForm({
                      price: String(p.price_points),
                      stock: String(p.stock_total ?? ""),
                      daily: String(p.per_user_daily_limit ?? ""),
                      featured: p.is_featured,
                    });
                  }}
                >
                  {lang === "th" ? "แก้ไข" : "Edit"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
        </>
      )}
      {rows !== null && pageCount > 1 && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <Button size="sm" variant="ghost" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            <ChevronLeft className="h-4 w-4" /> {lang === "th" ? "ก่อนหน้า" : "Prev"}
          </Button>
          <span className="text-xs text-white/50">{lang === "th" ? `หน้า ${safePage} / ${pageCount}` : `Page ${safePage} / ${pageCount}`}</span>
          <Button size="sm" variant="ghost" disabled={safePage >= pageCount} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>
            {lang === "th" ? "ถัดไป" : "Next"} <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">{editing && (lang === "th" ? editing.name : editing.name_en || editing.name)}</h3>
          <div className="mt-1 flex gap-2">
            <Badge>{editing?.series_name}</Badge>
            <Badge>{editing?.cards_per_pack} cards</Badge>
            <Badge>{fmt(editing?.pool_size ?? 0)} pool</Badge>
          </div>
          <div className="mt-4 rounded-xl border border-white/8 bg-white/[0.03] p-3">
            <div className="mb-1 text-xs text-white/50">{lang === "th" ? "หน้าซอง" : "Pack cover"}</div>
            <p className="text-[11px] text-white/40">
              {lang === "th"
                ? "ทุกซองใช้ดีไซน์ฟอยล์ที่ระบบวาดให้อัตโนมัติจากโลโก้/ชื่อชุดการ์ด จึงไม่ต้องเลือกสไตล์หรืออัปโหลดรูปหน้าซองอีก"
                : "Every pack uses the generated foil design built from its set logo/name — no cover style or upload needed."}
            </p>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-white/50">
              {lang === "th" ? "ราคา (พอยต์)" : "Price (pts)"}
              <Input className="mt-1" type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </label>
            <label className="text-xs text-white/50">
              {lang === "th" ? "สต็อกรวม" : "Stock"}
              <Input className="mt-1" type="number" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="∞" />
            </label>
            <label className="text-xs text-white/50">
              {lang === "th" ? "ลิมิต/วัน/คน" : "Daily limit"}
              <Input className="mt-1" type="number" value={form.daily} onChange={(e) => setForm({ ...form, daily: e.target.value })} placeholder="∞" />
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-white/60">
            <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
            {lang === "th" ? "ปักหมุดเป็นซองแนะนำในหน้าแรก" : "Feature on home page"}
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
            <Button onClick={saveEdit} loading={busy}>{t("common.save")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
