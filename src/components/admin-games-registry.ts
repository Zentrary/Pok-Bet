"use client";

import { ArrowUpDown, Bird, Bomb, Castle, CircleDot, Club, Coins, Dices, Disc3, Fish, Gamepad2, Gauge, Gem, Hash, Layers, Repeat, Spade, Ticket, TrendingUp, Zap } from "lucide-react";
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
  {
    id: "roulette",
    category: "points",
    keys: ["roulette_enabled", "roulette_max_stake"],
    label: ["รูเล็ต", "Roulette"],
    route: "/games/roulette",
    icon: CircleDot,
    fields: [
      {
        key: "roulette_enabled",
        label: ["เกมรูเล็ต", "Roulette game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "roulette_max_stake",
        label: ["เดิมพันรวมสูงสุดต่อรอบ (พอยต์)", "Max total stake per spin (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["รูเล็ตยุโรปศูนย์เดียว · เลขเดี่ยว 35:1", "European single-zero · straight up 35:1"],
      },
    ],
    defaults: { roulette_enabled: "1", roulette_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.roulette_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "sicbo",
    category: "points",
    keys: ["sicbo_enabled", "sicbo_max_stake"],
    label: ["สิกโบ", "Sic Bo"],
    route: "/games/sicbo",
    icon: Dices,
    fields: [
      {
        key: "sicbo_enabled",
        label: ["เกมสิกโบ", "Sic Bo game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "sicbo_max_stake",
        label: ["เดิมพันรวมสูงสุดต่อรอบ (พอยต์)", "Max total stake per roll (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 100,
        hint: ["เล็ก/ใหญ่ 1:1 · ตองเฉพาะหน้า 180:1", "Big/small 1:1 · specific triple 180:1"],
      },
    ],
    defaults: { sicbo_enabled: "1", sicbo_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.sicbo_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "updown",
    category: "points",
    keys: ["updown_enabled", "updown_max_stake"],
    label: ["เซเว่น อัป–ดาวน์", "7 Up 7 Down"],
    route: "/games/updown",
    icon: ArrowUpDown,
    fields: [
      {
        key: "updown_enabled",
        label: ["เกมเซเว่น อัป–ดาวน์", "7 Up 7 Down game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "updown_max_stake",
        label: ["เดิมพันรวมสูงสุดต่อรอบ (พอยต์)", "Max total stake per roll (points)"],
        type: "number",
        min: 10,
        max: 100000,
        step: 10,
        hint: ["ต่ำ/สูง 2.3× · เซเว่น 5.7×", "Down/up 2.3× · seven 5.7×"],
      },
    ],
    defaults: { updown_enabled: "1", updown_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.updown_max_stake);
      if (!Number.isInteger(stake) || stake < 10 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 10–100,000", "Max stake must be between 10 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "pokdeng",
    category: "points",
    keys: ["pokdeng_enabled", "pokdeng_max_stake"],
    label: ["ป๊อกเด้ง", "Pok Deng"],
    route: "/games/pokdeng",
    icon: Spade,
    fields: [
      {
        key: "pokdeng_enabled",
        label: ["เกมป๊อกเด้ง", "Pok Deng game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "pokdeng_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per hand (points)"],
        type: "number",
        min: 5,
        max: 100000,
        step: 5,
        hint: ["ชนะ 0.6:1 · ไพ่พิเศษคูณกำไรสูงสุด ×15", "Win 0.6:1 · specials up to ×15 profit"],
      },
    ],
    defaults: { pokdeng_enabled: "1", pokdeng_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.pokdeng_max_stake);
      if (!Number.isInteger(stake) || stake < 5 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 5–100,000", "Max stake must be between 5 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "videopoker",
    category: "points",
    keys: ["videopoker_enabled", "videopoker_max_stake"],
    label: ["วิดีโอโป๊กเกอร์", "Video Poker"],
    route: "/games/videopoker",
    icon: Club,
    fields: [
      {
        key: "videopoker_enabled",
        label: ["เกมวิดีโอโป๊กเกอร์", "Video Poker game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "videopoker_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per hand (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 1,
        hint: ["Jacks or Better 7/5 · รอยัลฟลัช 250×", "Jacks or Better 7/5 · royal 250×"],
      },
    ],
    defaults: { videopoker_enabled: "1", videopoker_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.videopoker_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max stake must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "bingo",
    category: "points",
    keys: ["bingo_enabled", "bingo_max_stake"],
    label: ["บิงโก 75", "Bingo 75"],
    route: "/games/bingo",
    icon: Ticket,
    fields: [
      {
        key: "bingo_enabled",
        label: ["เกมบิงโก 75", "Bingo 75 game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "bingo_max_stake",
        label: ["เดิมพันสูงสุดต่อการ์ด (พอยต์)", "Max stake per card (points)"],
        type: "number",
        min: 2,
        max: 100000,
        step: 2,
        hint: ["เส้นใน 20 ลูกแรก 17× · สูงสุด 4 การ์ด", "Line within 20 balls 17× · up to 4 cards"],
      },
    ],
    defaults: { bingo_enabled: "1", bingo_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.bingo_max_stake);
      if (!Number.isInteger(stake) || stake < 2 || stake > 100000) {
        return { ok: false, message: ["เดิมพันสูงสุดต้องอยู่ระหว่าง 2–100,000", "Max stake must be between 2 and 100,000."] };
      }
      return { ok: true };
    },
  },
  {
    id: "fish",
    category: "points",
    keys: ["fish_enabled", "fish_max_stake"],
    label: ["ยิงปลา", "Fish Hunter"],
    route: "/games/fishing",
    icon: Fish,
    fields: [
      {
        key: "fish_enabled",
        label: ["เกมยิงปลา", "Fish Hunter game"],
        type: "toggle",
        options: [
          { value: "1", label: ["เปิดเกม", "Enabled"] },
          { value: "0", label: ["ปิดเกม", "Disabled"] },
        ],
      },
      {
        key: "fish_max_stake",
        label: ["ค่ากระสุนสูงสุดต่อนัด (พอยต์)", "Max shot cost (points)"],
        type: "number",
        min: 1,
        max: 100000,
        step: 1,
        hint: ["8 ชนิดปลา · ตัวคูณสูงสุด 100× · RTP 96%", "8 species · up to 100× · 96% RTP"],
      },
    ],
    defaults: { fish_enabled: "1", fish_max_stake: "100000" },
    validate: (values) => {
      const stake = Number(values.fish_max_stake);
      if (!Number.isInteger(stake) || stake < 1 || stake > 100000) {
        return { ok: false, message: ["ค่ากระสุนสูงสุดต้องอยู่ระหว่าง 1–100,000", "Max shot cost must be between 1 and 100,000."] };
      }
      return { ok: true };
    },
  },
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
];
