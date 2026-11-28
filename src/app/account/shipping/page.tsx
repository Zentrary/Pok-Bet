"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Package, Truck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Skeleton, Badge } from "@/components/ui";
import { fmt } from "@/lib/utils";

type ShipItem = { vault_item_id: string; card_name: string; image_small: string | null; tier_color: string };
type Ship = {
  id: string;
  status: string;
  fee_points: number;
  carrier: string | null;
  tracking_no: string | null;
  address_snapshot: { recipient?: string; phone?: string; line1?: string; province?: string; postcode?: string };
  created_at: string;
  items?: ShipItem[];
};

const steps = ["requested", "packing", "shipped", "delivered"];

export default function ShippingPage() {
  const { t, lang } = useI18n();
  const { profile } = useAuth();
  const [rows, setRows] = useState<Ship[] | null>(null);

  useEffect(() => {
    if (!profile) return;
    const load = async () => {
      const { data } = await supabase
        .from("tcg_shipping_requests")
        .select("id,status,fee_points,carrier,tracking_no,address_snapshot,created_at")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });
      const ships = (data as Ship[]) ?? [];
      if (!ships.length) {
        setRows([]);
        return;
      }
      const { data: items } = await supabase
        .from("tcg_shipping_items")
        .select("shipping_id,vault_item_id")
        .in("shipping_id", ships.map((s) => s.id));
      const vaultIds = (items ?? []).map((i) => i.vault_item_id);
      const { data: vault } = vaultIds.length
        ? await supabase.from("tcg_v_vault").select("id,card_name,image_small,tier_color").in("id", vaultIds)
        : { data: [] };
      const vmap = new Map((vault ?? []).map((v) => [v.id, v]));
      setRows(
        ships.map((s) => ({
          ...s,
          items: (items ?? [])
            .filter((i) => i.shipping_id === s.id)
            .map((i) => ({
              vault_item_id: i.vault_item_id,
              card_name: vmap.get(i.vault_item_id)?.card_name ?? "Card",
              image_small: vmap.get(i.vault_item_id)?.image_small ?? null,
              tier_color: vmap.get(i.vault_item_id)?.tier_color ?? "#8B93A7",
            })),
        })),
      );
    };
    void load();
  }, [profile]);

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block"><Button>{t("nav.login")}</Button></Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-extrabold">{t("ship.title")}</h1>
      <p className="mt-1 text-sm text-white/45">
        {lang === "th" ? "ติดตามสถานะการจัดส่งการ์ดจริงของคุณ" : "Track your physical card shipments."}
      </p>

      {rows === null ? (
        <Skeleton className="mt-6 h-40 w-full" />
      ) : rows.length === 0 ? (
        <Card className="mt-6 p-10 text-center">
          <Package className="mx-auto h-8 w-8 text-white/20" />
          <p className="mt-3 text-sm text-white/40">{lang === "th" ? "ยังไม่มีคำขอจัดส่ง" : "No shipping requests yet."}</p>
          <div className="mt-4">
            <Link href="/account/vault"><Button variant="gold">{t("vault.title")}</Button></Link>
          </div>
        </Card>
      ) : (
        <div className="mt-6 space-y-3">
          {rows.map((s) => (
            <Card key={s.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">
                  {lang === "th" ? "คำขอ" : "Request"} #{s.id.slice(0, 8)}
                  <span className="ml-2 text-[11px] font-normal text-white/40">
                    {new Date(s.created_at).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB")}
                  </span>
                </div>
                <Badge className={s.status === "delivered" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-white/15 bg-white/5"}>
                  {s.status === "requested" ? (lang === "th" ? "รอแพ็ก" : "Requested") : s.status === "packing" ? (lang === "th" ? "กำลังแพ็ก" : "Packing") : s.status === "shipped" ? (lang === "th" ? "จัดส่งแล้ว" : "Shipped") : s.status === "delivered" ? (lang === "th" ? "ถึงมือแล้ว" : "Delivered") : s.status}
                </Badge>
              </div>

              <div className="mt-3 flex items-center gap-1">
                {steps.map((st, idx) => {
                  const active = steps.indexOf(s.status) >= idx;
                  return (
                    <div key={st} className="flex flex-1 items-center gap-1">
                      <div className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] ${active ? "bg-violet text-white" : "bg-white/10 text-white/40"}`}>
                        {active ? <Check className="h-3 w-3" /> : idx + 1}
                      </div>
                      {idx < steps.length - 1 && <div className={`h-0.5 flex-1 ${active ? "bg-violet/60" : "bg-white/10"}`} />}
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-white/45">
                <Truck className="h-3.5 w-3.5" />
                {s.carrier ? `${s.carrier} · ${s.tracking_no ?? "-"}` : lang === "th" ? "ยังไม่ระบุขนส่ง" : "Carrier pending"}
                <span className="text-white/20">|</span>
                {lang === "th" ? "ค่าส่ง" : "Fee"} {fmt(s.fee_points)} {t("common.points")}
              </div>

              {s.items && s.items.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {s.items.slice(0, 10).map((i) => (
                    <div key={i.vault_item_id} className="w-12 overflow-hidden rounded border" style={{ borderColor: `${i.tier_color}55` }}>
                      {i.image_small ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={i.image_small} alt={i.card_name} className="aspect-[5/7] w-full object-contain" loading="lazy" />
                      ) : (
                        <div className="aspect-[5/7] bg-white/5" />
                      )}
                    </div>
                  ))}
                  {s.items.length > 10 && <div className="flex items-center px-2 text-[11px] text-white/40">+{s.items.length - 10}</div>}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
