"use client";

import Link from "next/link";
import { ArrowLeftRight, ArrowUpRight, Bomb, Coins, ExternalLink, Gamepad2, Layers, Repeat, ShieldCheck, Sparkles, Target, TrendingUp, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { SettingsForm, type SettingField, type SettingSection } from "@/components/settings-form";
import { AdminEconomyPanel } from "@/components/admin-economy-panel";

/**
 * Admin → Games.
 *
 * Games are declared as entries in the GAMES registry below. Adding a game means adding one
 * object here (its keys, fields and optional atomic group-save) — no layout or save-bar work.
 * Every game gets its own card with a sticky save bar so the buttons never drift out of view
 * on a long page, and each game's settings stay independent.
 */

type GameEntry = {
  id: string;
  /** Setting keys owned by this game. */
  keys: string[];
  fields: SettingField[];
  defaults: Record<string, string>;
  label: [string, string];
  route: string;
  icon: typeof Gamepad2;
  blurb: [string, string];
  facts: { icon: typeof Coins; text: [string, string] }[];
  /** Optional atomic save, used when a game's keys must be committed together server-side. */
  groupSave?: (changed: SettingField[], values: Record<string, string>) => Promise<{ error: { message: string } | null } | null>;
  /** Optional per-game validation run before saving. */
  validate?: (values: Record<string, string>) => { ok: false; message: [string, string] } | { ok: true };
};

const UPGRADE_KEYS = ["upgrade_enabled", "upgrade_max_chance", "upgrade_min_chance", "upgrade_difficulty"];

const GAMES: GameEntry[] = [
  {
    id: "upgrade",
    keys: UPGRADE_KEYS,
    label: ["ตีบวกการ์ด · กติกาและโอกาส", "Card upgrade · rules and odds"],
    route: "/games/upgrade",
    icon: Zap,
    blurb: [
      "ผู้เล่นส่งการ์ดจากคลังเพื่อแลกการ์ดเป้าหมาย โอกาสสำเร็จคิดจากมูลค่าที่ส่งหารมูลค่าเป้าหมาย",
      "Players trade vault cards for a target card; the odds come from submitted ÷ target value.",
    ],
    facts: [
      { icon: Coins, text: ["ส่งการ์ดได้ครั้งละ 1–10 ใบ", "Submit 1–10 cards per attempt"] },
      { icon: Target, text: ["การ์ดเป้าหมายต้องมีมูลค่าสูงกว่าที่ส่ง", "The target must be worth more than the stake"] },
      { icon: ShieldCheck, text: ["ทุกครั้งบันทึกทอยและผลไว้ตรวจสอบ", "Every roll and result is logged"] },
    ],
    fields: [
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
        key: "upgrade_min_chance",
        label: ["โอกาสขั้นต่ำ / ไม้ตายเดิมพัน (%)", "Minimum chance / floor (%)"],
        type: "number",
        min: 1,
        max: 20,
        step: 1,
        hint: [
          "1–20% · การ์ดที่ส่งน้อยกว่าเป้าหมายมากแค่ไหนก็ยังมีโอกาสเท่านี้ และตัวคูณสูงสุด = ตัวปรับความยาก ÷ ค่านี้ (เช่น 82 ÷ 5 = x16.4)",
          "1–20% · Even a tiny stake keeps this chance, and the max multiplier = difficulty ÷ this value (82 ÷ 5 = x16.4).",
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
          "25–200% · ค่านี้คือผลตอบแทนคาดหวัง: 82 = ผู้เล่นได้คืน 82% เจ้ามือได้ 18% ทุกครั้ง",
          "25–200% · This is the expected return: 82 = players get 82% back, the house keeps 18%.",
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
    blurb: [
      "ส่งการ์ด 5 ใบระดับเดียวกัน แลกการ์ดระดับถัดไป 1 ใบ โอกาสสำเร็จ = 100 − ค่าธรรมเนียม",
      "Trade 5 cards of one tier for 1 card of the next tier; success chance = 100 − fee.",
    ],
    facts: [
      { icon: Coins, text: ["ส่งครั้งละ 5 ใบ ระดับเดียวกันเท่านั้น", "5 cards of the same tier per attempt"] },
      { icon: Target, text: ["โอกาสสำเร็จ = 100 − ค่าธรรมเนียม (เซิร์ฟเวอร์จำกัด 5–92%)", "Chance = 100 − fee (server clamps 5–92%)"] },
      { icon: ShieldCheck, text: ["เดิมพันได้เฉพาะการ์ดในคลัง", "Vault cards only as stake"] },
    ],
    fields: [
      {
        key: "tradeup_enabled",
        label: ["เกมแลกขั้นการ์ด", "Card trade-up game"],
        type: "toggle",
        hint: ["ปิดแล้วผู้เล่นจะแลกขั้นการ์ดไม่ได้", "Disabled blocks every trade-up attempt."],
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
        hint: ["0–50% · ค่าธรรมเนียม 10 = โอกาสสำเร็จ 90%", "0–50% · fee 10 = 90% success chance."],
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
    blurb: [
      "รวมการ์ดหลายใบเป็นเดิมพัน แล้วสุ่มการ์ด 1 ใบจากกองรางวัล มูลค่าคิดหักส่วนต่างเจ้ามือ",
      "Stake a pile of cards and draw 1 card from the prize pool; its value is discounted by the house edge.",
    ],
    facts: [
      { icon: Coins, text: ["เดิมพันเป็นกองการ์ดจากคลัง", "Stake a pile of vault cards"] },
      { icon: Target, text: ["ส่วนต่างเจ้ามือหักจากมูลค่ากองรางวัล", "The edge comes off the prize-pool value"] },
      { icon: ShieldCheck, text: ["จำนวนใบต่อกองถูกจำกัดฝั่งเซิร์ฟเวอร์", "Pile size is capped server-side"] },
    ],
    fields: [
      {
        key: "casebreak_enabled",
        label: ["เกมทุบกองการ์ด", "Case break game"],
        type: "toggle",
        hint: ["ปิดแล้วผู้เล่นจะทุบกองการ์ดไม่ได้", "Disabled blocks every case break."],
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
        hint: ["0–50% · RTP ของเกม = 100 − ค่านี้", "0–50% · game RTP = 100 − this value."],
      },
      {
        key: "casebreak_max_cards",
        label: ["จำนวนการ์ดสูงสุดต่อกอง (ใบ)", "Max cards per pile"],
        type: "number",
        min: 5,
        max: 200,
        step: 1,
        hint: ["5–200 ใบต่อหนึ่งกองเดิมพัน", "5–200 cards per staked pile."],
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
    blurb: [
      "ตัวคูณวิ่งขึ้นเรื่อยๆ ผู้เล่นกดถอนก่อนแตก — จุดแตกถูกเซิร์ฟเวอร์สุ่มตรึงไว้ตั้งแต่เริ่มรอบ",
      "The multiplier climbs and players cash out before it busts — the bust point is drawn server-side at round start.",
    ],
    facts: [
      { icon: Coins, text: ["เดิมพันด้วยพอยต์เท่านั้น", "Points only"] },
      { icon: Target, text: ["เพดานตัวคูณและเดิมพันสูงสุดตั้งได้", "Multiplier cap and max stake are tunable"] },
      { icon: ShieldCheck, text: ["จุดแตกถูกตรึงก่อนรอบเริ่ม ตรวจสอบย้อนหลังได้", "The bust point is committed before the round starts"] },
    ],
    fields: [
      {
        key: "crash_enabled",
        label: ["เกม Crash", "Crash game"],
        type: "toggle",
        hint: ["ปิดแล้วผู้เล่นจะเริ่มรอบ Crash ไม่ได้", "Disabled blocks every new Crash round."],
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
        hint: ["0–20% · RTP ของเกม = 100 − ค่านี้", "0–20% · game RTP = 100 − this value."],
      },
      {
        key: "crash_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 2,
        max: 100,
        step: 1,
        hint: ["2–100 เท่า · ตัวคูณหยุดที่ค่านี้และจ่ายทันที", "2–100× · the multiplier stops and pays out at this cap."],
      },
      {
        key: "crash_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 100,
        max: 10000000,
        step: 100,
        hint: ["100–10,000,000 พอยต์ต่อรอบ", "100–10,000,000 points per round."],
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
    blurb: [
      "เปิดการ์ดทีละใบบนกระดาน 20 ช่อง หลบระเบิดที่เซิร์ฟเวอร์ตรึงตำแหน่งไว้ตั้งแต่เริ่มรอบ ถอนได้ทุกเมื่อ",
      "Reveal cards on a 20-tile board, dodge mines committed server-side at round start, cash out at any time.",
    ],
    facts: [
      { icon: Coins, text: ["เดิมพันด้วยพอยต์เท่านั้น", "Points only"] },
      { icon: Target, text: ["ตัวคูณ = อัตรารอดจริง หักค่าธรรมเนียม (ค่าธรรมเนียม 3% = RTP 97%)", "Multiplier = true survival odds minus the fee (3% fee = 97% RTP)"] },
      { icon: ShieldCheck, text: ["ตำแหน่งระเบิดอ่านไม่ได้จนกว่ารอบจะจบ", "Mine positions stay unreadable until the round settles"] },
    ],
    fields: [
      {
        key: "mines_enabled",
        label: ["เกมกับระเบิดการ์ด", "Card mines game"],
        type: "toggle",
        hint: ["ปิดแล้วผู้เล่นจะเริ่มรอบใหม่ไม่ได้ (รอบที่ค้างอยู่ยังถอนได้)", "Disabled blocks new rounds (live rounds can still cash out)."],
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
        hint: ["0–20% · RTP ของเกม = 100 − ค่านี้", "0–20% · game RTP = 100 − this value."],
      },
      {
        key: "mines_max_stake",
        label: ["เดิมพันสูงสุดต่อรอบ (พอยต์)", "Max stake per round (points)"],
        type: "number",
        min: 1,
        max: 10000000,
        step: 100,
        hint: ["1–10,000,000 พอยต์ต่อรอบ", "1–10,000,000 points per round."],
      },
      {
        key: "mines_max_multiplier",
        label: ["เพดานตัวคูณสูงสุด (×)", "Maximum multiplier (×)"],
        type: "number",
        min: 1,
        max: 10000,
        step: 1,
        hint: ["1–10,000 เท่า · ตัวคูณที่แสดงจะไม่เกินค่านี้", "1–10,000× · the displayed multiplier never exceeds this cap."],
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
    blurb: [
      "แลกการ์ดในคลังเป็นพอยต์ (มีโบนัสเพิ่มให้) หรือใช้พอยต์สุ่มการ์ด (หักค่าธรรมเนียม) — อัตรา บาท/พอยต์ ตั้งที่หน้าตั้งค่าร้าน",
      "Turn vault cards into points (with a bonus) or spend points on a random card (fee applies) — the THB/point rate lives in Store settings.",
    ],
    facts: [
      { icon: Coins, text: ["อัตรา บาท/พอยต์ ตั้งที่หน้าตั้งค่าร้าน", "The THB/point rate lives in Store settings"] },
      { icon: Target, text: ["โบนัส/ค่าธรรมเนียมคิดเป็น % ของมูลค่าการ์ด", "Bonus and fee are % of card value"] },
      { icon: ShieldCheck, text: ["ทุกการแลกบันทึกใน ledger", "Every exchange is written to the ledger"] },
    ],
    fields: [
      {
        key: "exchange_enabled",
        label: ["เกมแลกการ์ด–พอยต์", "Card ↔ point exchange"],
        type: "toggle",
        hint: ["ปิดแล้วผู้เล่นจะแลกการ์ดหรือพอยต์ไม่ได้", "Disabled blocks both exchange directions."],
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
        hint: ["0–50% · บวกเพิ่มจากมูลค่าซื้อคืนของการ์ด", "0–50% · added on top of the cards' buyback value."],
      },
      {
        key: "exchange_points_to_card_fee",
        label: ["ค่าธรรมเนียมตอนแลกพอยต์ → การ์ด (%)", "Fee on points → cards (%)"],
        type: "number",
        min: 0,
        max: 50,
        step: 1,
        hint: ["0–50% · หักจากมูลค่าการ์ดที่สุ่มได้", "0–50% · withheld from the drawn card's value."],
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
    blurb: [
      "ตั้งเปอร์เซ็นต์ที่หักจากการขายการ์ดคืนเป็นพอยต์ คิดจากมูลค่ารวมของการ์ดที่ขาย แล้วจ่ายส่วนที่เหลือให้ผู้เล่น",
      "A percentage withheld when cards are sold back for points, taken from the gross value; the rest is paid out.",
    ],
    facts: [
      { icon: Coins, text: ["เต็มเพดาน 50% · 0% = ปิดการเก็บ", "Capped at 50% · 0% disables the fee"] },
      { icon: Target, text: ["ตัวอย่าง: ขาย 200,000 หัก 7% → ได้ 186,000", "Example: sell 200,000 with 7% → 186,000"] },
      { icon: ShieldCheck, text: ["ทุกยอดบันทึกค่าธรรมเนียมไว้ใน ledger", "Fees are recorded on every ledger row"] },
    ],
    fields: [
      {
        key: "buyback_fee_enabled",
        label: ["เก็บค่าธรรมเนียมการขายคืน", "Charge a resale fee"],
        type: "toggle",
        hint: ["ปิดไว้ = ผู้เล่นได้รับเต็มมูลค่าการ์ด", "Off = players receive the full card value."],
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
        hint: ["0–50% · หักจากมูลค่ารวมของการ์ดที่ขายคืน", "0–50% · taken from the gross buyback value."],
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

export default function AdminGames() {
  const { t, lang } = useI18n();

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.games")}</h1>
          <p className="mt-1 text-xs text-white/35">
            {lang === "th"
              ? "เปิด/ปิดและปรับกติกาของแต่ละเกม — แต่ละเกมมีปุ่มบันทึกของตัวเอง"
              : "Turn each game on or off and tune its rules — every game saves on its own."}
          </p>
        </div>
        <Link
          href="/games"
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <Sparkles className="h-3.5 w-3.5" /> {lang === "th" ? "ดูหน้าเกมทั้งหมด" : "All games"}
        </Link>
      </div>

      <div className="mt-4 space-y-5">
        <AdminEconomyPanel />
        {GAMES.map((game) => {
          const sections: SettingSection[] = [{ id: `${game.id}-main`, label: game.label, keys: game.keys }];
          const Icon = game.icon;
          return (
            <section key={game.id} aria-labelledby={`game-${game.id}`}>
              <Card className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet/25 bg-violet/10 text-violet-200">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div id={`game-${game.id}`} className="flex flex-wrap items-center gap-2 font-display text-sm font-bold text-white/85">
                        {lang === "th" ? game.label[0] : game.label[1]}
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-white/40">
                          {game.route}
                        </span>
                      </div>
                      <p className="mt-1 max-w-2xl text-[11px] leading-4 text-white/40">{lang === "th" ? game.blurb[0] : game.blurb[1]}</p>
                    </div>
                  </div>
                  <Link
                    href={game.route}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white/65 transition hover:bg-white/10 hover:text-white"
                  >
                    <ExternalLink className="h-3 w-3" /> {lang === "th" ? "เปิดหน้าเกม" : "Open game"}
                  </Link>
                </div>

                <div className="mt-3 grid gap-1.5 sm:grid-cols-3">
                  {game.facts.map((fact) => (
                    <div key={fact.text[1]} className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-2 text-[11px] leading-4 text-white/45">
                      <fact.icon className="h-3.5 w-3.5 shrink-0 text-white/25" />
                      <span className="min-w-0">{lang === "th" ? fact.text[0] : fact.text[1]}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <SettingsForm
                fields={game.fields}
                sections={sections}
                defaults={game.defaults}
                groupSave={game.groupSave}
                validate={game.validate}
                stickySave
              />

              <div className="mt-2 text-right">
                <Link href="/admin/sync" className="inline-flex items-center gap-1 text-[10px] text-white/25 transition hover:text-white/60">
                  <ArrowUpRight className="h-3 w-3" /> {lang === "th" ? "ข้อมูลการ์ดและชุดล่าสุดอยู่ที่หน้าซิงก์" : "Card/set data lives on the Sync page"}
                </Link>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
