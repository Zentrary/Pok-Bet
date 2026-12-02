"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Coins } from "lucide-react";
import { GameTile } from "@/components/game-tile";
import { games } from "@/lib/games";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt } from "@/lib/utils";

type HubBox = { id: string; slug: string; name: string; image_url: string; price_points: number };

/** A loot box is a game of its own: cover, name, price, straight to its page. */
function BoxTile({ box, th }: { box: HubBox; th: boolean }) {
  return (
    <Link
      href={`/games/lootbox/${box.slug}`}
      className="group relative block aspect-[16/10] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0d1017] transition hover:border-violet/50"
    >
      {box.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={box.image_url}
          alt={box.name}
          className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
          loading="lazy"
          draggable={false}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-violet/25 via-transparent to-gold/10" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
      <span className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/70 backdrop-blur transition group-hover:bg-violet group-hover:text-white">
        <ArrowUpRight className="h-4 w-4" />
      </span>
      <div className="absolute inset-x-0 bottom-0 p-4">
        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200/80">
          {th ? "กล่องสุ่ม · เปิดเคส" : "Loot box · Case opening"}
        </div>
        <div className="mt-1 font-display text-xl font-extrabold leading-tight text-white drop-shadow">{box.name}</div>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-white/60">
          <Coins className="h-3.5 w-3.5 text-gold" />
          {th ? "เปิดกล่องละ" : "Open for"}{" "}
          <span className="font-mono font-bold tabular-nums text-gold">{fmt(Number(box.price_points))}</span>{" "}
          {th ? "พอยต์" : "points"}
        </div>
      </div>
    </Link>
  );
}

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

  // Every live loot box is its own game tile (admin-created boxes land here
  // automatically — no catalogue entry, no deploy).
  const [hubBoxes, setHubBoxes] = useState<HubBox[]>([]);
  useEffect(() => {
    void supabase
      .from("tcg_loot_boxes")
      .select("id,slug,name,image_url,price_points")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .then(({ data }) => setHubBoxes((data as HubBox[] | null) ?? []));
  }, []);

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

      {/* Card Upgrade used to get an oversized featured banner; the owner
          asked for one uniform tile size across the whole lobby. */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[featured, ...cardShelf].map((game) => (
          <GameTile key={game.id} game={game} className="aspect-[16/10]" />
        ))}
      </div>

      {/* ── points games ─────────────────────────────────────────────────── */}
      {shelf(
        th ? "เกมพอยต์" : "Points games",
        th ? "เดิมพันด้วยพอยต์ล้วน ๆ ไม่ต้องใช้การ์ด" : "Staked in points only — no cards needed",
        pointShelf,
      )}

      {/* ── loot boxes: one tile per box, straight from the database ── */}
      {hubBoxes.length > 0 && (
        <>
          <div className="mt-10 flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-extrabold leading-none">{th ? "กล่องสุ่ม" : "Loot boxes"}</h2>
              <p className="mt-1.5 text-xs text-white/35">
                {th ? "จ่ายพอยต์เปิดกล่อง ลุ้นไอเทมแลกพอยต์คืน — ยิ่งแรร์ยิ่งคุ้ม" : "Spend points to crack a case — rarer drops pay more back"}
              </p>
            </div>
            <span className="text-[11px] font-medium text-white/25">{hubBoxes.length}</span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {hubBoxes.map((box) => (
              <BoxTile key={box.id} box={box} th={th} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
