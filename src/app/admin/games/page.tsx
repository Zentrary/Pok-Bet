"use client";
import Link from "next/link";
import { Coins, ExternalLink, Gamepad2, ShieldCheck, Target, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { SettingsForm, type SettingField, type SettingSection } from "@/components/settings-form";

const GAME_KEYS = ["upgrade_enabled", "upgrade_max_chance", "upgrade_difficulty"];

const fields: SettingField[] = [
  {
    key: "upgrade_enabled",
    label: ["เกมตีบวกการ์ด", "Card-upgrade game"],
    type: "toggle",
    hint: [
      "ปิดเกมชั่วคราวได้ทุกเมื่อ — ปิดแล้วผู้เล่นจะกดอัปเกรดไม่ได้",
      "Toggle the game at any time. Disabled blocks every upgrade attempt.",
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
];

const DEFAULT_CONFIG = { enabled: false, maxChance: 70, difficultyPercent: 100 };

export default function AdminGames() {
  const { t, lang } = useI18n();

  const sections: SettingSection[] = [
    { id: "upgrade", label: ["ตีบวกการ์ด · กติกาและโอกาส", "Card upgrade · rules and odds"], keys: GAME_KEYS },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.games")}</h1>
          <p className="mt-1 text-xs text-white/35">
            {lang === "th" ? "เปิด/ปิดเกม และปรับโอกาสสำเร็จของเกมการ์ด" : "Turn card games on or off and tune their odds"}
          </p>
        </div>
        <Link
          href="/games/upgrade"
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <ExternalLink className="h-3.5 w-3.5" /> {lang === "th" ? "เปิดหน้าเกม" : "Open the game"}
        </Link>
      </div>

      <Card className="mt-4 flex items-start gap-3 p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet/25 bg-violet/10 text-violet-200">
          <Gamepad2 className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <div className="font-display text-sm font-bold text-white/85">
            {t("games.upgrade.title")} <span className="ml-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white/40">/games/upgrade</span>
          </div>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-3">
            {[
              { icon: Coins, text: lang === "th" ? "ผู้เล่นส่งการ์ดจากคลังเพื่อแลกการ์ดเป้าหมาย" : "Players trade vault cards for a target card" },
              { icon: Target, text: lang === "th" ? "โอกาสคิดจากมูลค่าที่ส่ง ÷ มูลค่าเป้าหมาย" : "Odds come from submitted ÷ target value" },
              { icon: ShieldCheck, text: lang === "th" ? "ทุกผลลัพธ์ใช้การ์ดที่ส่งทิ้ง และบันทึกไว้ตรวจสอบ" : "Every attempt consumes cards and is logged" },
            ].map((row) => (
              <div key={row.text} className="flex items-center gap-2 rounded-lg bg-black/20 px-2.5 py-2 text-[11px] leading-4 text-white/45">
                <row.icon className="h-3.5 w-3.5 shrink-0 text-white/25" />
                <span className="min-w-0">{row.text}</span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <SettingsForm
        fields={fields}
        sections={sections}
        defaults={{ upgrade_enabled: "1", upgrade_max_chance: "70", upgrade_difficulty: "100" }}
        groupSave={async (changed, values) => {
          const touchesConfig = changed.some((field) => GAME_KEYS.includes(field.key));
          if (!touchesConfig) return null;
          // All three values are committed together so the server never reads a half-saved config.
          const { error } = await supabase.rpc("tcg_admin_save_upgrade_config", {
            p_enabled: values.upgrade_enabled === "1",
            p_max_chance: Number(values.upgrade_max_chance || DEFAULT_CONFIG.maxChance),
            p_difficulty: Number(values.upgrade_difficulty || DEFAULT_CONFIG.difficultyPercent),
          });
          return error ? { error } : null;
        }}
      />
    </div>
  );
}
