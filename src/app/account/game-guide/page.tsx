"use client";

import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { gameGuide, type GuideEntry } from "@/lib/game-guide";
import { games } from "@/lib/games";

const chapters: { id: GuideEntry["chapter"]; th: string; en: string }[] = [
  { id: "cards", th: "เกมการ์ด", en: "Card games" },
  { id: "points", th: "เกมเดิมพันพอยต์", en: "Point games" },
  { id: "collection", th: "กล่องสุ่ม", en: "Loot boxes" },
];

const fallbackCover = { image: "/games/lootbox.jpg", focus: "center 50%" };

export default function GameGuidePage() {
  const { lang } = useI18n();
  const th = lang === "th";

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/games" className="mb-6 inline-flex text-sm text-white/55 transition-colors hover:text-white">
        {th ? "เกมทั้งหมด" : "All games"}
      </Link>

      <header className="mb-10 border-b border-white/10 pb-6">
        <h1 className="font-display text-3xl font-semibold text-white sm:text-4xl">
          {th ? "คู่มือเกม" : "Game guide"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-white/55">
          {th ? "วิธีเล่นเบื้องต้นของเกมทั้งหมด" : "How to get started with each game."}
        </p>
      </header>

      <div className="space-y-12">
        {chapters.map((chapter) => {
          const entries = gameGuide.filter((entry) => entry.chapter === chapter.id);
          return (
            <section key={chapter.id} id={chapter.id} className="scroll-mt-24">
              <div className="mb-4 flex items-baseline justify-between gap-4 border-b border-white/10 pb-3">
                <h2 className="font-display text-xl font-semibold text-white sm:text-2xl">
                  {th ? chapter.th : chapter.en}
                </h2>
                <span className="text-sm tabular-nums text-white/45">
                  {entries.length} {th ? "เกม" : entries.length === 1 ? "game" : "games"}
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {entries.map((entry) => {
                  const cover = games.find((game) => game.id === entry.id) ?? fallbackCover;
                  return (
                    <article key={entry.id} className="overflow-hidden rounded-xl border border-white/10 bg-[#101218]">
                      <div className="relative aspect-[16/10] overflow-hidden bg-[#090b10]">
                        <Image
                          src={cover.image}
                          alt=""
                          fill
                          sizes="(min-width: 1280px) 33vw, (min-width: 640px) 50vw, 100vw"
                          className="object-cover"
                          style={{ objectPosition: cover.focus }}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                        <h3 className="absolute inset-x-4 bottom-4 font-display text-xl font-semibold leading-tight text-white sm:inset-x-5 sm:bottom-5 sm:text-2xl">
                          {entry.title}
                        </h3>
                      </div>

                      <div className="flex h-full flex-col p-4 sm:p-5">
                        <p className="text-sm leading-6 text-white/65">{entry.summary[th ? 0 : 1]}</p>
                        <div className="mt-4 border-t border-white/10 pt-3">
                          <h4 className="text-sm font-medium text-white">{th ? "วิธีเล่น" : "How to play"}</h4>
                          <p className="mt-1.5 text-sm leading-6 text-white/55">{entry.steps[th ? 0 : 1]}</p>
                        </div>
                        <p className="mt-3 text-xs leading-5 text-white/45">{entry.note[th ? 0 : 1]}</p>
                        <Link
                          href={entry.href}
                          className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg border border-white/15 px-3 text-sm font-medium text-white transition-colors duration-150 hover:border-white/30 hover:bg-white/[0.06]"
                        >
                          {th ? `เปิดเกม ${entry.title}` : `Open ${entry.title}`}
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
