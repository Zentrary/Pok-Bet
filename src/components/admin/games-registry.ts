"use client";

import { ArrowUpDown, Bird, Bomb, Castle, CircleDot, Club, Coins, Dices, Disc3, Fish, Gamepad2, Gauge, Gem, Hash, Layers, Repeat, Spade, Ticket, TrendingUp, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { FISH_SPECIES } from "@/lib/fishing";
import type { SettingField } from "@/components/admin/settings-form";

/**
 * The admin games registry (Round 50: split out of the games page).
 *
 * Each game declares its setting keys, fields and optional atomic group-save here; the
 * index page lists them and every game gets its own settings page at /admin/games/<id>.
 * Kept deliberately terse — labels and ranges only, no descriptive copy.
 */

export type GameEntry = {
  id: string;
  /** Lobby shelf this game belongs to — the admin index groups by it, like the hub. */
  category: "cards" | "points" | "boxes";
  /** Setting keys owned by this game. */
  keys: string[];
  fields: SettingField[];
  defaults: Record<string, string>;
  label: [string, string];
  route: string;
  icon: typeof Gamepad2;
  /** Optional atomic save, used when a game's keys must be committed together server-side. */
  groupSave?: (changed: SettingField[], values: Record<string, string>) => Promise<{ error: { message: string } | null } | null>;
  /** Optional per-game validation run before saving. */
  validate?: (values: Record<string, string>) => { ok: false; message: [string, string] } | { ok: true };
};

const UPGRADE_KEYS = ["upgrade_enabled", "upgrade_max_chance", "upgrade_min_chance", "upgrade_difficulty"];

type CasinoNumberSpec = {
  key: string;
  label: [string, string];
  min: number;
  max: number;
  step: number;
  default: number;
  hint?: [string, string];
};

/**
 * One settings-page row per tunable knob. The RPCs clamp the same keys, so an
 * out-of-range value can never make the browser and settlement disagree.
 */
async function saveCasinoSettings(changed: SettingField[], values: Record<string, string>) {
  const payload: Record<string, string | number> = {};
  for (const field of changed) {
    const raw = values[field.key] ?? "";
    payload[field.key] = field.type === "number" ? Number(raw || 0) : raw;
  }
  const { error } = await supabase.rpc("tcg_admin_upsert_settings", { p_settings: payload });
  return error ? { error } : null;
}

function casinoEntry(args: {
  id: string;
  label: [string, string];
  route: string;
  icon: GameEntry["icon"];
  enabledLabel: [string, string];
  numbers: CasinoNumberSpec[];
  validateExtra?: (values: Record<string, string>) => { ok: false; message: [string, string] } | { ok: true };
}): GameEntry {
  const enabledKey = `${args.id}_enabled`;
  const fields: SettingField[] = [
    {
      key: enabledKey,
      label: args.enabledLabel,
      type: "toggle",
      options: [
        { value: "1", label: ["เปิดเกม", "Enabled"] },
        { value: "0", label: ["ปิดเกม", "Disabled"] },
      ],
    },
    ...args.numbers.map((n) => ({
      key: n.key,
      label: n.label,
      type: "number" as const,
      min: n.min,
      max: n.max,
      step: n.step,
      hint: n.hint,
    })),
  ];
  const defaults: Record<string, string> = { [enabledKey]: "1" };
  for (const n of args.numbers) defaults[n.key] = String(n.default);
  return {
    id: args.id,
    category: "points",
    keys: fields.map((f) => f.key),
    fields,
    defaults,
    label: args.label,
    route: args.route,
    icon: args.icon,
    groupSave: saveCasinoSettings,
    validate: (values) => {
      for (const n of args.numbers) {
        const raw = values[n.key];
        if (raw === undefined || raw === "") continue;
        const num = Number(raw);
        if (!Number.isFinite(num) || num < n.min || num > n.max) {
          return {
            ok: false,
            message: [
              `${n.label[0]} ต้องอยู่ระหว่าง ${n.min}–${n.max}`,
              `${n.label[1]} must be between ${n.min} and ${n.max}.`,
            ],
          };
        }
        if (Number.isInteger(n.step) && n.step >= 1 && !Number.isInteger(num)) {
          return {
            ok: false,
            message: [
              `${n.label[0]} ต้องเป็นจำนวนเต็ม`,
              `${n.label[1]} must be a whole number.`,
            ],
          };
        }
        if (n.step > 0) {
          const steps = num / n.step;
          if (Math.abs(steps - Math.round(steps)) > 1e-7) {
            return {
              ok: false,
              message: [
                `${n.label[0]} ต้องเพิ่มทีละ ${n.step}`,
                `${n.label[1]} must use increments of ${n.step}.`,
              ],
            };
          }
        }
      }
      for (const n of args.numbers) {
        if (!n.key.endsWith("_min_stake")) continue;
        const maxKey = `${n.key.slice(0, -"_min_stake".length)}_max_stake`;
        if (args.numbers.some((other) => other.key === maxKey)) {
          const min = Number(values[n.key]);
          const max = Number(values[maxKey]);
          if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
            return {
              ok: false,
              message: ["เดิมพันขั้นต่ำต้องไม่มากกว่าเพดานสูงสุด", "Minimum stake cannot exceed maximum stake."],
            };
          }
        }
      }
      return args.validateExtra ? args.validateExtra(values) : { ok: true };
    },
  };
}

const stakeHint = (unit: string): [string, string] => [
  `ตั้ง 1 เพื่อเปิดเดิมพัน ${unit} · ใช้กับเกมนี้เท่านั้น`,
  `Set 1 to allow a 1-point ${unit} · this game only`,
];

const fishEconomyNumbers = (): CasinoNumberSpec[] => [
  {
    key: "fish_min_stake",
    label: ["ค่ากระสุนขั้นต่ำต่อนัด (พอยต์)", "Min shot cost (points)"],
    min: 1,
    max: 100000,
    step: 1,
    default: 10,
    hint: stakeHint("นัด"),
  },
  {
    key: "fish_max_stake",
    label: ["ค่ากระสุนสูงสุดต่อนัด (พอยต์)", "Max shot cost (points)"],
    min: 1,
    max: 100000,
    step: 1,
    default: 100000,
    hint: ["สูงสุด 100,000 พอยต์ต่อนัด", "Up to 100,000 points per shot"],
  },
  ...FISH_SPECIES.flatMap((fish): CasinoNumberSpec[] => [
    {
      key: `fish_${fish.id}_multiplier`,
      label: [`${fish.nameTh} · ตัวคูณ`, `${fish.nameEn} · multiplier`] as [string, string],
      min: 1,
      max: 100000,
      step: 1,
      default: fish.multiplier,
      hint: [`ผลตอบแทนรวมเมื่อจับได้ (เดิมพัน × ${fish.multiplier})`, `Total return on a catch (stake × ${fish.multiplier})`] as [string, string],
    },
    {
      key: `fish_${fish.id}_chance`,
      label: [`${fish.nameTh} · โอกาสจับ (%)`, `${fish.nameEn} · catch chance (%)`],
      min: 0.01,
      max: 100,
      step: 0.01,
      default: fish.chanceBp / 100,
      hint: ["เปอร์เซ็นต์ เช่น 48 = 48% · 0.96 = 0.96%", "Percent, e.g. 48 = 48% · 0.96 = 0.96%"] as [string, string],
    },
  ]),
];

export const GAMES: GameEntry[] = [
  {
    id: "upgrade",
    category: "cards",
    keys: UPGRADE_KEYS,
    label: ["ตีบวกการ์ด", "Card upgrade"],
    route: "/games/upgrade",
    icon: Zap,
    fields: [
      {
        key: "upgrade_enabled",
        label: ["เกมตีบวกการ์ด", "Card-upgrade game"],
        type: "toggle",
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
        hint: ["1–70%", "1–70%"],
      },
      {
        key: "upgrade_min_chance",
        label: ["โอกาสขั้นต่ำ / ไม้ตายเดิมพัน (%)", "Minimum chance / floor (%)"],
        type: "number",
        min: 1,
        max: 20,
        step: 1,
        hint: [
          "1–20%",
          "1–20%",
        ],
      },
      {
        key: "upgrade_difficulty",
        label: ["ตัวปรับความยาก = RTP ของเกม (%)", "Difficulty = game RTP (%)"],
        type: "number",
        min: 25,
        max: 200,
        step: 1,
        hint: [
          "25–200%",
          "25–200%",
        ],
      },
    ],
    defaults: { upgrade_enabled: "1", upgrade_max_chance: "50", upgrade_min_chance: "5", upgrade_difficulty: "82" },
    validate: (values) => {
      const cap = Number(values.upgrade_max_chance);
      if (!Number.isInteger(cap) || cap < 1 || cap > 70) {
        return { ok: false, message: ["เพดานโอกาสต้องเป็นจำนวนเต็ม 1–70", "Maximum chance must be a whole number from 1 to 70."] };
      }
      const difficulty = Number(values.upgrade_difficulty);
      if (!Number.isInteger(difficulty) || difficulty < 25 || difficulty > 200) {
        return { ok: false, message: ["ตัวปรับความยากต้องอยู่ระหว่าง 25–200", "Difficulty must be between 25 and 200."] };
      }
      const minChance = Number(values.upgrade_min_chance);
      if (!Number.isInteger(minChance) || minChance < 1 || minChance > Math.min(20, cap)) {
        return { ok: false, message: ["โอกาสขั้นต่ำต้องเป็นจำนวนเต็ม 1–20 และไม่เกินเพดานโอกาส", "Minimum chance must be 1–20 and no higher than the odds cap."] };
      }
      return { ok: true };
    },
    groupSave: async (_changed, values) => {
      // All four values commit together so the server never reads a half-saved config.
      const { error } = await supabase.rpc("tcg_admin_save_upgrade_config", {
        p_enabled: values.upgrade_enabled === "1",
        p_max_chance: Number(values.upgrade_max_chance || 50),
        p_difficulty: Number(values.upgrade_difficulty || 82),
        p_min_chance: Number(values.upgrade_min_chance || 5),
      });
      return error ? { error } : null;
    },
  },
  {
    id: "tradeup",
    category: "cards",
    keys: ["tradeup_enabled", "tradeup_fee_percent", "tradeup_max_chance_percent"],
    label: ["แลกขั้นการ์ด", "Card trade-up"],
    route: "/games/tradeup",
    icon: Repeat,
    fields: [
      {
        key: "tradeup_enabled",
        label: ["เกมแลกขั้นการ์ด", "Card trade-up game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "tradeup_fee_percent",
        // CHANGED (Round 54): with ratio odds this is once again what it says — the house
        // edge trimmed off the fair value ratio, not the whole chance.
        label: ["ค่าธรรมเนียม = ส่วนหัก house edge (% จากโอกาสตามมูลค่า)", "House edge (% off the fair value-ratio chance)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50% · โอกาส = มูลค่าที่ใส่ ÷ มูลค่าเป้าหมาย × (100 − ค่านี้)", "0–50% · chance = stake ÷ target value × (100 − this)"],
      },
      {
        key: "tradeup_max_chance_percent",
        // The ceiling the ratio can never cross, no matter how much value is fed in.
        label: ["โอกาสสำเร็จสูงสุด (%)", "Maximum success chance (%)"],
        type: "number",
        min: 1,
        max: 95,
        step: 1,
        hint: ["1–95% · โอกาสจริงไต่ตามมูลค่าการ์ดที่ใส่ ไม่เกินค่านี้", "1–95% · the real chance climbs with card value, never past this"],
      },
    ],
    defaults: { tradeup_enabled: "1", tradeup_fee_percent: "10", tradeup_max_chance_percent: "90" },
    validate: (values) => {
      const fee = Number(values.tradeup_fee_percent);
      if (!Number.isInteger(fee) || fee < 0 || fee > 50) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–50", "The fee must be a whole number from 0 to 50."] };
      }
      const cap = Number(values.tradeup_max_chance_percent);
      if (!Number.isInteger(cap) || cap < 1 || cap > 95) {
        return { ok: false, message: ["โอกาสสูงสุดต้องเป็นจำนวนเต็ม 1–95", "The maximum chance must be a whole number from 1 to 95."] };
      }
      return { ok: true };
    },
  },
  {
    id: "casebreak",
    category: "cards",
    keys: ["casebreak_enabled", "casebreak_edge_percent", "casebreak_max_cards"],
    label: ["ทุบกองการ์ด", "Case break"],
    route: "/games/casebreak",
    icon: Layers,
    fields: [
      {
        key: "casebreak_enabled",
        label: ["เกมทุบกองการ์ด", "Case break game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "casebreak_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50%", "0–50%"],
      },
      {
        key: "casebreak_max_cards",
        label: ["จำนวนการ์ดสูงสุดต่อกอง (ใบ)", "Max cards per pile"],
        type: "number",
        min: 5,
        max: 200,
        step: 1,
        hint: ["5–200", "5–200"],
      },
    ],
    defaults: { casebreak_enabled: "1", casebreak_edge_percent: "12", casebreak_max_cards: "50" },
    validate: (values) => {
      const edge = Number(values.casebreak_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 50) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–50", "The edge must be a whole number from 0 to 50."] };
      }
      const maxCards = Number(values.casebreak_max_cards);
      if (!Number.isInteger(maxCards) || maxCards < 5 || maxCards > 200) {
        return { ok: false, message: ["จำนวนการ์ดต่อกองต้องอยู่ระหว่าง 5–200", "Cards per pile must be between 5 and 200."] };
      }
      return { ok: true };
    },
  },
  {
    id: "crash",
    category: "points",
    keys: ["crash_enabled", "crash_edge_percent", "crash_max_multiplier", "crash_max_stake"],
    label: ["แครช", "Crash"],
    route: "/games/crash",
    icon: TrendingUp,
    fields: [
      {
        key: "crash_enabled",
        label: ["เกม Crash", "Crash game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "crash_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "crash_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 2,
        max: 100,
        step: 1,
        hint: ["2–100", "2–100"],
      },
      {
        key: "crash_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["1–100,000", "1–100,000"],
      },
    ],
    defaults: { crash_enabled: "1", crash_edge_percent: "3", crash_max_multiplier: "25", crash_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.crash_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const cap = Number(values.crash_max_multiplier);
      if (!Number.isInteger(cap) || cap < 2 || cap > 100) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 2–100", "The multiplier cap must be between 2 and 100."] };
      }
      const stake = Number(values.crash_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "mines",
    category: "points",
    keys: ["mines_enabled", "mines_edge_percent", "mines_max_stake", "mines_max_multiplier"],
    label: ["กับระเบิดการ์ด", "Card mines"],
    route: "/games/mines",
    icon: Bomb,
    fields: [
      {
        key: "mines_enabled",
        label: ["เกมกับระเบิดการ์ด", "Card mines game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "mines_edge_percent",
        label: ["ค่าธรรมเนียม (%)", "Fee (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "mines_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["1–100,000", "1–100,000"],
      },
      {
        key: "mines_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 1,
        max: 10000,
        step: 1,
        hint: ["1–10,000", "1–10,000"],
      },
    ],
    defaults: { mines_enabled: "1", mines_edge_percent: "3", mines_max_stake: "100000", mines_max_multiplier: "250" },
    validate: (values) => {
      const edge = Number(values.mines_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–20", "The fee must be a whole number from 0 to 20."] };
      }
      const stake = Number(values.mines_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      const cap = Number(values.mines_max_multiplier);
      if (!Number.isInteger(cap) || cap < 1 || cap > 10000) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 1–10,000", "The multiplier cap must be between 1 and 10,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "buyback",
    category: "cards",
    keys: ["buyback_fee_enabled", "buyback_fee_percent"],
    label: ["ขายคืนการ์ด", "Card buyback"],
    route: "/account/vault",
    icon: Coins,
    fields: [
      {
        key: "buyback_fee_enabled",
        label: ["เก็บค่าธรรมเนียมการขายคืน", "Charge a resale fee"],
        type: "toggle",
        options: [
          { value: "1", label: ["เก็บค่าธรรมเนียม", "Fee on"] },
          { value: "0", label: ["ไม่เก็บ", "Fee off"] },
        ],
      },
      {
        key: "buyback_fee_percent",
        label: ["เปอร์เซ็นต์ค่าธรรมเนียม (%)", "Fee percentage (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50%", "0–50%"],
      },
    ],
    defaults: { buyback_fee_enabled: "1", buyback_fee_percent: "7" },
    validate: (values) => {
      const percent = Number(values.buyback_fee_percent);
      if (!Number.isInteger(percent) || percent < 0 || percent > 50) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–50", "The fee must be a whole number from 0 to 50."] };
      }
      return { ok: true };
    },
    groupSave: async (_changed, values) => {
      const { error } = await supabase.rpc("tcg_admin_save_buyback_fee", {
        p_percent: Number(values.buyback_fee_percent || 0),
        p_enabled: values.buyback_fee_enabled === "1",
      });
      return error ? { error } : null;
    },
  },
  {
    id: "plinko",
    category: "points",
    keys: ["plinko_enabled", "plinko_max_stake"],
    label: ["พลิงโก้", "Plinko"],
    route: "/games/plinko",
    icon: CircleDot,
    fields: [
      {
        key: "plinko_enabled",
        label: ["เกม Plinko", "Plinko game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "plinko_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["RTP คงที่จากตารางจ่าย", "RTP คงที่จากตารางจ่าย"],
      },
    ],
    defaults: { plinko_enabled: "1", plinko_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.plinko_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "limbo",
    category: "points",
    keys: ["limbo_enabled", "limbo_edge_percent", "limbo_max_target", "limbo_max_stake"],
    label: ["ลิมโบ", "Limbo"],
    route: "/games/limbo",
    icon: Gauge,
    fields: [
      {
        key: "limbo_enabled",
        label: ["เกม Limbo", "Limbo game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "limbo_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "limbo_max_target",
        label: ["เป้าตัวคูณสูงสุดที่ตั้งได้ (×)", "Max selectable target (×)"],
        type: "number",
        min: 2,
        max: 1000000,
        step: 1,
        hint: ["2–1,000,000", "2–1,000,000"],
      },
      {
        key: "limbo_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { limbo_enabled: "1", limbo_edge_percent: "3", limbo_max_target: "10000", limbo_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.limbo_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const target = Number(values.limbo_max_target);
      if (!Number.isInteger(target) || target < 2 || target > 1000000) {
        return { ok: false, message: ["เป้าตัวคูณต้องอยู่ระหว่าง 2–1,000,000", "The target cap must be between 2 and 1,000,000."] };
      }
      const stake = Number(values.limbo_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "dice",
    category: "points",
    keys: ["dice_enabled", "dice_edge_percent", "dice_max_stake"],
    label: ["ไดซ์", "Dice"],
    route: "/games/dice",
    icon: Dices,
    fields: [
      {
        key: "dice_enabled",
        label: ["เกม Dice", "Dice game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "dice_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "dice_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { dice_enabled: "1", dice_edge_percent: "3", dice_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.dice_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const stake = Number(values.dice_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "wheel",
    category: "points",
    keys: ["wheel_enabled", "wheel_max_stake"],
    label: ["วงล้อแรร์", "Rarity wheel"],
    route: "/games/wheel",
    icon: Disc3,
    fields: [
      {
        key: "wheel_enabled",
        label: ["เกมวงล้อแรร์", "Rarity wheel game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "wheel_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["RTP คงที่ ~93.3% จากผังวงล้อ", "RTP คงที่ ~93.3% จากผังวงล้อ"],
      },
    ],
    defaults: { wheel_enabled: "1", wheel_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.wheel_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  casinoEntry({
    id: "roulette",
    label: ["รูเล็ต", "Roulette"],
    route: "/games/roulette",
    icon: CircleDot,
    enabledLabel: ["เกมรูเล็ต", "Roulette game"],
    numbers: [
      { key: "roulette_min_stake", label: ["เดิมพันขั้นต่ำต่อครั้ง (พอยต์)", "Min stake per spin (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("ครั้ง") },
      { key: "roulette_max_stake", label: ["เดิมพันรวมสูงสุดต่อครั้ง (พอยต์)", "Max total stake per spin (points)"], min: 1, max: 100000, step: 1, default: 100000, hint: ["ผลรวมทุกช่องต้องไม่เกินค่านี้", "Sum of all bets cannot exceed this"] },
      { key: "roulette_straight_payout", label: ["เลขเดี่ยว · ผลตอบแทนรวม (×)", "Straight up · total return (×)"], min: 1, max: 1000, step: 1, default: 36, hint: ["36 = กำไร 35:1 · รวมเงินเดิมพัน", "36 = 35:1 profit · includes stake"] },
      { key: "roulette_dozen_payout", label: ["โหล/คอลัมน์ · ผลตอบแทนรวม (×)", "Dozen/column · total return (×)"], min: 1, max: 1000, step: 1, default: 3, hint: ["3 = กำไร 2:1", "3 = 2:1 profit"] },
      { key: "roulette_even_payout", label: ["แดง-ดำ/คู่-คี่/สูง-ต่ำ · ผลตอบแทนรวม (×)", "Even-money bets · total return (×)"], min: 1, max: 1000, step: 1, default: 2, hint: ["2 = กำไร 1:1", "2 = 1:1 profit"] },
    ],
  }),
  casinoEntry({
    id: "sicbo",
    label: ["สิกโบ", "Sic Bo"],
    route: "/games/sicbo",
    icon: Dices,
    enabledLabel: ["เกมสิกโบ", "Sic Bo game"],
    numbers: [
      { key: "sicbo_min_stake", label: ["เดิมพันขั้นต่ำต่อช่อง (พอยต์)", "Min stake per spot (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("ช่อง") },
      { key: "sicbo_max_stake", label: ["เดิมพันรวมสูงสุดต่อรอบ (พอยต์)", "Max total stake per roll (points)"], min: 1, max: 100000, step: 1, default: 100000, hint: ["ผลรวมทุกช่องต้องไม่เกินค่านี้", "Sum of all spots cannot exceed this"] },
      { key: "sicbo_small_big_payout", label: ["เล็ก/ใหญ่ · ผลตอบแทนรวม (×)", "Small/Big · total return (×)"], min: 1, max: 10000, step: 1, default: 2 },
      { key: "sicbo_total_4_17_payout", label: ["แต้มรวม 4/17 (×)", "Total 4/17 (×)"], min: 1, max: 100000, step: 1, default: 61 },
      { key: "sicbo_total_5_16_payout", label: ["แต้มรวม 5/16 (×)", "Total 5/16 (×)"], min: 1, max: 100000, step: 1, default: 31 },
      { key: "sicbo_total_6_15_payout", label: ["แต้มรวม 6/15 (×)", "Total 6/15 (×)"], min: 1, max: 100000, step: 1, default: 18 },
      { key: "sicbo_total_7_14_payout", label: ["แต้มรวม 7/14 (×)", "Total 7/14 (×)"], min: 1, max: 100000, step: 1, default: 13 },
      { key: "sicbo_total_8_13_payout", label: ["แต้มรวม 8/13 (×)", "Total 8/13 (×)"], min: 1, max: 100000, step: 1, default: 9 },
      { key: "sicbo_total_9_12_payout", label: ["แต้มรวม 9/10/11/12 (×)", "Total 9/10/11/12 (×)"], min: 1, max: 100000, step: 1, default: 7 },
      { key: "sicbo_any_triple_payout", label: ["ตองใดก็ได้ (×)", "Any triple (×)"], min: 1, max: 100000, step: 1, default: 31 },
      { key: "sicbo_triple_payout", label: ["ตองเฉพาะหน้า (×)", "Specific triple (×)"], min: 1, max: 100000, step: 1, default: 181 },
      { key: "sicbo_double_payout", label: ["คู่เหมือน (×)", "Double (×)"], min: 1, max: 100000, step: 1, default: 11 },
      { key: "sicbo_combo_payout", label: ["คอมโบสองหน้า (×)", "Two-number combo (×)"], min: 1, max: 100000, step: 1, default: 6 },
      { key: "sicbo_single_1_payout", label: ["เลขเดี่ยวออก 1 ลูก (×)", "Single die · 1 hit (×)"], min: 1, max: 100000, step: 1, default: 2 },
      { key: "sicbo_single_2_payout", label: ["เลขเดี่ยวออก 2 ลูก (×)", "Single die · 2 hits (×)"], min: 1, max: 100000, step: 1, default: 3 },
      { key: "sicbo_single_3_payout", label: ["เลขเดี่ยวออก 3 ลูก (×)", "Single die · 3 hits (×)"], min: 1, max: 100000, step: 1, default: 4 },
    ],
  }),
  casinoEntry({
    id: "updown",
    label: ["เซเว่น อัป–ดาวน์", "7 Up 7 Down"],
    route: "/games/updown",
    icon: ArrowUpDown,
    enabledLabel: ["เกมเซเว่น อัป–ดาวน์", "7 Up 7 Down game"],
    numbers: [
      { key: "updown_min_stake", label: ["เดิมพันขั้นต่ำต่อรอบ (พอยต์)", "Min stake per roll (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("รอบ") },
      { key: "updown_max_stake", label: ["เดิมพันรวมสูงสุดต่อรอบ (พอยต์)", "Max total stake per roll (points)"], min: 1, max: 100000, step: 1, default: 100000, hint: ["ต่ำกว่า 10 จะปลดล็อกชิป 1/5 พอยต์", "Below 10 unlocks 1/5-point chips"] },
      { key: "updown_down_payout", label: ["ต่ำ 2–6 · ผลตอบแทนรวม (×)", "Down 2–6 · total return (×)"], min: 1, max: 100, step: 0.1, default: 2.3, hint: ["ทศนิยมได้ เช่น 2.3", "Decimals allowed, e.g. 2.3"] },
      { key: "updown_seven_payout", label: ["เซเว่น 7 · ผลตอบแทนรวม (×)", "Seven 7 · total return (×)"], min: 1, max: 100, step: 0.1, default: 5.7 },
      { key: "updown_up_payout", label: ["สูง 8–12 · ผลตอบแทนรวม (×)", "Up 8–12 · total return (×)"], min: 1, max: 100, step: 0.1, default: 2.3 },
    ],
  }),
  casinoEntry({
    id: "pokdeng",
    label: ["ป๊อกเด้ง", "Pok Deng"],
    route: "/games/pokdeng",
    icon: Spade,
    enabledLabel: ["เกมป๊อกเด้ง", "Pok Deng game"],
    numbers: [
      { key: "pokdeng_min_stake", label: ["เดิมพันขั้นต่ำต่อมือ (พอยต์)", "Min stake per hand (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("มือ") },
      { key: "pokdeng_max_stake", label: ["เดิมพันสูงสุดต่อมือ (พอยต์)", "Max stake per hand (points)"], min: 1, max: 100000, step: 1, default: 100000 },
      { key: "pokdeng_win_profit_percent", label: ["กำไรชนะธรรมดา (% ของเดิมพัน)", "Normal win profit (% of stake)"], min: 0, max: 500, step: 1, default: 60, hint: ["60 = 0.6× · ตัวคูณไพ่พิเศษคูณกับค่านี้", "60 = 0.6× · specials multiply this profit"] },
      { key: "pokdeng_pok_multiplier", label: ["ป็อก 8/9 · ตัวคูณกำไร", "Pok 8/9 · profit multiplier"], min: 0, max: 1000, step: 1, default: 2 },
      { key: "pokdeng_pair_multiplier", label: ["คู่ · ตัวคูณกำไร", "Pair · profit multiplier"], min: 0, max: 1000, step: 1, default: 2 },
      { key: "pokdeng_deng_multiplier", label: ["เด้ง (ดอกเดียวกัน) · ตัวคูณกำไร", "Deng · profit multiplier"], min: 0, max: 1000, step: 1, default: 2 },
      { key: "pokdeng_straight_multiplier", label: ["สเตรท · ตัวคูณกำไร", "Straight · profit multiplier"], min: 0, max: 1000, step: 1, default: 3 },
      { key: "pokdeng_flush_multiplier", label: ["ฟลัช · ตัวคูณกำไร", "Flush · profit multiplier"], min: 0, max: 1000, step: 1, default: 3 },
      { key: "pokdeng_pictures_multiplier", label: ["ไพ่รูป 3 ใบ · ตัวคูณกำไร", "Three pictures · profit multiplier"], min: 0, max: 1000, step: 1, default: 3 },
      { key: "pokdeng_straight_flush_multiplier", label: ["สเตรทฟลัช · ตัวคูณกำไร", "Straight flush · profit multiplier"], min: 0, max: 1000, step: 1, default: 8 },
      { key: "pokdeng_trips_multiplier", label: ["ตอง · ตัวคูณกำไร", "Three of a kind · profit multiplier"], min: 0, max: 1000, step: 1, default: 15 },
      { key: "pokdeng_dealer_draw_max", label: ["ดีลเลอร์จั่วเมื่อแต้มไม่เกิน", "Dealer draws at or below"], min: 0, max: 9, step: 1, default: 4, hint: ["ค่ามาตรฐาน 4 · ดีลเลอร์หยุด 5–9", "Standard 4 · dealer stands 5–9"] },
    ],
  }),
  casinoEntry({
    id: "videopoker",
    label: ["วิดีโอโป๊กเกอร์", "Video Poker"],
    route: "/games/videopoker",
    icon: Club,
    enabledLabel: ["เกมวิดีโอโป๊กเกอร์", "Video Poker game"],
    numbers: [
      { key: "videopoker_min_stake", label: ["เดิมพันขั้นต่ำต่อมือ (พอยต์)", "Min stake per hand (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("มือ") },
      { key: "videopoker_max_stake", label: ["เดิมพันสูงสุดต่อมือ (พอยต์)", "Max stake per hand (points)"], min: 1, max: 100000, step: 1, default: 100000 },
      { key: "videopoker_royal_payout", label: ["รอยัลฟลัช (×)", "Royal flush (×)"], min: 0, max: 100000, step: 1, default: 250 },
      { key: "videopoker_straight_flush_payout", label: ["สเตรทฟลัช (×)", "Straight flush (×)"], min: 0, max: 100000, step: 1, default: 50 },
      { key: "videopoker_quads_payout", label: ["โฟร์การ์ด (×)", "Four of a kind (×)"], min: 0, max: 100000, step: 1, default: 25 },
      { key: "videopoker_full_house_payout", label: ["ฟูลเฮาส์ (×)", "Full house (×)"], min: 0, max: 100000, step: 1, default: 7 },
      { key: "videopoker_flush_payout", label: ["ฟลัช (×)", "Flush (×)"], min: 0, max: 100000, step: 1, default: 5 },
      { key: "videopoker_straight_payout", label: ["สเตรท (×)", "Straight (×)"], min: 0, max: 100000, step: 1, default: 4 },
      { key: "videopoker_trips_payout", label: ["ตอง (×)", "Three of a kind (×)"], min: 0, max: 100000, step: 1, default: 3 },
      { key: "videopoker_two_pair_payout", label: ["ทูแพร์ (×)", "Two pair (×)"], min: 0, max: 100000, step: 1, default: 2 },
      { key: "videopoker_jacks_payout", label: ["แจ็กพอตขึ้นไป (×)", "Jacks or better (×)"], min: 0, max: 100000, step: 1, default: 1, hint: ["0 = ไม่จ่าย · 1 = คืนเดิมพัน", "0 = no payout · 1 = stake back"] },
    ],
  }),
  casinoEntry({
    id: "bingo",
    label: ["บิงโก 75", "Bingo 75"],
    route: "/games/bingo",
    icon: Ticket,
    enabledLabel: ["เกมบิงโก 75", "Bingo 75 game"],
    numbers: [
      { key: "bingo_min_stake", label: ["เดิมพันขั้นต่ำต่อการ์ด (พอยต์)", "Min stake per card (points)"], min: 1, max: 100000, step: 1, default: 10, hint: stakeHint("การ์ด") },
      { key: "bingo_max_stake", label: ["เดิมพันสูงสุดต่อการ์ด (พอยต์)", "Max stake per card (points)"], min: 1, max: 100000, step: 1, default: 100000 },
      { key: "bingo_max_cards", label: ["จำนวนการ์ดสูงสุดต่อรอบ", "Max cards per round"], min: 1, max: 4, step: 1, default: 4, hint: ["ผู้เล่นเลือกซื้อ 1 ถึงค่านี้", "Players may buy 1 up to this many"] },
      { key: "bingo_ball_limit", label: ["จำนวนลูกที่จั่วต่อรอบ", "Balls drawn per round"], min: 10, max: 40, step: 1, default: 40, hint: ["ตารางจ่ายชั้นสุดท้ายควรอยู่ไม่เกินค่านี้", "Last payout tier should end at or before this"] },
      { key: "bingo_tier1_max_ball", label: ["ชั้น 1 · ครบเส้นไม่เกินลูกที่", "Tier 1 · line by ball"], min: 1, max: 40, step: 1, default: 20 },
      { key: "bingo_tier1_payout", label: ["ชั้น 1 · ผลตอบแทน (×)", "Tier 1 · payout (×)"], min: 0, max: 10000, step: 0.1, default: 17 },
      { key: "bingo_tier2_max_ball", label: ["ชั้น 2 · ครบเส้นไม่เกินลูกที่", "Tier 2 · line by ball"], min: 1, max: 40, step: 1, default: 25 },
      { key: "bingo_tier2_payout", label: ["ชั้น 2 · ผลตอบแทน (×)", "Tier 2 · payout (×)"], min: 0, max: 10000, step: 0.1, default: 5 },
      { key: "bingo_tier3_max_ball", label: ["ชั้น 3 · ครบเส้นไม่เกินลูกที่", "Tier 3 · line by ball"], min: 1, max: 40, step: 1, default: 30 },
      { key: "bingo_tier3_payout", label: ["ชั้น 3 · ผลตอบแทน (×)", "Tier 3 · payout (×)"], min: 0, max: 10000, step: 0.1, default: 2 },
      { key: "bingo_tier4_max_ball", label: ["ชั้น 4 · ครบเส้นไม่เกินลูกที่", "Tier 4 · line by ball"], min: 1, max: 40, step: 1, default: 35 },
      { key: "bingo_tier4_payout", label: ["ชั้น 4 · ผลตอบแทน (×)", "Tier 4 · payout (×)"], min: 0, max: 10000, step: 0.1, default: 1 },
      { key: "bingo_tier5_payout", label: ["ชั้น 5 · หลังชั้น 4 ถึงลูกสุดท้าย (×)", "Tier 5 · after tier 4 to last ball (×)"], min: 0, max: 10000, step: 0.1, default: 0.5, hint: ["0.5 = คืนครึ่งเดียว · 0 = ไม่จ่าย", "0.5 = half back · 0 = no payout"] },
    ],
    validateExtra: (values) => {
      const tier1 = Number(values.bingo_tier1_max_ball);
      const tier2 = Number(values.bingo_tier2_max_ball);
      const tier3 = Number(values.bingo_tier3_max_ball);
      const tier4 = Number(values.bingo_tier4_max_ball);
      const limit = Number(values.bingo_ball_limit);
      if (!(tier1 < tier2 && tier2 < tier3 && tier3 < tier4 && tier4 <= limit)) {
        return {
          ok: false,
          message: [
            "ลำดับลูกของชั้นจ่ายต้องเป็น ชั้น1 < ชั้น2 < ชั้น3 < ชั้น4 ≤ จำนวนลูก",
            "Payout tiers must satisfy tier 1 < tier 2 < tier 3 < tier 4 ≤ ball limit.",
          ],
        };
      }
      return { ok: true };
    },
  }),
  casinoEntry({
    id: "fish",
    label: ["ยิงปลา", "Fish Hunter"],
    route: "/games/fishing",
    icon: Fish,
    enabledLabel: ["เกมยิงปลา", "Fish Hunter game"],
    numbers: fishEconomyNumbers(),
  }),
  {
    id: "keno",
    category: "points",
    keys: ["keno_enabled", "keno_max_stake"],
    label: ["คีโน", "Keno"],
    route: "/games/keno",
    icon: Hash,
    fields: [
      {
        key: "keno_enabled",
        label: ["เกม Keno", "Keno game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "keno_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["RTP คงที่จากตารางจ่าย", "RTP คงที่จากตารางจ่าย"],
      },
    ],
    defaults: { keno_enabled: "1", keno_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.keno_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "coinflip",
    category: "points",
    keys: ["coinflip_enabled", "coinflip_edge_percent", "coinflip_max_stake"],
    label: ["ทายหัวก้อย", "Coin flip"],
    route: "/games/coinflip",
    icon: Coins,
    fields: [
      {
        key: "coinflip_enabled",
        label: ["เกมทายหัวก้อย", "Coin flip game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "coinflip_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "coinflip_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { coinflip_enabled: "1", coinflip_edge_percent: "2", coinflip_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.coinflip_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const stake = Number(values.coinflip_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "hilo",
    category: "points",
    keys: ["hilo_enabled", "hilo_edge_percent", "hilo_max_multiplier", "hilo_max_stake"],
    label: ["ไพ่สูง–ต่ำ", "Hi-Lo"],
    route: "/games/hilo",
    icon: ArrowUpDown,
    fields: [
      {
        key: "hilo_enabled",
        label: ["เกมไพ่สูง–ต่ำ", "Hi-Lo game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "hilo_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "hilo_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 1,
        max: 10000,
        step: 1,
        hint: ["1–10,000", "1–10,000"],
      },
      {
        key: "hilo_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { hilo_enabled: "1", hilo_edge_percent: "3", hilo_max_multiplier: "1000", hilo_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.hilo_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const cap = Number(values.hilo_max_multiplier);
      if (!Number.isInteger(cap) || cap < 1 || cap > 10000) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 1–10,000", "The multiplier cap must be between 1 and 10,000."] };
      }
      const stake = Number(values.hilo_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "tower",
    category: "points",
    keys: ["tower_enabled", "tower_edge_percent", "tower_max_multiplier", "tower_max_stake"],
    label: ["ปีนหอคอยยิม", "Gym tower"],
    route: "/games/tower",
    icon: Castle,
    fields: [
      {
        key: "tower_enabled",
        label: ["เกมปีนหอคอยยิม", "Gym tower game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "tower_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "tower_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 1,
        max: 10000,
        step: 1,
        hint: ["1–10,000", "1–10,000"],
      },
      {
        key: "tower_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { tower_enabled: "1", tower_edge_percent: "3", tower_max_multiplier: "1000", tower_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.tower_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const cap = Number(values.tower_max_multiplier);
      if (!Number.isInteger(cap) || cap < 1 || cap > 10000) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 1–10,000", "The multiplier cap must be between 1 and 10,000."] };
      }
      const stake = Number(values.tower_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "chicken",
    category: "points",
    keys: ["chicken_enabled", "chicken_edge_percent", "chicken_max_multiplier", "chicken_max_stake"],
    label: ["ไก่ข้ามถนน", "Chicken road"],
    route: "/games/chicken",
    icon: Bird,
    fields: [
      {
        key: "chicken_enabled",
        label: ["เกมไก่ข้ามถนน", "Chicken road game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "chicken_edge_percent",
        label: ["ส่วนต่างเจ้ามือ (%)", "House edge (%)"],
        type: "number",
        min: 0,
        max: 20,
        step: 1,
        hint: ["0–20%", "0–20%"],
      },
      {
        key: "chicken_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 1,
        hint: ["1–100,000", "1–100,000"],
      },
      {
        key: "chicken_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
      },
    ],
    defaults: { chicken_enabled: "1", chicken_edge_percent: "3", chicken_max_multiplier: "5000", chicken_max_stake: "100000" },
    validate: (values) => {
      const edge = Number(values.chicken_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ส่วนต่างเจ้ามือต้องเป็นจำนวนเต็ม 0–20", "The edge must be a whole number from 0 to 20."] };
      }
      const cap = Number(values.chicken_max_multiplier);
      if (!Number.isInteger(cap) || cap < 1 || cap > 100000) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 1–100,000", "The multiplier cap must be between 1 and 100,000."] };
      }
      const stake = Number(values.chicken_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "blackjack",
    category: "points",
    keys: ["blackjack_enabled", "blackjack_max_stake"],
    label: ["แบล็คแจ็ค", "Blackjack"],
    route: "/games/blackjack",
    icon: Spade,
    fields: [
      {
        key: "blackjack_enabled",
        label: ["เกม Blackjack", "Blackjack game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "blackjack_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["แบล็คแจ็คจ่าย 3:2 · ดีลเลอร์หยุดที่ 17", "แบล็คแจ็คจ่าย 3:2 · ดีลเลอร์หยุดที่ 17"],
      },
    ],
    defaults: { blackjack_enabled: "1", blackjack_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.blackjack_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "baccarat",
    category: "points",
    keys: ["baccarat_enabled", "baccarat_max_stake"],
    label: ["บาคาร่า", "Baccarat"],
    route: "/games/baccarat",
    icon: Club,
    fields: [
      {
        key: "baccarat_enabled",
        label: ["เกมบาคาร่า", "Baccarat game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "baccarat_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["ผู้เล่น 1:1 · เจ้ามือ 0.95:1 · เสมอ 8:1", "ผู้เล่น 1:1 · เจ้ามือ 0.95:1 · เสมอ 8:1"],
      },
    ],
    defaults: { baccarat_enabled: "1", baccarat_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.baccarat_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "lootbox",
    category: "boxes",
    keys: ["lootbox_enabled"],
    label: ["กล่องสุ่ม", "Loot boxes"],
    route: "/games/lootbox",
    icon: Gem,
    fields: [
      {
        key: "lootbox_enabled",
        label: ["ระบบกล่องสุ่ม", "Loot box system"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดระบบ", "Enabled"] },
          { value: "0", label: ["ปิดระบบ", "Disabled"] },
        ],
      },
    ],
    defaults: { lootbox_enabled: "1" },
  },
  // CHANGED: arcade expansion (13 games) — admin enable toggle + max stake
  ...(
    [
      ["fantan", ["กำถั่ว (Fan Tan)", "Fan Tan"], Dices, "เปิดเกมกำถั่ว", "Enable Fan Tan"],
      ["scratch", ["บัตรขูดนำโชค", "Scratch Card"], Gem, "เปิดเกมบัตรขูด", "Enable Scratch Card"],
      ["megawheel", ["วงล้อเมก้า", "Mega Wheel"], Disc3, "เปิดเกมวงล้อเมก้า", "Enable Mega Wheel"],
      ["claw", ["ตู้คีบกาชา", "Gacha Claw"], Gem, "เปิดเกมตู้คีบ", "Enable Gacha Claw"],
      ["penalty", ["ยิงจุดโทษ", "Penalty Shootout"], Gauge, "เปิดเกมยิงจุดโทษ", "Enable Penalty Shootout"],
      ["coinpusher", ["ตู้ดันเหรียญ", "Coin Pusher"], CircleDollarSign, "เปิดเกมตู้ดันเหรียญ", "Enable Coin Pusher"],
      ["pachinko", ["ปาจิงโกะ", "Pachinko"], Disc3, "เปิดเกมปาจิงโกะ", "Enable Pachinko"],
      ["goldminer", ["ขุดทอง", "Gold Miner"], Gem, "เปิดเกมขุดทอง", "Enable Gold Miner"],
      ["spacedodge", ["หลบอุกกาบาต", "Space Dodge"], Plane, "เปิดเกมหลบอุกกาบาต", "Enable Space Dodge"],
      ["horseracing", ["แข่งม้า", "Horse Racing"], Gauge, "เปิดเกมแข่งม้า", "Enable Horse Racing"],
      ["rps", ["เป่ายิ้งฉุบ", "Rock Paper Scissors"], ShieldAlert, "เปิดเกมเป่ายิ้งฉุบ", "Enable RPS"],
      ["balloon", ["เป่าลูกโป่ง", "Balloon Pop"], Flame, "เปิดเกมเป่าลูกโป่ง", "Enable Balloon Pop"],
      ["treasuremap", ["แผนที่สมบัติ", "Treasure Map"], Grid3X3, "เปิดเกมแผนที่สมบัติ", "Enable Treasure Map"],
    ] as const
  ).map(([id, label, icon, enTh, enEn]) =>
    casinoEntry({
      id,
      label: [label[0], label[1]],
      route: `/games/${id}`,
      icon,
      enabledLabel: [enTh, enEn],
      numbers: [
        {
          key: `${id}_max_stake`,
          label: ["เดิมพันสูงสุด (พอยต์)", "Max stake (points)"],
          defaultVal: "20000",
          min: 100,
          max: 10000000,
          step: 100,
        },
      ],
    }),
  ),
];
