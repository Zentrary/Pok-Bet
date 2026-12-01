"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { SettingsForm, type SettingSection } from "@/components/settings-form";
import { GAMES } from "@/components/admin-games-registry";
import { AdminLootboxPanel } from "@/components/admin-lootbox-panel";

/**
 * Admin → one game's settings (Round 50: split from the single long games page).
 * Everything a game needs to configure lives here and nowhere else.
 */
export default function AdminGameSettings() {
  const { lang } = useI18n();
  const th = lang === "th";
  const params = useParams<{ game: string }>();
  const game = GAMES.find((g) => g.id === params.game);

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

      {/* Loot boxes are managed as content, not just settings: full CRUD below. */}
      {game.id === "lootbox" && <AdminLootboxPanel />}
    </div>
  );
}
