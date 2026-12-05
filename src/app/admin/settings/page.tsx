"use client";
import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { SettingsForm, type SettingField, type SettingSection } from "@/components/admin/settings-form";
import { DiscordWebhooks } from "@/components/admin/notify-webhooks";
import { Card } from "@/components/ui";

const editable: SettingField[] = [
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
  {
    key: "truemoney_receiver_phone",
    label: ["TrueMoney — เบอร์รับอังเปา", "TrueMoney — receiver phone"],
    type: "text",
    hint: [
      "ตัวเลข 10 หลัก ขึ้นต้นด้วย 0 · เว้นว่าง = ใช้ค่าจากเซิร์ฟเวอร์",
      "10 digits starting with 0 · empty = use the server fallback",
    ],
  },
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

function validateSettings(values: Record<string, string>): { ok: true } | { ok: false; message: [string, string] } {
  const phone = (values.truemoney_receiver_phone ?? "").trim();
  if (phone && !/^0\d{9}$/.test(phone)) {
    return {
      ok: false,
      message: [
        "เบอร์รับเงิน TrueMoney ต้องเป็นตัวเลข 10 หลักและขึ้นต้นด้วย 0",
        "TrueMoney receiver phone must be 10 digits starting with 0",
      ],
    };
  }
  return { ok: true };
}

export default function AdminSettings() {
  const { t, lang } = useI18n();

  // Game tuning lives on its own page (Admin → Games) so this form stays about the store.
  const sections = useMemo<SettingSection[]>(() => {
    const keysOf = (predicate: (f: SettingField) => boolean) => editable.filter(predicate).map((f) => f.key);
    return [
      { id: "images", label: ["รูปภาพ", "Images"], keys: keysOf((f) => f.type === "image") },
      { id: "money", label: ["การเงิน · เติม/ถอน", "Money · top-up and withdrawal"], keys: keysOf((f) => /_thb$|_points$|exchange_rate|topup|withdrawal|promptpay_|truemoney_/.test(f.key)) },
      // images are their own section above — the store section must not repeat them
      { id: "store", label: ["ข้อมูลร้าน · ช่องทางติดต่อ", "Store profile and contact"], keys: keysOf((f) => f.type !== "image" && !/_thb$|_points$|exchange_rate|topup|withdrawal|promptpay_|truemoney_/.test(f.key)) },
    ];
  }, []);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.settings")}</h1>
          <p className="mt-1 text-xs text-white/35">
            {lang === "th" ? "ข้อมูลร้าน การเงิน และช่องทางติดต่อ" : "Store profile, money and contact details"}
          </p>
        </div>
      </div>
      <SettingsForm fields={editable} sections={sections} validate={validateSettings} />
      {/* Item 3: Discord notification webhooks (multiple, routed by event) */}
      <Card className="mt-6 p-5">
        <DiscordWebhooks />
      </Card>
    </div>
  );
}
