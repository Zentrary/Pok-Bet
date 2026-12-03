"use client";

import Link from "next/link";
import { ArrowLeft, BookOpen, ChevronRight, Gamepad2, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { gameGuide, type GuideEntry } from "@/lib/game-guide";

const chapters: { id: GuideEntry["chapter"]; th: string; en: string; subtitleTh: string; subtitleEn: string }[] = [
  { id: "cards", th: "เกมการ์ด", en: "Card games", subtitleTh: "เกมที่ใช้การ์ดสะสมหรือเปิดซอง", subtitleEn: "Games using collectible cards or packs" },
  { id: "points", th: "เกมเดิมพันพอยต์", en: "Point games", subtitleTh: "เกมรอบสั้นที่ใช้พอยต์เป็นเดิมพัน", subtitleEn: "Short rounds played with points" },
  { id: "collection", th: "กล่องสุ่ม", en: "Boxes", subtitleTh: "เลือกกล่องเพื่อเปิดรับรางวัล", subtitleEn: "Pick a box to open for a reward" },
];

export default function GameGuidePage() {
  const { lang } = useI18n();
  const th = lang === "th";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/account/profile" className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-white/45 transition hover:text-white">
        <ArrowLeft className="h-4 w-4" /> {th ? "กลับไปโปรไฟล์" : "Back to profile"}
      </Link>

      <header className="relative overflow-hidden rounded-[2rem] border border-violet-300/15 bg-[radial-gradient(ellipse_at_80%_0%,rgba(124,92,255,0.24),transparent_45%),linear-gradient(135deg,rgba(18,21,34,0.98),rgba(9,11,18,0.98))] p-6 shadow-2xl sm:p-10">
        <div className="absolute -right-10 -top-12 h-56 w-56 rounded-full border border-white/[0.04]" />
        <div className="absolute -right-2 -top-4 h-40 w-40 rounded-full border border-white/[0.05]" />
        <div className="relative flex items-start gap-4 sm:gap-6">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-gold/20 bg-gold/10 text-gold sm:h-16 sm:w-16">
            <BookOpen className="h-7 w-7 sm:h-8 sm:w-8" />
          </div>
          <div className="max-w-3xl">
            <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-gold/80">TCGBet · Player handbook</p>
            <h1 className="mt-2 font-display text-3xl font-black tracking-tight text-white sm:text-5xl">{th ? "คู่มือเกม" : "Game Guide"}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/55 sm:text-base">
              {th
                ? "รวมวิธีเริ่มเล่นแบบสั้น ๆ สำหรับทุกเกม เลือกเกมที่สนใจเพื่อไปยังหน้าเกมและดูรายละเอียดที่นั่นได้ คู่มือนี้อธิบายเฉพาะภาพรวม ไม่ใช่กติกาหรืออัตราจ่ายฉบับเต็ม"
                : "Quick-start instructions for every game. Open a game for its current details. This handbook is a high-level overview, not a full rulebook or paytable."}
            </p>
          </div>
        </div>
        <nav aria-label={th ? "สารบัญคู่มือ" : "Guide chapters"} className="relative mt-7 flex flex-wrap gap-2">
          {chapters.map((chapter, index) => (
            <a key={chapter.id} href={`#${chapter.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 text-xs font-semibold text-white/70 transition hover:border-violet-300/30 hover:bg-violet/10 hover:text-white">
              <span className="font-mono text-gold/80">0{index + 1}</span>{th ? chapter.th : chapter.en}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-10 space-y-12">
        {chapters.map((chapter, chapterIndex) => {
          const entries = gameGuide.filter((entry) => entry.chapter === chapter.id);
          return (
            <section key={chapter.id} id={chapter.id} className="scroll-mt-24">
              <div className="mb-4 flex items-end justify-between gap-4 border-b border-white/[0.08] pb-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-gold/70">Chapter 0{chapterIndex + 1}</p>
                  <h2 className="mt-1 font-display text-2xl font-extrabold text-white sm:text-3xl">{th ? chapter.th : chapter.en}</h2>
                  <p className="mt-1 text-xs text-white/40">{th ? chapter.subtitleTh : chapter.subtitleEn}</p>
                </div>
                <span className="hidden items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/30 sm:flex"><Sparkles className="h-3.5 w-3.5" /> {entries.length} {th ? "เกม" : "games"}</span>
              </div>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {entries.map((entry, index) => (
                  <article key={entry.id} className="group flex min-w-0 flex-col rounded-2xl border border-white/[0.08] bg-[#11131b]/80 p-4 transition hover:-translate-y-0.5 hover:border-violet-300/25 hover:bg-[#151824] sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] font-mono text-xs font-bold text-gold/80">{String(index + 1).padStart(2, "0")}</span>
                        <h3 className="truncate font-display text-base font-bold text-white sm:text-lg">{entry.title}</h3>
                      </div>
                      <Gamepad2 className="mt-1 h-4 w-4 shrink-0 text-violet-300/50 transition group-hover:text-violet-200" />
                    </div>
                    <p className="mt-3 min-h-10 text-xs leading-5 text-white/55">{entry.summary[th ? 0 : 1]}</p>
                    <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 p-3">
                      <p className="text-[9px] font-bold uppercase tracking-[0.17em] text-violet-200/65">{th ? "เริ่มเล่น" : "Quick start"}</p>
                      <p className="mt-1.5 text-xs leading-5 text-white/75">{entry.steps[th ? 0 : 1]}</p>
                    </div>
                    <p className="mt-3 flex-1 text-[11px] leading-5 text-white/40"><span className="font-semibold text-gold/65">{th ? "ควรรู้ · " : "Good to know · "}</span>{entry.note[th ? 0 : 1]}</p>
                    <Link href={entry.href} className="mt-4 inline-flex min-h-10 items-center justify-between rounded-xl border border-violet-300/15 bg-violet/10 px-3 text-xs font-bold text-violet-100 transition hover:border-violet-200/35 hover:bg-violet/20">
                      {th ? "ไปหน้าเกม" : "Open game"}<ChevronRight className="h-4 w-4" />
                    </Link>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <p className="mt-10 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 text-[11px] leading-5 text-white/40">
        {th ? "รายละเอียดเดิมพัน โอกาส และเงื่อนไขอาจแตกต่างกันในแต่ละเกม โปรดตรวจข้อมูลบนหน้าเกมก่อนยืนยันทุกครั้ง" : "Stake limits, odds, and conditions vary by game. Review the information on each game page before confirming."}
      </p>
    </main>
  );
}
