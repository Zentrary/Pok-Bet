"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { GameEntry } from "@/lib/games";
import { cn } from "@/lib/utils";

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
  }[game.accent];
  const dot = { violet: "bg-violet", gold: "bg-gold", cyan: "bg-cyan" }[game.accent];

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
        className="absolute inset-0 bg-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        style={{ backgroundImage: `url(${game.image})`, backgroundPosition: game.focus }}
      />
      {/* two scrims: bottom-up for phones (text sits lower, art is tight) and left-to-right from
          `sm` up, where the cover already frames its subject on the right */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/50 to-ink/10" />
      <div className="absolute inset-0 hidden bg-gradient-to-r from-ink via-ink/65 to-transparent sm:block" />
      <div className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10 group-hover:ring-white/20" />

      <div className="relative flex h-full flex-col justify-between p-5 sm:p-7">
        <div className="flex items-center gap-2">
          <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/60">
            {label.tag}
          </span>
        </div>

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
