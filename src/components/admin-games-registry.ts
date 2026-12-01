"use client";

import { ArrowLeftRight, Bomb, Coins, Gamepad2, Layers, Repeat, TrendingUp, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { SettingField } from "@/components/settings-form";

/**
 * The admin games registry (Round 50: split out of the games page).
 *
 * Each game declares its setting keys, fields and optional atomic group-save here; the
 * index page lists them and every game gets its own settings page at /admin/games/<id>.
 * Kept deliberately terse — labels and ranges only, no descriptive copy.
 */

export type GameEntry = {
  id: string;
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

export const GAMES: GameEntry[] = [
  {
    id: "upgrade",
    keys: UPGRADE_KEYS,
    label: ["ตีบวกการ์ด · กติกาและโอกาส", "Card upgrade · rules and odds"],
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
    keys: ["tradeup_enabled", "tradeup_fee_percent"],
    label: ["แลกขั้นการ์ด · กติกา", "Card trade-up · rules"],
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
        label: ["ค่าธรรมเนียม = ส่วนหักจากโอกาส (%)", "Fee = points off the chance (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50%", "0–50%"],
      },
    ],
    defaults: { tradeup_enabled: "1", tradeup_fee_percent: "10" },
    validate: (values) => {
      const fee = Number(values.tradeup_fee_percent);
      if (!Number.isInteger(fee) || fee < 0 || fee > 50) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–50", "The fee must be a whole number from 0 to 50."] };
      }
      return { ok: true };
    },
  },
  {
    id: "casebreak",
    keys: ["casebreak_enabled", "casebreak_edge_percent", "casebreak_max_cards"],
    label: ["ทุบกองการ์ด · กติกา", "Case break · rules"],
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
    keys: ["crash_enabled", "crash_edge_percent", "crash_max_multiplier", "crash_max_stake"],
    label: ["Crash · กติกา", "Crash · rules"],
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
        min: 100,
        max: 10000000,
        step: 100,
        hint: ["100–10,000,000", "100–10,000,000"],
      },
    ],
    defaults: { crash_enabled: "1", crash_edge_percent: "3", crash_max_multiplier: "25", crash_max_stake: "20000" },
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
      if (!Number.isInteger(stake) || stake < 100 || stake > 10000000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 100–10,000,000", "Max stake must be between 100 and 10,000,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "mines",
    keys: ["mines_enabled", "mines_edge_percent", "mines_max_stake", "mines_max_multiplier"],
    label: ["กับระเบิดการ์ด · กติกา", "Card mines · rules"],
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
        max: 10000000,
        step: 100,
        hint: ["1–10,000,000", "1–10,000,000"],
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
    defaults: { mines_enabled: "1", mines_edge_percent: "3", mines_max_stake: "10000", mines_max_multiplier: "250" },
    validate: (values) => {
      const edge = Number(values.mines_edge_percent);
      if (!Number.isInteger(edge) || edge < 0 || edge > 20) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–20", "The fee must be a whole number from 0 to 20."] };
      }
      const stake = Number(values.mines_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 10000000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–10,000,000", "Max stake must be between 1 and 10,000,000."] };
      }
      const cap = Number(values.mines_max_multiplier);
      if (!Number.isInteger(cap) || cap < 1 || cap > 10000) {
        return { ok: false, message: ["เพดานตัวคูณต้องอยู่ระหว่าง 1–10,000", "The multiplier cap must be between 1 and 10,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "exchange",
    keys: ["exchange_enabled", "exchange_card_to_points_bonus", "exchange_points_to_card_fee"],
    label: ["แลกการ์ด–พอยต์ · อัตราแลกเปลี่ยน", "Card ↔ point exchange · rates"],
    route: "/games/exchange",
    icon: ArrowLeftRight,
    fields: [
      {
        key: "exchange_enabled",
        label: ["เกมแลกการ์ด–พอยต์", "Card ↔ point exchange"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "exchange_card_to_points_bonus",
        label: ["โบนัสตอนแลกการ์ด → พอยต์ (%)", "Bonus on cards → points (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50%", "0–50%"],
      },
      {
        key: "exchange_points_to_card_fee",
        label: ["ค่าธรรมเนียมตอนแลกพอยต์ → การ์ด (%)", "Fee on points → cards (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50%", "0–50%"],
      },
    ],
    defaults: { exchange_enabled: "1", exchange_card_to_points_bonus: "5", exchange_points_to_card_fee: "8" },
    validate: (values) => {
      const bonus = Number(values.exchange_card_to_points_bonus);
      if (!Number.isInteger(bonus) || bonus < 0 || bonus > 50) {
        return { ok: false, message: ["โบนัสต้องเป็นจำนวนเต็ม 0–50", "The bonus must be a whole number from 0 to 50."] };
      }
      const fee = Number(values.exchange_points_to_card_fee);
      if (!Number.isInteger(fee) || fee < 0 || fee > 50) {
        return { ok: false, message: ["ค่าธรรมเนียมต้องเป็นจำนวนเต็ม 0–50", "The fee must be a whole number from 0 to 50."] };
      }
      return { ok: true };
    },
  },
  {
    id: "buyback",
    keys: ["buyback_fee_enabled", "buyback_fee_percent"],
    label: ["ขายคืนการ์ด · ค่าธรรมเนียม", "Card buyback · resale fee"],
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
];
