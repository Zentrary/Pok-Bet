"use client";
import { useCallback, useEffect, useState } from "react";
import { Coins, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Skeleton } from "@/components/ui";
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
};

export default function AdminCards() {
  const { lang } = useI18n();
  const { push } = useToast();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CardRow[] | null>(null);
  const [editing, setEditing] = useState<CardRow | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const search = useCallback(async () => {
    setRows(null);
    let query = supabase
      .from("tcg_cards")
      .select("id,name,local_id,set_id,rarity,rarity_tier,image_small,market_price_thb,buyback_points,buyback_override,is_chase")
      .order("name")
      .limit(48);
    if (q.trim()) query = query.ilike("name", `%${q.trim()}%`);
    else query = query.eq("is_chase", true);
    const { data, error } = await query;
    if (error) {
      push(error.message, "error");
      return;
    }
    setRows((data as CardRow[]) ?? []);
  }, [q, push]);

  useEffect(() => {
    const timer = setTimeout(() => void search(), 350);
    return () => clearTimeout(timer);
  }, [search]);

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
    push(lang === "th" ? "อัปเดตราคาขายคืนแล้ว" : "Buyback updated", "success");
    setEditing(null);
    void search();
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{lang === "th" ? "จัดการการ์ด (Master)" : "Master Card Manager"}</h1>
          <p className="mt-1 text-xs text-white/45">
            {lang === "th" ? "ค้นหาการ์ด ตั้งราคาขายคืนเอง (override) — มีผลกับการเปิดซองครั้งถัดไป" : "Search any card and override its buyback value."}
          </p>
        </div>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input className="h-9 pl-9 text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === "th" ? "ค้นหาชื่อการ์ด" : "Search card name"} />
        </div>
      </div>

      {rows === null ? (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="aspect-[5/7]" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-4 p-10 text-center text-sm text-white/40">{lang === "th" ? "ไม่พบการ์ด" : "No cards found."}</Card>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
          {rows.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setEditing(c);
                setValue(String(c.buyback_points ?? 0));
              }}
              className="group relative overflow-hidden rounded-xl border border-white/8 bg-black/30 p-1 text-left hover:border-violet/50"
            >
              {c.image_small ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image_small} alt={c.name} className="aspect-[5/7] w-full rounded-lg object-contain" loading="lazy" />
              ) : (
                <div className="aspect-[5/7] rounded-lg bg-white/5" />
              )}
              <div className="px-1 pt-1">
                <div className="truncate text-[10px] font-medium text-white/85">{c.name}</div>
                <div className="flex items-center justify-between text-[9px]">
                  <span className="text-white/40">{c.set_id} · {c.rarity_tier}</span>
                  <span className="flex items-center gap-0.5 text-gold"><Coins className="h-2.5 w-2.5" />{fmt(c.buyback_points ?? 0)}</span>
                </div>
                {c.buyback_override && <Badge className="mt-0.5 border-violet/30 bg-violet/10 px-1 py-0 text-[8px] text-violet-200">override</Badge>}
              </div>
            </button>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)}>
        <div className="p-6">
          <div className="flex gap-4">
            {editing?.image_small && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={editing.image_small} alt="" className="h-40 w-28 rounded-lg object-contain" />
            )}
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold">{editing?.name}</h3>
              <div className="mt-1 space-y-1 text-[11px] text-white/45">
                <div>{editing?.set_id} · {editing?.local_id}</div>
                <div>{editing?.rarity} → <span className="text-violet-300">{editing?.rarity_tier}</span></div>
                <div>{lang === "th" ? "ราคาตลาด" : "Market"} ฿{fmt(editing?.market_price_thb ?? 0)}</div>
              </div>
            </div>
          </div>
          <label className="mt-4 block text-xs text-white/50">
            {lang === "th" ? "ราคาขายคืน (พอยต์)" : "Buyback value (pts)"}
            <Input className="mt-1" type="number" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>{lang === "th" ? "ยกเลิก" : "Cancel"}</Button>
            <Button onClick={save} loading={busy}>{lang === "th" ? "บันทึก" : "Save"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
