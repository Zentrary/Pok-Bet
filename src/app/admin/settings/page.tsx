"use client";
import { useEffect, useMemo, useState } from "react";
import { Save } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { ImageUpload } from "@/components/image-upload";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { cn } from "@/lib/utils";

type Field = {
  key: string;
  label: [string, string];
  type: "text" | "number" | "image" | "toggle";
  folder?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: [string, string];
  options?: { value: string; label: [string, string] }[];
};

const editable: Field[] = [
  { key: "store_name", label: ["ชื่อร้าน", "Store name"], type: "text" },
  { key: "store_tagline", label: ["สโลแกน", "Tagline"], type: "text" },
  {
    key: "logo_url",
    label: ["โลโก้ร้าน", "Store logo"],
    type: "image",
    folder: "brand",
    hint: ["เว้นว่าง = หัวเว็บแสดงแค่ตัวอักษร TCGBet", "Empty = the header shows the TCGBet wordmark only"],
  },
  {
    key: "card_back_url",
    label: ["รูปหลังการ์ด", "Card back image"],
    type: "image",
    folder: "cards",
    hint: ["ใช้เป็นด้านหลังของการ์ดตอนเปิดซอง", "Used as the back face while packs are opened"],
  },
  { key: "promptpay_id", label: ["PromptPay (เบอร์/เลขบัตร)", "PromptPay ID"], type: "text" },
  { key: "promptpay_name", label: ["ชื่อบัญชี PromptPay", "PromptPay name"], type: "text" },
  { key: "exchange_rate_baht_per_point", label: ["บาทต่อ 1 พอยต์", "THB per point"], type: "number" },
  { key: "min_topup_thb", label: ["เติมขั้นต่ำ (บาท)", "Min top-up (THB)"], type: "number" },
  { key: "max_topup_thb", label: ["เติมสูงสุด (บาท)", "Max top-up (THB)"], type: "number" },
  { key: "shipping_fee_points", label: ["ค่าส่ง (พอยต์)", "Shipping fee (pts)"], type: "number" },
  { key: "free_shipping_threshold_points", label: ["ส่งฟรีเมื่อมูลค่า ≥", "Free shipping above"], type: "number" },
  { key: "support_contact", label: ["ช่องทางติดต่อ (ข้อความ)", "Support contact (text)"], type: "text" },
  { key: "contact_facebook", label: ["Facebook (ลิงก์)", "Facebook (link)"], type: "text" },
  { key: "contact_tiktok", label: ["TikTok (ลิงก์/@username)", "TikTok (link/@username)"], type: "text" },
  { key: "contact_instagram", label: ["Instagram (ลิงก์/@username)", "Instagram (link/@username)"], type: "text" },
  { key: "contact_email", label: ["Email ติดต่อ", "Contact email"], type: "text" },
  { key: "topup_slip_max_mb", label: ["ขนาดสลิปสูงสุด (MB)", "Max slip size (MB)"], type: "number" },
  {
    key: "withdrawal_enabled",
    label: ["ระบบถอนเงิน", "Withdrawals"],
    type: "toggle",
    hint: [
      "ปิด = ผู้เล่นส่งคำขอถอนเงินไม่ได้ (คำขอที่ค้างอยู่ยังจัดการได้ปกติ)",
      "Off = players cannot submit new withdrawal requests (pending ones can still be reviewed)",
    ],
    options: [
      { value: "1", label: ["เปิดรับถอน", "Enabled"] },
      { value: "0", label: ["ปิดชั่วคราว", "Disabled"] },
    ],
  },
  {
    key: "upgrade_enabled",
    label: ["เกมตีบวกการ์ด", "Card-upgrade game"],
    type: "toggle",
    hint: [
      "ปิดไว้เป็นค่าเริ่มต้น — เปิดได้หลังตรวจสอบข้อกำหนดทางกฎหมายและความพร้อมของระบบแล้วเท่านั้น",
      "Off by default. Enable only after reviewing legal requirements and operational readiness.",
    ],
    options: [
      { value: "1", label: ["เปิดเกม", "Enabled"] },
      { value: "0", label: ["ปิดเกม", "Disabled"] },
    ],
  },
  {
    key: "upgrade_max_chance",
    label: ["เพดานโอกาสสำเร็จ (%)", "Maximum success chance (%)"],
    type: "number",
    min: 1,
    max: 70,
    step: 1,
    hint: ["กำหนดได้ 1–70% เท่านั้น ฐานข้อมูลจะปฏิเสธค่าที่เกิน 70%", "Set from 1–70% only. The database rejects anything above 70%."],
  },
  {
    key: "upgrade_difficulty",
    label: ["ตัวปรับความยาก (%)", "Difficulty multiplier (%)"],
    type: "number",
    min: 25,
    max: 200,
    step: 1,
    hint: ["25–200% · ค่าสูงขึ้นทำให้โอกาสมากขึ้น ค่าต่ำลงทำให้ยากขึ้น", "25–200% · Higher makes upgrades easier; lower makes them harder."],
  },
  { key: "min_withdrawal_thb", label: ["ถอนขั้นต่ำ (บาท)", "Min withdrawal (THB)"], type: "number" },
  { key: "max_withdrawal_thb", label: ["ถอนสูงสุด/ครั้ง (บาท)", "Max per withdrawal (THB)"], type: "number" },
  { key: "withdrawal_fee_thb", label: ["ค่าธรรมเนียมถอน (บาท)", "Withdrawal fee (THB)"], type: "number" },
  {
    key: "withdrawal_note",
    label: ["ข้อความชี้แจงการถอน", "Withdrawal notice"],
    type: "text",
    hint: ["แสดงบนหน้าถอนเงินของผู้เล่น", "Shown on the player's withdrawal page"],
  },
];

const SETTINGS_DEFAULTS: Record<string, string> = {
  upgrade_enabled: "0",
  upgrade_max_chance: "70",
  upgrade_difficulty: "100",
};

export default function AdminSettings() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [values, setValues] = useState<Record<string, string>>({});
  const [original, setOriginal] = useState<Record<string, string>>({});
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
        const merged = { ...SETTINGS_DEFAULTS, ...map };
        setValues(merged);
        setOriginal(merged);
        setLoading(false);
      });
  }, []);

  const changed = useMemo(
    () => editable.filter((f) => (values[f.key] ?? "") !== (original[f.key] ?? "")),
    [values, original],
  );

  const save = async () => {
    if (!changed.length) {
      push(lang === "th" ? "ยังไม่มีการเปลี่ยนแปลง" : "Nothing changed yet", "info");
      return;
    }
    if (changed.some((f) => f.key === "upgrade_max_chance")) {
      const cap = Number(values.upgrade_max_chance);
      if (!Number.isInteger(cap) || cap < 1 || cap > 70) {
        push(lang === "th" ? "เพดานโอกาสต้องเป็นจำนวนเต็มตั้งแต่ 1 ถึง 70 เท่านั้น" : "Maximum success chance must be a whole number from 1 to 70.", "error");
        return;
      }
    }
    if (changed.some((f) => f.key === "upgrade_difficulty")) {
      const difficulty = Number(values.upgrade_difficulty);
      if (!Number.isInteger(difficulty) || difficulty < 25 || difficulty > 200) {
        push(lang === "th" ? "ตัวปรับความยากต้องอยู่ระหว่าง 25 ถึง 200" : "Difficulty multiplier must be from 25 to 200.", "error");
        return;
      }
    }
    const ok = await confirm({
      title: lang === "th" ? "บันทึกการตั้งค่า?" : "Save these settings?",
      body:
        lang === "th"
          ? "ค่าต่อไปนี้จะเปลี่ยนบนหน้าร้านทันทีหลังยืนยัน"
          : "These values go live on the storefront as soon as you confirm.",
      details: changed.map((f) => ({
        label: lang === "th" ? f.label[0] : f.label[1],
        from: (original[f.key] || "—").slice(0, 42),
        to: (values[f.key] || "—").slice(0, 42) || "—",
      })),
      confirmText: lang === "th" ? "ยืนยันบันทึก" : "Save changes",
    });
    if (!ok) return;

    setBusy(true);
    const upgradeKeys = new Set(["upgrade_enabled", "upgrade_max_chance", "upgrade_difficulty"]);
    const regularChanges = changed.filter((field) => !upgradeKeys.has(field.key));
    const results = await Promise.all([
      ...regularChanges.map((field) => {
        const raw = values[field.key] ?? "";
        const value = field.type === "number" ? Number(raw || 0) : raw;
        return supabase.rpc("tcg_admin_upsert_setting", { p_key: field.key, p_value: value });
      }),
      ...(changed.some((field) => upgradeKeys.has(field.key))
        ? [
            supabase.rpc("tcg_admin_save_upgrade_config", {
              p_enabled: values.upgrade_enabled === "1",
              p_max_chance: Number(values.upgrade_max_chance),
              p_difficulty: Number(values.upgrade_difficulty),
            }),
          ]
        : []),
    ]);
    setBusy(false);
    const err = results.find((r) => r.error)?.error;
    if (err) {
      push(err.message, "error");
      return;
    }
    setOriginal({ ...values });
    push(t("common.save"), "success");
  };

  if (loading) return <Skeleton className="h-96 w-full" />;

  const textFields = editable.filter((f) => f.type !== "image" && f.type !== "toggle");
  const imageFields = editable.filter((f) => f.type === "image");
  const toggleFields = editable.filter((f) => f.type === "toggle");

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.settings")}</h1>
        </div>
        <Button onClick={save} loading={busy} disabled={!changed.length}>
          <Save className="h-4 w-4" /> {t("common.save")}
          {changed.length > 0 && (
            <span className="ml-1 rounded-full bg-black/20 px-1.5 text-[10px] font-bold">{changed.length}</span>
          )}
        </Button>
      </div>

      <Card className="mt-4 p-5">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-white/40">
          {lang === "th" ? "รูปภาพ" : "Images"}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {imageFields.map((f) => (
            <div key={f.key}>
              <ImageUpload
                folder={f.folder ?? "uploads"}
                label={lang === "th" ? f.label[0] : f.label[1]}
                hint={f.hint ? (lang === "th" ? f.hint[0] : f.hint[1]) : undefined}
                value={values[f.key] ?? ""}
                onChange={(url) => setValues((v) => ({ ...v, [f.key]: url }))}
                previewClass="h-24 w-24"
              />
              <span className="mt-0.5 block px-1 font-mono text-[10px] text-white/20">{f.key}</span>
            </div>
          ))}
        </div>

        <div className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wider text-white/40">
          {lang === "th" ? "ค่าทั่วไป" : "General"}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {toggleFields.map((f) => (
            <div key={f.key} className="text-xs text-white/50">
              {lang === "th" ? f.label[0] : f.label[1]}
              <div className="mt-1 flex rounded-xl border border-white/10 bg-black/30 p-1">
                {(f.options ?? []).map((o) => {
                  const active = (values[f.key] ?? "") === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setValues((v) => ({ ...v, [f.key]: o.value }))}
                      className={cn(
                        "flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition",
                        active
                          ? "bg-gradient-to-r from-violet-500/40 to-cyan-500/30 text-white shadow-[0_0_16px_-4px_rgba(124,92,255,0.6)] ring-1 ring-violet-400/40"
                          : "text-white/45 hover:text-white/80",
                      )}
                    >
                      {lang === "th" ? o.label[0] : o.label[1]}
                    </button>
                  );
                })}
              </div>
              {f.hint && <span className="mt-1 block px-1 text-[10px] leading-relaxed text-white/30">{lang === "th" ? f.hint[0] : f.hint[1]}</span>}
              <span className="mt-0.5 block px-1 font-mono text-[10px] text-white/20">{f.key}</span>
            </div>
          ))}
          {textFields.map((f) => (
            <label key={f.key} className="text-xs text-white/50">
              {lang === "th" ? f.label[0] : f.label[1]}
              <Input
                className="mt-1"
                type={f.type === "number" ? "number" : "text"}
                min={f.min}
                max={f.max}
                step={f.step}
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
