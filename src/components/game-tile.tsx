"use client";

import Link from "next/link";
import { ArrowUpRight, Lock } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { GameEntry } from "@/lib/games";
import { cn } from "@/lib/utils";

/**
 * One game tile, sized like a lobby banner rather than a card: a 3:2/2:1 image field with the
 * title block sitting on the dark left side of the artwork. The artwork for every game is drawn
 * with negative space on the left on purpose, so the text never needs a scrim strong enough to
 * hide the picture.
 */
export function GameTile({ game, className }: { game: GameEntry; className?: string }) {
  const { t, lang } = useI18n();
  const th = lang === "th";
  const live = game.status === "live" && game.href;

  const labels: Record<string, { tag: string; title: string; blurb: string }> = {
    upgrade: { tag: t("games.upgrade.tag"), title: t("games.upgrade.title"), blurb: t("games.upgrade.sub") },
    packs: {
      tag: th ? "เก็บการ์ด · เปิดซอง" : "COLLECT · OPEN PACKS",
      title: th ? "เปิดซองการ์ด" : "Pack opening",
      blurb: th ? "เลือกซองจากการ์ดที่คุณอยากได้" : "Pick the pack that holds your chase card.",
    },
    arena: {
      tag: th ? "เร็ว ๆ นี้ · ดวลการ์ด" : "COMING SOON · CARD DUEL",
      title: th ? "สนามดวล" : "Card arena",
      blurb: th ? "นำการ์ดในคลังลงดวลแบบตัวต่อตัว" : "Bring your vault cards into head-to-head duels.",
    },
    atlas: {
      tag: th ? "เร็ว ๆ นี้ · คอลเลกชัน" : "COMING SOON · COLLECTION",
      title: th ? "แผนที่การ์ด" : "Collection atlas",
      blurb: th ? "ตามล่าซีรีส์ที่ยังขาดให้ครบ" : "Track down the sets you have not finished.",
    },
  };
  const label = labels[game.id] ?? { tag: "", title: game.id, blurb: "" };

  const accent = {
    violet: "group-hover:shadow-[0_0_60px_-18px_#7c5cffaa]",
    gold: "group-hover:shadow-[0_0_60px_-18px_#f5c24baa]",
    cyan: "group-hover:shadow-[0_0_60px_-18px_#22d3eeaa]",
  }[game.accent];
  const dot = { violet: "bg-violet", gold: "bg-gold", cyan: "bg-cyan" }[game.accent];

  const body = (
    <>
      {/* the artwork does the talking — one shade deeper on the left so the title always clears */}
      <div
        className="absolute inset-0 bg-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        style={{ backgroundImage: `url(${game.image})`, backgroundPosition: game.focus }}
      />
      {/* two scrims: bottom-up for phones (text sits lower, art is tight) and left-to-right from
          `sm` up, where every cover art already frames its subject on the right */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/50 to-ink/10" />
      <div className="absolute inset-0 hidden bg-gradient-to-r from-ink via-ink/65 to-transparent sm:block" />
      <div className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10 group-hover:ring-white/20" />

      <div className="relative flex h-full flex-col justify-between p-5 sm:p-7">
        <div className="flex items-center gap-2">
          {live ? (
            <>
              <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/60">
                {label.tag}
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55 backdrop-blur">
              <Lock className="h-2.5 w-2.5" />
              {t("games.hub.soon")}
            </span>
          )}
        </div>

        <div className="max-w-[19rem] sm:max-w-sm">
          <h3 className="font-display text-xl font-extrabold leading-tight text-white sm:text-2xl lg:text-3xl">
            {label.title}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-white/45 sm:text-sm">{label.blurb}</p>
          {live ? (
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-ink transition group-hover:bg-violet group-hover:text-white">
              {t("games.hub.play")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          ) : (
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold text-white/45">
              {t("games.hub.notify")}
            </span>
          )}
        </div>
      </div>
    </>
  );

  const shell = cn(
    "group relative isolate block overflow-hidden rounded-2xl bg-surface",
    "transition-shadow duration-500",
    live ? accent : "opacity-90 hover:opacity-100",
    className,
  );

  if (!live) return <div className={shell}>{body}</div>;

  return (
    <Link href={game.href!} className={shell} aria-label={label.title}>
      {body}
    </Link>
  );
}
