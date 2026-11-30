"use client";

import { Coins, Layers, Target } from "lucide-react";
import { GameTile } from "@/components/game-tile";
import { games } from "@/lib/games";
import { useI18n } from "@/lib/i18n";

/**
 * Game lobby.
 *
 * Layout intent: a wide featured banner over a shelf that grows one tile per game. Everything is
 * static markup + CSS — no data fetch, no effects — so the lobby paints immediately and the game
 * routes stay the only interactive part. With a single game the banner takes the full width and
 * the shelf is omitted rather than showing an empty row.
 */
export function GamesHub() {
  const { t, lang } = useI18n();
  const th = lang === "th";

  const [featured, ...shelf] = games;

  const steps = [
    { icon: Layers, label: th ? "เลือกการ์ด" : "Pick cards" },
    { icon: Target, label: th ? "เลือกเป้าหมาย" : "Pick a target" },
    { icon: Coins, label: th ? "ลุ้นผล" : "Roll the odds" },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {/* ── header ───────────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
            {t("games.hub.kicker")}
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold leading-none sm:text-4xl">
            {t("games.hub.title")}
          </h1>
        </div>
        <p className="max-w-xs text-sm leading-6 text-white/40 sm:text-right">{t("games.hub.sub")}</p>
      </header>

      {/* ── featured banner ──────────────────────────────────────────────── */}
      <div className="relative mt-6">
        <GameTile game={featured} className="aspect-[4/3] sm:aspect-[16/9] lg:aspect-[2.35/1]" />

        {/* three-step strip tucked into the banner's bottom-right corner on wide screens */}
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:absolute sm:bottom-5 sm:right-5 sm:mt-0 lg:bottom-6 lg:right-6">
          {steps.map((s) => (
            <span
              key={s.label}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-ink/70 px-3 py-1.5 text-[11px] font-medium text-white/55 backdrop-blur-md"
            >
              <s.icon className="h-3 w-3 text-white/35" />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {/* ── shelf: only rendered once there is more than one game ─────────── */}
      {shelf.length > 0 && (
        <>
          <div className="mt-10 flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
              {t("games.hub.allGames")}
            </h2>
            <span className="text-[11px] font-medium text-white/25">{games.length}</span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shelf.map((game) => (
              <GameTile key={game.id} game={game} className="aspect-[16/10]" />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
