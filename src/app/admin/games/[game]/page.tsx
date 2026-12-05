"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowRight, ExternalLink, Gem } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { SettingsForm, type SettingSection } from "@/components/admin/settings-form";
import { usePageTitle } from "@/components/page-title";
import { Card } from "@/components/ui";
import { GAMES } from "@/components/admin/games-registry";

/**
 * Admin → one game's settings (Round 50: split from the single long games page).
 * Everything a game needs to configure lives here and nowhere else.
 */
export default function AdminGameSettings() {
  const { lang } = useI18n();
  const th = lang === "th";
  const params = useParams<{ game: string }>();
  const game = GAMES.find((g) => g.id === params.game);
  // CHANGED: the tab names the game being configured instead of a generic "Game settings".
  // Declared before the early return so the hook order never changes.
  usePageTitle(game ? (th ? game.label[0] : game.label[1]) : null);

  if (!game) {
    return (
      <div>
        <Link href="/admin/games" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/55 transition hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับไปหน้าเกม" : "Back to games"}
        </Link>
        <p className="mt-6 text-sm text-white/50">{th ? "ไม่พบเกมนี้" : "Game not found"}</p>
      </div>
    );
  }

  const Icon = game.icon;
  const sections: SettingSection[] = [{ id: `${game.id}-main`, label: ["", ""], keys: game.keys }];

  return (
    <div>
      <Link href="/admin/games" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/55 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {th ? "เกมทั้งหมด" : "All games"}
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70">
            <Icon className="h-5 w-5" />
          </span>
          <h1 className="font-display text-xl font-extrabold">{th ? game.label[0] : game.label[1]}</h1>
        </div>
        <Link
          href={game.route}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/10 px-3 py-2 text-xs font-semibold text-white/65 transition hover:bg-white/[0.06] hover:text-white"
        >
          <ExternalLink className="h-3.5 w-3.5" /> {th ? "เปิดหน้าเกม" : "Open game"}
        </Link>
      </div>

      <SettingsForm
        fields={game.fields}
        sections={sections}
        defaults={game.defaults}
        groupSave={game.groupSave}
        validate={game.validate}
        stickySave
      />

      {/* CHANGED: loot boxes are content, and content has its own pages. This screen only
          carries the game settings, with one link into the box list — no second create flow. */}
      {game.id === "lootbox" && (
        <Card className="mt-5 flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet/35 bg-violet/12 text-violet-200">
              <Gem className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-sm font-extrabold">{th ? "กล่องและไอเทม" : "Boxes and items"}</h2>
              <p className="text-[11px] leading-4 text-white/45">
                {th ? "สร้างกล่อง แก้ราคา และจัดการไอเทมในหน้าของตัวเอง" : "Create boxes, edit prices and manage items on their own pages."}
              </p>
            </div>
          </div>
          <Link
            href="/admin/games/lootbox"
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/[0.06] hover:text-white"
          >
            {th ? "จัดการกล่องสุ่ม" : "Manage loot boxes"} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Card>
      )}
    </div>
  );
}
