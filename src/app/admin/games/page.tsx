"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink, PackagePlus } from "lucide-react";
import { CreateBoxModal } from "@/components/admin-create-box-modal";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { AdminEconomyPanel } from "@/components/admin-economy-panel";
import { GAMES, type GameEntry } from "@/components/admin-games-registry";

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
  const router = useRouter();
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);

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

  const gameCard = (game: GameEntry) => {
    const Icon = game.icon;
    const enabledKey = game.keys.find((k) => k.endsWith("_enabled"));
    const isOn = enabledKey ? enabled[enabledKey] : undefined;
    return (
      <Card key={game.id} className="group flex flex-col p-4 transition hover:border-white/25">
        <div className="flex items-start justify-between gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70">
            <Icon className="h-5 w-5" />
          </span>
          {isOn !== undefined && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                isOn ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isOn ? "bg-emerald-400" : "bg-red-400"}`} />
              {isOn ? (th ? "เปิด" : "On") : th ? "ปิด" : "Off"}
            </span>
          )}
        </div>
        <div className="mt-3 font-display text-sm font-bold text-white/85">{th ? game.label[0] : game.label[1]}</div>
        <div className="mt-3 flex items-center gap-2">
          <Link
            href={`/admin/games/${game.id}`}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/75 transition hover:bg-white/[0.06] hover:text-white"
          >
            {th ? "ตั้งค่า" : "Settings"} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            href={game.route}
            aria-label={th ? "เปิดหน้าเกม" : "Open game page"}
            className="inline-flex items-center justify-center rounded-[10px] border border-white/12 px-2.5 py-2 text-white/55 transition hover:bg-white/[0.06] hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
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
      sub: th ? "สร้างและจัดการกล่องกับไอเทมได้จากหน้าตั้งค่ากล่องสุ่ม" : "Create and manage boxes and items from the loot box settings",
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
          return (
            <section key={section.category}>
              <div className="mb-3 flex items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-extrabold leading-none">{section.title}</h2>
                  <p className="mt-1 text-xs text-white/35">{section.sub}</p>
                </div>
                <div className="flex items-center gap-2.5">
                  {section.category === "boxes" && (
                    <button
                      type="button"
                      onClick={() => setCreateOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-[10px] bg-violet px-3 py-2 text-xs font-bold text-white shadow-[0_8px_24px_-10px_rgba(124,92,255,0.9)] transition hover:brightness-110"
                    >
                      <PackagePlus className="h-3.5 w-3.5" /> {th ? "สร้างกล่องใหม่" : "New box"}
                    </button>
                  )}
                  <span className="text-[11px] font-medium text-white/25">{list.length}</span>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map(gameCard)}</div>
            </section>
          );
        })}
      </div>

      <CreateBoxModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(box) => {
          setCreateOpen(false);
          router.push(`/admin/games/lootbox?box=${box.id}`);
        }}
      />
    </div>
  );
}
