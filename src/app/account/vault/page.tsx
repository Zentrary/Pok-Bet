"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckSquare, Coins, Filter, PackageCheck, Square, Truck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Modal, Select, Skeleton, Badge } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { fmt, uid } from "@/lib/utils";

type VaultItem = {
  id: string;
  card_id: string;
  card_name: string;
  image_small: string | null;
  image_large: string | null;
  set_id: string;
  rarity_tier: string;
  tier_name_th: string;
  tier_name_en: string;
  tier_color: string;
  status: string;
  buyback_points_snapshot: number;
  acquired_at: string;
};

type Address = { id: string; label: string | null; recipient: string; phone: string; line1: string; subdistrict: string | null; district: string | null; province: string | null; postcode: string | null; is_default: boolean };

export default function VaultPage() {
  const { t, lang } = useI18n();
  const { profile, refresh, balance } = useAuth();
  const { push } = useToast();
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("in_vault");
  const [tier, setTier] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [shipOpen, setShipOpen] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<string>("");
  const [form, setForm] = useState({ recipient: "", phone: "", line1: "", subdistrict: "", district: "", province: "", postcode: "" });

  const load = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from("tcg_v_vault")
      .select("id,card_id,card_name,image_small,image_large,set_id,rarity_tier,tier_name_th,tier_name_en,tier_color,status,buyback_points_snapshot,acquired_at")
      .eq("user_id", profile.id)
      .order("acquired_at", { ascending: false })
      .limit(600);
    setItems((data as VaultItem[]) ?? []);
  }, [profile]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!profile) return;
    void supabase
      .from("tcg_addresses")
      .select("id,label,recipient,phone,line1,subdistrict,district,province,postcode,is_default")
      .eq("user_id", profile.id)
      .then(({ data }) => {
        const rows = (data as Address[]) ?? [];
        setAddresses(rows);
        setAddressId(rows.find((r) => r.is_default)?.id ?? rows[0]?.id ?? "");
      });
  }, [profile, shipOpen]);

  const filtered = useMemo(() => {
    let rows = items ?? [];
    if (status !== "all") rows = rows.filter((i) => i.status === status);
    if (tier !== "all") rows = rows.filter((i) => i.rarity_tier === tier);
    if (q) rows = rows.filter((i) => i.card_name.toLowerCase().includes(q.toLowerCase()) || i.set_id.includes(q.toLowerCase()));
    return rows;
  }, [items, status, tier, q]);

  const selectedItems = useMemo(() => (items ?? []).filter((i) => selected.has(i.id)), [items, selected]);
  const selectedValue = selectedItems.reduce((s, i) => s + i.buyback_points_snapshot, 0);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelected(new Set(filtered.filter((i) => i.status === "in_vault").map((i) => i.id)));
  };

  const buyback = async () => {
    if (!selectedItems.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_buyback_cards", {
      p_vault_ids: selectedItems.map((i) => i.id),
      p_idem: uid(),
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? `ขายคืน ${data.items_sold} ใบ ได้ +${fmt(data.points_added)} พอยต์` : `Sold ${data.items_sold} cards for +${fmt(data.points_added)} pts`, "success");
    setSelected(new Set());
    await Promise.all([load(), refresh()]);
  };

  const submitShipping = async () => {
    if (!selectedItems.length) return;
    setBusy(true);
    let addrId = addressId;
    if (!addrId) {
      if (!form.recipient || !form.phone || !form.line1) {
        setBusy(false);
        push(lang === "th" ? "กรอกชื่อผู้รับ เบอร์โทร และที่อยู่" : "Fill recipient, phone and address", "error");
        return;
      }
      const { data: addr, error: addrErr } = await supabase
        .from("tcg_addresses")
        .insert({ user_id: profile!.id, ...form, label: lang === "th" ? "ที่อยู่หลัก" : "Primary", is_default: true })
        .select("id")
        .single();
      if (addrErr) {
        setBusy(false);
        push(addrErr.message, "error");
        return;
      }
      addrId = addr.id;
    }
    const { data, error } = await supabase.rpc("tcg_request_shipping", {
      p_vault_ids: selectedItems.map((i) => i.id),
      p_address_id: addrId,
      p_idem: uid(),
    });
    setBusy(false);
    if (error) {
      push(error.message.includes("INSUFFICIENT") ? (lang === "th" ? "พอยต์ไม่พอสำหรับค่าส่ง" : "Not enough points for shipping") : error.message, "error");
      return;
    }
    push(lang === "th" ? `สร้างคำขอจัดส่งแล้ว (ค่าส่ง ${fmt(data.fee_points)} พอยต์)` : `Shipping requested (fee ${fmt(data.fee_points)} pts)`, "success");
    setShipOpen(false);
    setSelected(new Set());
    await Promise.all([load(), refresh()]);
  };

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block"><Button>{t("nav.login")}</Button></Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 pb-28 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("vault.title")}</h1>
          <p className="mt-1 text-sm text-white/45">{t("vault.sub")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className="border-gold/25 bg-gold/10 text-gold"><Coins className="h-3 w-3" /> {fmt(balance)}</Badge>
          <Badge>{filtered.length} {lang === "th" ? "ใบ" : "cards"}</Badge>
        </div>
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_160px_160px_auto]">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === "th" ? "ค้นหาชื่อการ์ด / ชุด" : "Search card or set"} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="in_vault">{t("vault.invault")}</option>
          <option value="buyback_sold">{t("vault.sold")}</option>
          <option value="shipping_pending">{lang === "th" ? "รอแพ็ก" : "Pending"}</option>
          <option value="shipped">{lang === "th" ? "จัดส่งแล้ว" : "Shipped"}</option>
          <option value="all">{t("common.all")}</option>
        </Select>
        <Select value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="all">{lang === "th" ? "ทุกระดับ" : "All tiers"}</option>
          <option value="common">Common</option>
          <option value="uncommon">Uncommon</option>
          <option value="rare">Rare</option>
          <option value="ultra">Ultra Rare</option>
          <option value="illustration">Illustration</option>
          <option value="secret">Secret</option>
        </Select>
        <Button variant="ghost" onClick={selectAllVisible} className="whitespace-nowrap">
          <CheckSquare className="h-4 w-4" /> {lang === "th" ? "เลือกทั้งหมด" : "Select all"}
        </Button>
      </div>

      {items === null ? (
        <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
          {Array.from({ length: 14 }).map((_, i) => <Skeleton key={i} className="aspect-[5/7] rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="mt-8 p-12 text-center">
          <Filter className="mx-auto h-8 w-8 text-white/20" />
          <p className="mt-3 text-sm text-white/40">{lang === "th" ? "ยังไม่มีการ์ดในหมวดนี้" : "No cards here yet."}</p>
          <Link href="/packs" className="mt-4 inline-block"><Button variant="gold">{t("home.cta")}</Button></Link>
        </Card>
      ) : (
        <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
          {filtered.map((it) => {
            const isSel = selected.has(it.id);
            const selectable = it.status === "in_vault";
            return (
              <button
                key={it.id}
                onClick={() => selectable && toggle(it.id)}
                className={`group relative overflow-hidden rounded-xl border bg-black/30 p-1 text-left transition ${
                  isSel ? "border-gold/70 ring-2 ring-gold/30" : "border-white/8 hover:border-white/25"
                } ${selectable ? "" : "opacity-60"}`}
              >
                <div className="relative">
                  <CardImage src={it.image_small} alt={it.card_name} className="rounded-lg" />
                  {it.rarity_tier && ["ultra", "illustration", "secret"].includes(it.rarity_tier) && (
                    <div className="pointer-events-none absolute inset-0 holo-shine opacity-25" />
                  )}
                  {selectable && (
                    <span className="absolute right-1 top-1 text-white/70">
                      {isSel ? <CheckSquare className="h-4 w-4 text-gold" /> : <Square className="h-4 w-4" />}
                    </span>
                  )}
                </div>
                <div className="px-1 pt-1.5">
                  <div className="truncate text-[11px] font-medium text-white/85">{it.card_name}</div>
                  <div className="flex items-center justify-between">
                    <span className="truncate text-[9px]" style={{ color: it.tier_color }}>{lang === "th" ? it.tier_name_th : it.tier_name_en}</span>
                    <span className="text-[9px] text-gold/80">{fmt(it.buyback_points_snapshot)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0a0b10f2] px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
            <div className="text-sm">
              <span className="text-white/50">{lang === "th" ? "เลือก" : "Selected"} {selected.size} {lang === "th" ? "ใบ" : "cards"}</span>
              <span className="mx-2 text-white/20">|</span>
              <span className="font-semibold text-gold">{fmt(selectedValue)} {t("common.points")}</span>
            </div>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{t("common.cancel")}</Button>
              <Button variant="gold" size="sm" onClick={buyback} loading={busy}>
                <Coins className="h-4 w-4" /> {t("vault.sell")} (+{fmt(selectedValue)})
              </Button>
              <Button size="sm" onClick={() => setShipOpen(true)} disabled={busy}>
                <Truck className="h-4 w-4" /> {t("vault.ship")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <Modal open={shipOpen} onClose={() => setShipOpen(false)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">{t("vault.ship")}</h3>
          <p className="mt-1 text-xs text-white/45">
            {lang === "th" ? `เลือก ${selected.size} ใบ · ค่าส่งคิดตามยอดรวมการ์ด` : `${selected.size} cards · fee depends on value`}
          </p>

          {addresses.length > 0 && (
            <div className="mt-4 space-y-2">
              {addresses.map((a) => (
                <label key={a.id} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs ${addressId === a.id ? "border-violet/60 bg-violet/10" : "border-white/10"}`}>
                  <input type="radio" checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="mt-0.5" />
                  <span>
                    <span className="font-semibold text-white/80">{a.recipient}</span> · {a.phone}
                    <br />
                    <span className="text-white/45">{a.line1} {a.subdistrict} {a.district} {a.province} {a.postcode}</span>
                  </span>
                </label>
              ))}
              <button onClick={() => setAddressId("")} className="text-[11px] text-violet-300 underline">
                {lang === "th" ? "ใช้ที่อยู่ใหม่" : "Use a new address"}
              </button>
            </div>
          )}

          {!addressId && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Input placeholder={lang === "th" ? "ชื่อผู้รับ" : "Recipient"} value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} />
              <Input placeholder={lang === "th" ? "เบอร์โทร" : "Phone"} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <Input className="sm:col-span-2" placeholder={lang === "th" ? "ที่อยู่ (บ้านเลขที่/ถนน)" : "Address line"} value={form.line1} onChange={(e) => setForm({ ...form, line1: e.target.value })} />
              <Input placeholder={lang === "th" ? "แขวง/ตำบล" : "Subdistrict"} value={form.subdistrict} onChange={(e) => setForm({ ...form, subdistrict: e.target.value })} />
              <Input placeholder={lang === "th" ? "เขต/อำเภอ" : "District"} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
              <Input placeholder={lang === "th" ? "จังหวัด" : "Province"} value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
              <Input placeholder={lang === "th" ? "รหัสไปรษณีย์" : "Postcode"} value={form.postcode} onChange={(e) => setForm({ ...form, postcode: e.target.value })} />
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShipOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={submitShipping} loading={busy}>
              <PackageCheck className="h-4 w-4" /> {lang === "th" ? "ยืนยันคำขอ" : "Confirm"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
