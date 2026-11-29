"use client";
import { useCallback, useEffect, useState } from "react";
import { Package, RefreshCw, Truck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Select, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Ship = {
  id: string;
  user_id: string;
  status: string;
  fee_points: number;
  carrier: string | null;
  tracking_no: string | null;
  address_snapshot: Record<string, string>;
  created_at: string;
  username?: string;
  items?: { vault_item_id: string; card_name: string; image_small: string | null }[];
};

export default function AdminShipping() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Ship[] | null>(null);
  const [status, setStatus] = useState("in_progress");
  const [editing, setEditing] = useState<Ship | null>(null);
  const [form, setForm] = useState({ status: "packing", carrier: "Flash Express", tracking: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let q = supabase
      .from("tcg_shipping_requests")
      .select("id,user_id,status,fee_points,carrier,tracking_no,address_snapshot,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status === "in_progress") q = q.in("status", ["requested", "packing"]);
    else if (status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) {
      push(error.message, "error");
      return;
    }
    const ships = (data as Ship[]) ?? [];
    if (ships.length) {
      const [{ data: profs }, { data: items }] = await Promise.all([
        supabase.from("tcg_profiles").select("id,username").in("id", [...new Set(ships.map((s) => s.user_id))]),
        supabase.from("tcg_shipping_items").select("shipping_id,vault_item_id").in("shipping_id", ships.map((s) => s.id)),
      ]);
      const pmap = new Map((profs ?? []).map((p) => [p.id, p.username]));
      const vmap = new Map<string, { card_name: string; image_small: string | null }>();
      const vids = (items ?? []).map((i) => i.vault_item_id);
      if (vids.length) {
        const { data: vault } = await supabase.from("tcg_v_vault").select("id,card_name,image_small").in("id", vids);
        (vault ?? []).forEach((v) => vmap.set(v.id, { card_name: v.card_name, image_small: v.image_small }));
      }
      setRows(
        ships.map((s) => ({
          ...s,
          username: pmap.get(s.user_id),
          items: (items ?? [])
            .filter((i) => i.shipping_id === s.id)
            .map((i) => ({
              vault_item_id: i.vault_item_id,
              card_name: vmap.get(i.vault_item_id)?.card_name ?? "Card",
              image_small: vmap.get(i.vault_item_id)?.image_small ?? null,
            })),
        })),
      );
    } else setRows([]);
  }, [status, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!editing) return;
    const ok = await confirm({
      title: lang === "th" ? "ยืนยันอัปเดตการจัดส่ง?" : "Update this shipment?",
      body:
        lang === "th"
          ? "สถานะพัสดุที่ผู้เล่นเห็นจะเปลี่ยนทันที"
          : "The status the player sees changes immediately.",
      details: [{ label: editing.id.slice(0, 8), to: `${form.status}${form.tracking ? " · " + form.tracking : ""}` }],
      confirmText: lang === "th" ? "ยืนยัน" : "Confirm",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_fulfill_shipping", {
      p_id: editing.id,
      p_status: form.status,
      p_carrier: form.carrier || null,
      p_tracking: form.tracking || null,
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? "อัปเดตสถานะจัดส่งแล้ว" : "Shipment updated", "success");
    setEditing(null);
    void load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.shipping")}</h1>
          <p className="mt-1 text-xs text-white/45">{lang === "th" ? "แพ็กการ์ด ใส่เลขพัสดุ และปิดงาน" : "Pack cards, add tracking, close jobs."}</p>
        </div>
        <div className="flex gap-2">
          <Select className="h-9 w-40 text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="in_progress">{lang === "th" ? "ค้างดำเนินการ" : "In progress"}</option>
            <option value="requested">requested</option>
            <option value="packing">packing</option>
            <option value="shipped">shipped</option>
            <option value="delivered">delivered</option>
            <option value="all">{lang === "th" ? "ทั้งหมด" : "All"}</option>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      {rows === null ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-4 p-12 text-center">
          <Package className="mx-auto h-8 w-8 text-white/20" />
          <p className="mt-2 text-sm text-white/40">{lang === "th" ? "ไม่มีงานค้าง" : "Queue is clear."}</p>
        </Card>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((s) => (
            <Card key={s.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    #{s.id.slice(0, 8)}
                    <Badge className={s.status === "requested" ? "border-amber-400/30 bg-amber-500/10 text-amber-300" : s.status === "shipped" || s.status === "delivered" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-cyan/30 bg-cyan/10 text-cyan"}>
                      {s.status}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-white/45">
                    @{s.username} · {s.items?.length ?? 0} {lang === "th" ? "ใบ" : "cards"} · {lang === "th" ? "ค่าส่ง" : "fee"} {fmt(s.fee_points)} · {new Date(s.created_at).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB")}
                  </div>
                  <div className="mt-1 max-w-md text-[11px] text-white/35">
                    {s.address_snapshot?.recipient} · {s.address_snapshot?.phone} · {s.address_snapshot?.line1} {s.address_snapshot?.subdistrict} {s.address_snapshot?.district} {s.address_snapshot?.province} {s.address_snapshot?.postcode}
                  </div>
                  {s.tracking_no && (
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-300/80">
                      <Truck className="h-3 w-3" /> {s.carrier} · {s.tracking_no}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {s.items && s.items.length > 0 && (
                    <div className="hidden gap-1 sm:flex">
                      {s.items.slice(0, 6).map((i) => (
                        <div key={i.vault_item_id} className="w-8 overflow-hidden rounded border border-white/10">
                          {i.image_small && (

                            <img src={i.image_small} alt={i.card_name} className="aspect-[5/7] w-full object-contain" loading="lazy" />
                          )}
                        </div>
                      ))}
                      {s.items.length > 6 && <span className="self-center text-[10px] text-white/40">+{s.items.length - 6}</span>}
                    </div>
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(s);
                      setForm({ status: s.status === "requested" ? "packing" : "shipped", carrier: s.carrier ?? "Flash Express", tracking: s.tracking_no ?? "" });
                    }}
                  >
                    {lang === "th" ? "อัปเดต" : "Update"}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">{lang === "th" ? "อัปเดตสถานะจัดส่ง" : "Update shipment"}</h3>
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-white/50">
              {lang === "th" ? "สถานะ" : "Status"}
              <Select className="mt-1" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="requested">requested</option>
                <option value="packing">packing</option>
                <option value="shipped">shipped</option>
                <option value="delivered">delivered</option>
                <option value="cancelled">cancelled</option>
              </Select>
            </label>
            <label className="block text-xs text-white/50">
              {lang === "th" ? "ขนส่ง" : "Carrier"}
              <Input className="mt-1" value={form.carrier} onChange={(e) => setForm({ ...form, carrier: e.target.value })} />
            </label>
            <label className="block text-xs text-white/50">
              {lang === "th" ? "เลขพัสดุ" : "Tracking number"}
              <Input className="mt-1" value={form.tracking} onChange={(e) => setForm({ ...form, tracking: e.target.value })} placeholder="TH123456789" />
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
            <Button onClick={save} loading={busy}>{t("common.save")}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
