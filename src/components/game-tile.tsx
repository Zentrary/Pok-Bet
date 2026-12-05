"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  CircleDot,
  Coins,
  Crown,
  Flag,
  Flame,
  Gift,
  MapPinned,
  Mountain,
  Rocket,
  Scissors,
  Sparkles,
  Target,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { GameEntry } from "@/lib/games";
import { cn } from "@/lib/utils";

const FALLBACK_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  fantan: Sparkles,
  scratch: Sparkles,
  megawheel: Crown,
  claw: Gift,
  penalty: Target,
  coinpusher: Coins,
  pachinko: CircleDot,
  goldminer: Mountain,
  spacedodge: Rocket,
  horseracing: Flag,
  rps: Scissors,
  balloon: Flame,
  treasuremap: MapPinned,
};

/**
 * One game tile, sized like a lobby banner rather than a card: a wide image field with the title
 * block sitting on the dark left side of the artwork. The cover is drawn with negative space on
 * the left on purpose, so the text never needs a scrim strong enough to hide the picture.
 */
export function GameTile({ game, className }: { game: GameEntry; className?: string }) {
  const { t, lang } = useI18n();
  const th = lang === "th";

  const labels: Record<string, { tag: string; title: string; blurb: string }> = {
    upgrade: { tag: t("games.upgrade.tag"), title: t("games.upgrade.title"), blurb: t("games.upgrade.sub") },
    tradeup: {
      tag: th ? "การ์ด + พอยต์ · แลกขั้น" : "CARDS + POINTS · TRADE-UP",
      title: th ? "แลกขั้นการ์ด" : "Card trade-up",
      blurb: th ? "5 ใบระดับเดียวกัน แลก 1 ใบระดับสูงกว่า" : "Five cards of one tier become one of the next.",
    },
    casebreak: {
      tag: th ? "การ์ด + พอยต์ · ทุบกอง" : "CARDS + POINTS · CASE BREAK",
      title: th ? "ทุบกองการ์ด" : "Case break",
      blurb: th ? "รวมการ์ดทั้งกอง เปิดออกมาเป็นการ์ดใบเดียว" : "Melt a whole pile into one bigger card.",
    },
    crash: {
      tag: th ? "พอยต์ · ตัวคูณวิ่ง" : "POINTS · MULTIPLIER",
      title: th ? "แครช" : "Crash",
      blurb: th ? "กดถอนก่อนตัวคูณแตก" : "Cash out before the multiplier busts.",
    },
    mines: {
      tag: th ? "พอยต์ · หลบระเบิด" : "POINTS · MINES",
      title: th ? "กับระเบิดการ์ด" : "Card mines",
      blurb: th ? "เปิดการ์ดทีละใบ หลบระเบิด ถอนให้ทันก่อนพลาด" : "Reveal cards one by one, dodge the mines, cash out in time.",
    },
    plinko: {
      tag: th ? "พอยต์ · ปล่อยลูกบอล" : "POINTS · PLINKO",
      title: th ? "พลิงโก้" : "Plinko",
      blurb: th ? "ปล่อยลูกบอลเด้งลงช่องตัวคูณ สูงสุด ×1,000" : "Drop the ball through the pegs — up to ×1,000.",
    },
    limbo: {
      tag: th ? "พอยต์ · ตั้งเป้าตัวคูณ" : "POINTS · LIMBO",
      title: th ? "ลิมโบ" : "Limbo",
      blurb: th ? "ตั้งเป้าตัวคูณที่อยากได้ กดทีเดียวรู้ผล" : "Set your target multiplier. One tap decides it.",
    },
    dice: {
      tag: th ? "พอยต์ · ทายเลข" : "POINTS · DICE",
      title: th ? "ไดซ์" : "Dice",
      blurb: th ? "เลื่อนแถบเลือกโอกาสชนะเอง ทอยให้ต่ำกว่าเป้า" : "Slide your win chance, roll under to win.",
    },
    wheel: {
      tag: th ? "พอยต์ · วงล้อเสี่ยงโชค" : "POINTS · WHEEL",
      title: th ? "วงล้อแรร์" : "Rarity wheel",
      blurb: th ? "แทงแดง/ดำ ×2 หรือเขียว ×14 บนวงล้อ 15 ช่อง" : "Red/black pays ×2, green pays ×14 on a 15-slot wheel.",
    },
    keno: {
      tag: th ? "พอยต์ · จับเลขนำโชค" : "POINTS · KENO",
      title: th ? "คีโน" : "Keno",
      blurb: th ? "เลือกเลขสูงสุด 10 ตัว ยิ่งตรงเยอะยิ่งจ่ายหนัก" : "Pick up to 10 numbers — more hits, bigger pays.",
    },
    hilo: {
      tag: th ? "พอยต์ · ไพ่สูงต่ำ" : "POINTS · HI-LO",
      title: th ? "ไพ่สูง–ต่ำ" : "Hi-Lo",
      blurb: th ? "ทายใบต่อไปสูงหรือต่ำ สะสมตัวคูณแล้วถอนเมื่อพอใจ" : "Call the next card higher or lower, stack the multiplier.",
    },
    tower: {
      tag: th ? "พอยต์ · ปีนหอคอย" : "POINTS · TOWER",
      title: th ? "ปีนหอคอยยิม" : "Gym tower",
      blurb: th ? "ปีน 9 ชั้น หลบกับดักทุกชั้น ตัวคูณโตทุกก้าว" : "Climb 9 floors, dodge the trap on every one.",
    },
    blackjack: {
      tag: th ? "พอยต์ · 21 แต้ม" : "POINTS · BLACKJACK",
      title: th ? "แบล็คแจ็ค" : "Blackjack",
      blurb: th ? "จั่ว/หยุด/ดับเบิล สู้ดีลเลอร์ แบล็คแจ็คจ่าย 3:2" : "Hit, stand or double against the dealer. Blackjack pays 3:2.",
    },
    coinflip: {
      tag: th ? "พอยต์ · หัวก้อย" : "POINTS · COIN FLIP",
      title: th ? "ทายหัวก้อย" : "Coin flip",
      blurb: th ? "เลือกโปเกบอลหรือเหรียญดาว ถูกได้เกือบ ×2" : "Poké Ball or star coin — call it right for nearly ×2.",
    },
    baccarat: {
      tag: th ? "พอยต์ · โต๊ะไพ่คาสิโน" : "POINTS · BACCARAT",
      title: th ? "บาคาร่า" : "Baccarat",
      blurb: th ? "ผู้เล่น vs เจ้ามือ — ฝั่งใกล้เก้าแต้มชนะ เสมอจ่าย ×9" : "Player vs banker — closest to nine wins, ties pay ×9.",
    },
    // CHANGED: casino pack, first cabinet.
    roulette: {
      tag: th ? "คาสิโน · รูเล็ตยุโรป" : "CASINO · EUROPEAN ROULETTE",
      title: th ? "รูเล็ต" : "Roulette",
      blurb: th
        ? "ศูนย์เดียว 0–36 · วางชิปได้หลายช่อง · เลขเดี่ยวจ่าย 35:1"
        : "Single zero, 0–36 · multi-bet board · straight up pays 35:1.",
    },
    // CHANGED: casino pack, second cabinet.
    sicbo: {
      tag: th ? "คาสิโน · ลูกเต๋า 3 ลูก" : "CASINO · THREE DICE",
      title: th ? "สิกโบ" : "Sic Bo",
      blurb: th
        ? "เล็ก/ใหญ่ ผลรวม ตอง คู่ คอมโบ · ตองเฉพาะหน้าจ่าย 180:1"
        : "Big/small, totals, triples, doubles and combos · specific triple 180:1.",
    },
    // CHANGED: casino pack, third cabinet.
    updown: {
      tag: th ? "คาสิโน · ลูกเต๋า 2 ลูก" : "CASINO · TWO DICE",
      title: th ? "เซเว่น อัป–ดาวน์" : "7 Up 7 Down",
      blurb: th
        ? "ทายต่ำกว่า 7 สูงกว่า 7 หรือเซเว่นพอดี · เซเว่นจ่าย 5.7×"
        : "Call below 7, above 7 or exactly seven · seven pays 5.7×.",
    },
    // CHANGED: casino pack, fourth cabinet.
    pokdeng: {
      tag: th ? "คาสิโน · ไพ่ 2 ใบ" : "CASINO · TWO CARDS",
      title: th ? "ป๊อกเด้ง" : "Pok Deng",
      blurb: th
        ? "ป็อก 8/9 เด้ง คู่ ตอง สเตรท · ตัวคูณสูงสุด 15 เท่า"
        : "Pok 8/9, deng, pairs, straights and trips · up to 15×.",
    },
    // CHANGED: casino pack, fifth cabinet.
    videopoker: {
      tag: th ? "คาสิโน · ไพ่ 5 ใบ" : "CASINO · FIVE CARDS",
      title: th ? "วิดีโอโป๊กเกอร์" : "Video Poker",
      blurb: th
        ? "เก็บไพ่แล้วจั่วใหม่ 1 ครั้ง · รอยัลฟลัชจ่าย 250×"
        : "Hold and draw once · royal flush pays 250×.",
    },
    // CHANGED: casino pack, sixth cabinet.
    bingo: {
      tag: th ? "คาสิโน · บิงโก 75" : "CASINO · BINGO 75",
      title: th ? "บิงโก 75" : "Bingo 75",
      blurb: th
        ? "ซื้อ 1–4 การ์ด จั่ว 40 ลูก · ครบเส้นเร็วสูงสุด 17×"
        : "Buy 1–4 cards, draw 40 balls · fast lines up to 17×.",
    },
    // CHANGED: casino pack, seventh cabinet.
    fishing: {
      tag: th ? "คาสิโน · ยิงปลา" : "CASINO · FISH HUNTER",
      title: th ? "ยิงปลา" : "Fish Hunter",
      blurb: th
        ? "ยิงปลา 8 ชนิด · ตัวคูณสูงสุด 100×"
        : "Eight species · multipliers up to 100×.",
    },
    // CHANGED: Dragon Slot and Fruit Reels labels were removed with their games.
    lootbox: {
      tag: th ? "พอยต์ · เปิดกล่องสุ่ม" : "POINTS · CASE OPENING",
      title: th ? "กล่องสุ่มสมบัติ" : "Loot boxes",
      blurb: th ? "เปิดกล่องลุ้นไอเทม ยิ่งแรร์ยิ่งจ่ายพอยต์คืนเยอะ" : "Crack a case and win items that pay points back — rarer pays more.",
    },
    chicken: {
      tag: th ? "พอยต์ · ข้ามถนน" : "POINTS · CROSSING",
      title: th ? "ไก่ข้ามถนน" : "Chicken road",
      blurb: th ? "พาไก่ข้ามทีละก้าว หลบเลนอันตราย ถอนก่อนพลาด" : "Walk the chicken step by step — cash out before the bad lane.",
    },
    fantan: {
      tag: th ? "พอยต์ · กำถั่ว" : "POINTS · FAN TAN",
      title: th ? "กำถั่ว" : "Fan Tan",
      blurb: th ? "ทายเศษถั่ว 1–4 ให้ถูก รับรางวัล 3.84×" : "Pick the final remainder from 1 to 4; a correct call pays 3.84×.",
    },
    scratch: {
      tag: th ? "พอยต์ · ขูดบัตร" : "POINTS · SCRATCH CARD",
      title: th ? "ขูดบัตรลุ้นโชค" : "Scratch Card",
      blurb: th ? "ขูดเปิดทั้ง 9 ช่อง ลุ้นสัญลักษณ์ที่ตรงกัน" : "Reveal all nine spots and match symbols to win.",
    },
    megawheel: {
      tag: th ? "พอยต์ · วงล้อรางวัล" : "POINTS · PRIZE WHEEL",
      title: th ? "วงล้อเมกะ" : "Mega Wheel",
      blurb: th ? "หมุนวงล้อ ลุ้นตัวคูณและรางวัลพอยต์" : "Spin the wheel for a multiplier and point prize.",
    },
    claw: {
      tag: th ? "พอยต์ · ตู้คีบ" : "POINTS · GACHA CLAW",
      title: th ? "ตู้คีบกาชา" : "Gacha Claw",
      blurb: th ? "เล็งตำแหน่งแล้วปล่อยกรงเล็บคีบแคปซูล" : "Line up the claw and try to grab a high-value capsule.",
    },
    penalty: {
      tag: th ? "พอยต์ · ยิงจุดโทษ" : "POINTS · PENALTY SHOOTOUT",
      title: th ? "ยิงจุดโทษ" : "Penalty Shootout",
      blurb: th ? "ยิงต่อเนื่องเพิ่มตัวคูณ ถอนก่อนผู้รักษาประตูเซฟ" : "Build a streak and cash out before the keeper makes a save.",
    },
    coinpusher: {
      tag: th ? "พอยต์ · ตู้ดันเหรียญ" : "POINTS · COIN PUSHER",
      title: th ? "ตู้ดันเหรียญ" : "Coin Pusher",
      blurb: th ? "หยอดเหรียญ ลุ้นรางวัลตกจากถาด" : "Drop a coin and see what falls from the prize tray.",
    },
    pachinko: {
      tag: th ? "พอยต์ · ปาจิงโกะ" : "POINTS · PACHINKO",
      title: th ? "ปาจิงโกะ" : "Pachinko",
      blurb: th ? "ปล่อยลูกบอล ลุ้นลงช่องตัวคูณ" : "Launch a ball and try to land in a multiplier slot.",
    },
    goldminer: {
      tag: th ? "พอยต์ · ขุดแร่" : "POINTS · GOLD MINER",
      title: th ? "นักขุดทอง" : "Gold Miner",
      blurb: th ? "ปล่อยตะขอลงเหมือง ลุ้นขุดแร่ตัวคูณสูง" : "Drop the hook into the mine and dig up an ore multiplier.",
    },
    spacedodge: {
      tag: th ? "พอยต์ · หลบอุกกาบาต" : "POINTS · SPACE DODGE",
      title: th ? "หลบอุกกาบาต" : "Space Dodge",
      blurb: th ? "หลบสิ่งกีดขวาง เพิ่มตัวคูณ แล้วถอนให้ทัน" : "Dodge asteroids to grow your multiplier, then cash out.",
    },
    horseracing: {
      tag: th ? "พอยต์ · แข่งม้า" : "POINTS · HORSE RACING",
      title: th ? "แข่งม้า" : "Horse Racing",
      blurb: th ? "เลือกม้าตัวโปรด แล้วลุ้นผลการแข่งขัน" : "Pick a horse and race for its displayed multiplier.",
    },
    rps: {
      tag: th ? "พอยต์ · เป่ายิ้งฉุบ" : "POINTS · ROCK PAPER SCISSORS",
      title: th ? "เป่ายิ้งฉุบ" : "Rock Paper Scissors",
      blurb: th ? "เลือกค้อน กรรไกร หรือกระดาษ แข่งกับดีลเลอร์" : "Choose rock, paper or scissors and play against the dealer.",
    },
    balloon: {
      tag: th ? "พอยต์ · เป่าลูกโป่ง" : "POINTS · BALLOON POP",
      title: th ? "เป่าลูกโป่ง" : "Balloon Pop",
      blurb: th ? "สูบลมเพิ่มตัวคูณ ถอนก่อนลูกโป่งแตก" : "Pump up the multiplier and cash out before the balloon pops.",
    },
    treasuremap: {
      tag: th ? "พอยต์ · ล่าสมบัติ" : "POINTS · TREASURE MAP",
      title: th ? "แผนที่ล่าสมบัติ" : "Treasure Map",
      blurb: th ? "เดินสำรวจทีละช่อง ถอนก่อนเจอกับดัก" : "Explore one step at a time and cash out before a trap.",
    },
  };
  const label = labels[game.id] ?? {
    tag: th ? "เกม" : "GAME",
    title: game.id,
    blurb: "",
  };

  const accent = {
    violet: "group-hover:shadow-[0_0_60px_-18px_#7c5cffaa]",
    gold: "group-hover:shadow-[0_0_60px_-18px_#f5c24baa]",
    cyan: "group-hover:shadow-[0_0_60px_-18px_#22d3eeaa]",
    pink: "group-hover:shadow-[0_0_60px_-18px_#f472b6aa]",
  }[game.accent];
  return (
    <Link
      href={game.href}
      aria-label={label.title}
      className={cn(
        "group relative isolate block overflow-hidden rounded-2xl bg-surface",
        "transition-shadow duration-500",
        accent,
        className,
      )}
    >
      {/* the artwork does the talking — one shade deeper on the left so the title always clears */}
      <div
        className={cn(
          "absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-[1.04]",
          game.image ? "bg-cover" : `bg-gradient-to-br ${{
            violet: "from-violet/25 via-surface to-surface",
            gold: "from-gold/20 via-surface to-surface",
            cyan: "from-cyan-400/20 via-surface to-surface",
            pink: "from-pink-400/20 via-surface to-surface",
          }[game.accent]}`,
        )}
        style={game.image ? { backgroundImage: `url(${game.image})`, backgroundPosition: game.focus } : undefined}
      />
      {!game.image &&
        (() => {
          const Icon = FALLBACK_ICONS[game.id];
          return Icon ? (
            <div className="absolute right-6 top-1/2 hidden -translate-y-1/2 opacity-[0.08] sm:block" aria-hidden>
              <Icon className="h-28 w-28" />
            </div>
          ) : null;
        })()}
      {/* two scrims: bottom-up for phones (text sits lower, art is tight) and left-to-right from
          `sm` up, where the cover already frames its subject on the right */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/50 to-ink/10" />
      <div className="absolute inset-0 hidden bg-gradient-to-r from-ink via-ink/65 to-transparent sm:block" />
      <div className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10 group-hover:ring-white/20" />

      <div className="relative flex h-full flex-col justify-end p-5 sm:p-7">
        <div className="max-w-[19rem] sm:max-w-sm">
          <h3 className="font-display text-xl font-extrabold leading-tight text-white sm:text-2xl lg:text-3xl">
            {label.title}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-white/45 sm:text-sm">{label.blurb}</p>
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-ink transition group-hover:bg-violet group-hover:text-white">
            {t("games.hub.play")}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
