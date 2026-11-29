"use client";
import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton } from "@/components/ui";

const editable = [
  { key: "store_name", label: ["ชื่อร้าน", "Store name"], type: "text" },
  { key: "store_tagline", label: ["สโลแกน", "Tagline"], type: "text" },
  { key: "logo_url", label: ["โลโก้ร้าน (URL) — เว้นว่าง = แสดงแค่ชื่อ", "Store logo (URL) — empty = text only"], type: "text" },
  { key: "promptpay_id", label: ["PromptPay (เบอร์/เลขบัตร)", "PromptPay ID"], type: "text" },
  { key: "promptpay_name", label: ["ชื่อบัญชี PromptPay", "PromptPay name"], type: "text" },
  { key: "exchange_rate_baht_per_point", label: ["บาทต่อ 1 พอยต์", "THB per point"], type: "number" },
  { key: "min_topup_thb", label: ["เติมขั้นต่ำ (บาท)", "Min top-up (THB)"], type: "number" },
  { key: "max_topup_thb", label: ["เติมสูงสุด (บาท)", "Max top-up (THB)"], type: "number" },
  { key: "shipping_fee_points", label: ["ค่าส่ง (พอยต์)", "Shipping fee (pts)"], type: "number" },
  { key: "free_shipping_threshold_points", label: ["ส่งฟรีเมื่อมูลค่า ≥", "Free shipping above"], type: "number" },
  { key: "support_contact", label: ["ช่องทางติดต่อ", "Support contact"], type: "text" },
  { key: "topup_slip_max_mb", label: ["ขนาดสลิปสูงสุด (MB)", "Max slip size (MB)"], type: "number" },
  { key: "card_back_url", label: ["รูปหลังการ์ด (URL)", "Card back image URL"], type: "text" },
] as const;

export default function AdminSettings() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .then(({ data }) => {
        const map: Record<string, string> = {};
        (data ?? []).forEach((row) => {
          const v = row.value;
          map[row.key] = typeof v === "string" ? v : String(v ?? "");
        });
        setValues(map);
        setLoading(false);
      });
  }, []);

  const save = async () => {
    setBusy(true);
    const results = await Promise.all(
      editable.map((f) => {
        const raw = values[f.key] ?? "";
        const value = f.type === "number" ? Number(raw || 0) : raw;
        return supabase.rpc("tcg_admin_upsert_setting", { p_key: f.key, p_value: value });
      }),
    );
    setBusy(false);
    const err = results.find((r) => r.error)?.error;
    if (err) {
      push(err.message, "error");
      return;
    }
    push(t("common.save"), "success");
  };

  if (loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.settings")}</h1>
          <p className="mt-1 text-xs text-white/45">{lang === "th" ? "ค่าพวกนี้มีผลกับหน้าร้านทันที" : "These values take effect immediately."}</p>
        </div>
        <Button onClick={save} loading={busy}><Save className="h-4 w-4" /> {t("common.save")}</Button>
      </div>

      <Card className="mt-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {editable.map((f) => (
            <label key={f.key} className="text-xs text-white/50">
              {lang === "th" ? f.label[0] : f.label[1]}
              <Input
                className="mt-1"
                type={f.type}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
              <span className="mt-0.5 block font-mono text-[10px] text-white/20">{f.key}</span>
            </label>
          ))}
        </div>
      </Card>
      <p className="mt-3 text-[11px] text-white/30">
        {lang === "th" ? "ทุกการแก้ไขถูกบันทึกใน Audit Log พร้อมผู้แก้และเวลา" : "Every change is written to the audit log with actor and timestamp."}
      </p>
    </div>
  );
}
