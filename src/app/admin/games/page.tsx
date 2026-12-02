"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { AdminEconomyPanel } from "@/components/admin-economy-panel";
import { GAMES, type GameEntry } from "@/components/admin-games-registry";
import { LootboxAdminList } from "@/components/lootbox-admin-list";
import { games as lobbyGames } from "@/lib/games";

/**
 * Admin → Games index (Round 50, regrouped Round 64).
 *
 * One card per game; every game configures on its own page (/admin/games/<id>) so the
 * settings no longer pile up on one long screen. The badge reads the game's own
 * `<game>_enabled` setting. Grouped into the same shelves as the player lobby —
 * card games, points games, loot boxes — so the back office mirrors the shop floor.
 */
export default function AdminGames() {
  const { t, lang } = useI18n();
  const th = lang === "th";
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const keys = GAMES.map((g) => g.keys.find((k) => k.endsWith("_enabled"))).filter(Boolean) as string[];
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .in("key", keys)
      .then(({ data }) => {
        const map: Record<string, boolean> = {};
        (data ?? []).forEach((row) => {
          map[row.key] = String(row.value) === "1" || row.value === true;
        });
        setEnabled(map);
      });
  }, []);

  // CHANGED (Round 71): the plain icon-and-two-buttons card was the dullest thing in the back
  // office — every game now wears its own lobby artwork, the way the loot box cards do, with the
  // status badge on the picture and the actions sitting on the scrim underneath.
  const gameCard = (game: GameEntry) => {
    const Icon = game.icon;
    const enabledKey = game.keys.find((k) => k.endsWith("_enabled"));
    const isOn = enabledKey ? enabled[enabledKey] : undefined;
    const cover = lobbyGames.find((g) => g.id === game.id);
    const image = cover?.image ?? "/games/lootbox.jpg";
    return (
      <Card key={game.id} className="group relative overflow-hidden p-0 transition hover:border-white/25">
        <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-violet/20 via-[#12121c] to-cyan/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image}
            alt=""
            className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
            style={{ objectPosition: cover?.focus ?? "center 50%" }}
            loading="lazy"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/10" />
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold text-white/75 backdrop-blur">
            <Icon className="h-3 w-3" />
            {th ? game.label[0] : game.label[1]}
          </span>
          {isOn !== undefined && (
            <span
              className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur ${
                isOn ? "bg-emerald-500/20 text-emerald-200" : "bg-black/55 text-white/60"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isOn ? "bg-emerald-400" : "bg-white/40"}`} />
              {isOn ? (th ? "เปิด" : "ON") : th ? "ปิด" : "OFF"}
            </span>
          )}
        </div>
        <div className="p-3.5">
          <div className="font-display text-base font-extrabold text-white">{th ? game.label[0] : game.label[1]}</div>
          <div className="mt-3 flex items-center gap-2">
            <Link
              href={`/admin/games/${game.id}`}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/75 transition hover:bg-white/[0.06] hover:text-white"
            >
              {game.id === "lootbox" ? (th ? "จัดการกล่อง" : "Manage boxes") : th ? "ตั้งค่า" : "Settings"}{" "}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href={game.route}
              aria-label={th ? "เปิดหน้าเกม" : "Open game page"}
              className="inline-flex items-center justify-center rounded-[10px] border border-white/12 px-2.5 py-2 text-white/55 transition hover:bg-white/[0.06] hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </Card>
    );
  };

  const sections: { category: GameEntry["category"]; title: string; sub: string }[] = [
    {
      category: "cards",
      title: th ? "เกมการ์ด" : "Card games",
      sub: th ? "เดิมพันด้วยการ์ดในคลังผู้เล่น" : "Staked with cards from player vaults",
    },
    {
      category: "points",
      title: th ? "เกมพอยต์" : "Points games",
      sub: th ? "เดิมพันด้วยพอยต์ล้วน ๆ" : "Staked in points only",
    },
    {
      category: "boxes",
      title: th ? "กล่องสุ่ม" : "Loot boxes",
      sub: th ? "สร้างกล่องใหม่และเปิดแก้ไขไอเทมได้จากหน้านี้เลย" : "Create a box and edit its items right here — no detour",
    },
  ];

  return (
    <div>
      <h1 className="font-display text-2xl font-extrabold">{t("admin.games")}</h1>

      <div className="mt-4 space-y-5">
        <AdminEconomyPanel />

        {sections.map((section) => {
          const list = GAMES.filter((g) => g.category === section.category);
          if (list.length === 0) return null;

          // CHANGED (Round 71): the loot box shelf is not "one card that opens a manager" any
          // more — the settings toggle and every live box are listed on the games page itself,
          // with the create button right there.
          if (section.category === "boxes") {
            return (
              <section key={section.category}>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-extrabold leading-none">{section.title}</h2>
                    <p className="mt-1 text-xs text-white/35">{section.sub}</p>
                  </div>
                  {list.map((game) => (
                    <Link
                      key={game.id}
                      href={`/admin/games/${game.id}`}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-[11px] font-semibold text-white/70 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      {th ? "ตั้งค่าระบบกล่องสุ่ม" : "Loot box settings"} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ))}
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-black/20 p-3 sm:p-4">
                  <LootboxAdminList embedded />
                </div>
              </section>
            );
          }

          return (
            <section key={section.category}>
              <div className="mb-3 flex items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-extrabold leading-none">{section.title}</h2>
                  <p className="mt-1 text-xs text-white/35">{section.sub}</p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-[11px] font-medium text-white/25">{list.length}</span>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map(gameCard)}</div>
            </section>
          );
        })}
      </div>

    </div>
  );
}
