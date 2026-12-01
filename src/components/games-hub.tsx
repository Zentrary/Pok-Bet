"use client";

import { GameTile } from "@/components/game-tile";
import { games } from "@/lib/games";
import { useI18n } from "@/lib/i18n";

/**
 * Game lobby.
 *
 * Layout intent: the card games lead — the featured banner (card upgrade) over a
 * shelf for the other card-staked games — and the points games get their own
 * shelf below, so "what do I stake with?" is answered by where a game sits.
 * Everything is static markup + CSS — no data fetch, no effects — so the lobby
 * paints immediately and the game routes stay the only interactive part.
 */
export function GamesHub() {
  const { t, lang } = useI18n();
  const th = lang === "th";

  const [featured, ...rest] = games;
  const cardShelf = rest.filter((g) => g.category === "cards");
  const pointShelf = rest.filter((g) => g.category === "points");
  const boxShelf = rest.filter((g) => g.category === "boxes");

  const shelf = (title: string, sub: string, list: typeof rest, withHeading = true) =>
    list.length > 0 && (
      <>
        {withHeading && (
          <div className="mt-10 flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-extrabold leading-none">{title}</h2>
              <p className="mt-1.5 text-xs text-white/35">{sub}</p>
            </div>
            <span className="text-[11px] font-medium text-white/25">{list.length}</span>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((game) => (
            <GameTile key={game.id} game={game} className="aspect-[16/10]" />
          ))}
        </div>
      </>
    );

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

      {/* ── card games: the featured banner + the rest of the card shelf ── */}
      <div className="mt-8 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-extrabold leading-none">{th ? "เกมการ์ด" : "Card games"}</h2>
          <p className="mt-1.5 text-xs text-white/35">
            {th ? "ใช้การ์ดในคลังของคุณเป็นเดิมพัน" : "Staked with cards from your vault"}
          </p>
        </div>
        <span className="text-[11px] font-medium text-white/25">{cardShelf.length + 1}</span>
      </div>

      <div className="relative mt-4">
        <GameTile game={featured} className="aspect-[4/3] sm:aspect-[16/9] lg:aspect-[2.35/1]" />
      </div>

      {shelf("", "", cardShelf, false)}

      {/* ── points games ─────────────────────────────────────────────────── */}
      {shelf(
        th ? "เกมพอยต์" : "Points games",
        th ? "เดิมพันด้วยพอยต์ล้วน ๆ ไม่ต้องใช้การ์ด" : "Staked in points only — no cards needed",
        pointShelf,
      )}

      {/* ── loot boxes ─────────────────────────────────────────────────── */}
      {shelf(
        th ? "กล่องสุ่ม" : "Loot boxes",
        th ? "จ่ายพอยต์เปิดกล่อง ลุ้นไอเทมแลกพอยต์คืน — ยิ่งแรร์ยิ่งคุ้ม" : "Spend points to crack a case — rarer drops pay more back",
        boxShelf,
      )}
    </div>
  );
}
