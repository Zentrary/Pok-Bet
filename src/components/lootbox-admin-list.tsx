"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ExternalLink, Gem, PackagePlus } from "lucide-react";
import { useToast } from "@/components/providers";
import { Card, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { lootStats, type LootBox, type LootItem } from "@/lib/lootbox-types";
import { supabase } from "@/lib/supabase";
import { cn, fmt } from "@/lib/utils";

/**
 * Admin → Loot boxes list.
 *
 * The create action used to be duplicated: a "New box" button on the games hub *and* another
 * inside the box manager, both opening the same popup on top of an editor. Here the list is a
 * plain, read-only overview (one card per box). Creating is a page of its own
 * (`/admin/games/lootbox/new`) and editing is a page per box (`/admin/games/lootbox/[boxId]`),
 * so there is exactly one way to do each thing.
 */
export function LootboxAdminList({ embedded = false }: { embedded?: boolean } = {}) {
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();
  const [boxes, setBoxes] = useState<LootBox[] | null>(null);
  const [items, setItems] = useState<Pick<LootItem, "box_id" | "weight" | "value_points">[]>([]);

  const load = useCallback(async () => {
    const [boxResult, itemResult] = await Promise.all([
      supabase
        .from("tcg_loot_boxes")
        .select("id,slug,name,name_th,name_en,image_url,description,price_points,is_active,sort_order")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase.from("tcg_loot_items").select("box_id,weight,value_points"),
    ]);
    if (boxResult.error) {
      push(boxResult.error.message, "error");
      setBoxes([]);
      return;
    }
    setBoxes((boxResult.data as LootBox[] | null) ?? []);
    setItems((itemResult.data as Pick<LootItem, "box_id" | "weight" | "value_points">[] | null) ?? []);
  }, [push]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const byBox = useMemo(() => {
    const map = new Map<string, Pick<LootItem, "weight" | "value_points">[]>();
    items.forEach((item) => {
      const list = map.get(item.box_id) ?? [];
      list.push(item);
      map.set(item.box_id, list);
    });
    return map;
  }, [items]);

  const liveCount = (boxes ?? []).filter((box) => box.is_active).length;

  return (
    <div>
      {/* CHANGED (Round 71): `embedded` lets the games page own the heading and show the whole
          box shelf inline — creating and editing a box no longer hides behind "จัดการกล่อง". */}
      <div className={cn("flex flex-wrap items-end justify-between gap-3", embedded && "mt-1")}>
        {embedded ? (
          // CHANGED (Round 72): the "กล่องทั้งหมด 2 · เปิดขาย 2" line and the settings shortcut were
          // noise on the games page — every box has its own buttons now.
          <span />
        ) : (
          <div>
            <h1 className="font-display text-2xl font-extrabold">{th ? "กล่องสุ่ม" : "Loot boxes"}</h1>
            <p className="mt-1 text-sm text-white/45">
              {th
                ? "ทุกกล่องรวมอยู่ที่นี่ — เปิดกล่องเพื่อแก้ไขราคา ปก ไอเทม และสถานะการขาย"
                : "Every box in one place — open one to edit its price, cover, items and sale status."}
            </p>
          </div>
        )}
        <div className="flex items-center gap-2">
          {!embedded && (
            <span className="hidden rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/50 sm:inline">
              {th ? "เปิดขาย" : "On sale"} <span className="font-mono font-bold text-emerald-300">{liveCount}</span>
              {" / "}
              <span className="font-mono font-bold text-white/75">{boxes?.length ?? 0}</span>
            </span>
          )}
          <Link
            href="/admin/games/lootbox/new"
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-violet px-4 py-2.5 text-xs font-bold text-white shadow-[0_10px_28px_-12px_rgba(124,92,255,0.95)] transition hover:brightness-110"
          >
            <PackagePlus className="h-4 w-4" /> {th ? "สร้างกล่องใหม่" : "New box"}
          </Link>
        </div>
      </div>

      {boxes === null ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : boxes.length === 0 ? (
        <Card className="mt-5 border-dashed p-8 text-center">
          <Gem className="mx-auto h-8 w-8 text-violet-300/70" />
          <p className="mt-3 font-display text-base font-bold">{th ? "ยังไม่มีกล่องสุ่ม" : "No loot boxes yet"}</p>
          <p className="mt-1 text-sm text-white/45">
            {th ? "เริ่มจากสร้างกล่องแรก แล้วค่อยใส่ไอเทมและเปิดขาย" : "Create the first box, then stock it with items and put it on sale."}
          </p>
          <Link
            href="/admin/games/lootbox/new"
            className="mt-4 inline-flex items-center gap-1.5 rounded-[10px] bg-violet px-4 py-2.5 text-xs font-bold text-white transition hover:brightness-110"
          >
            <PackagePlus className="h-4 w-4" /> {th ? "สร้างกล่องใหม่" : "New box"}
          </Link>
        </Card>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">
          {boxes.map((box) => {
            const stats = lootStats(byBox.get(box.id) ?? [], Number(box.price_points));
            const ready = stats.count > 0;
            return (
              <div
                key={box.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0d13]/80 transition hover:border-violet/45 hover:bg-[#0d1018]"
              >
                <Link href={`/admin/games/lootbox/${box.id}`} className="block">
                <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-violet/25 via-[#12121c] to-cyan/10">
                  {box.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={box.image_url} alt="" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <Gem className="h-9 w-9 text-white/25" />
                    </div>
                  )}
                  <span
                    className={cn(
                      "absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur",
                      box.is_active ? "bg-emerald-500/20 text-emerald-200" : "bg-black/55 text-white/60",
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", box.is_active ? "bg-emerald-400" : "bg-white/40")} />
                    {box.is_active ? (th ? "เปิดขาย" : "ON SALE") : th ? "ปิดขาย" : "OFF SALE"}
                  </span>
                  <span className="absolute right-2.5 top-2.5 rounded-full bg-black/55 px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-gold backdrop-blur">
                    {fmt(Number(box.price_points))} pts
                  </span>
                </div>

                </Link>
                <div className="flex flex-1 flex-col p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {/* Round 76: both names side by side, so a box missing one is obvious in the back office. */}
                      <h2 className="truncate font-display text-base font-extrabold text-white">{box.name_th || box.name}</h2>
                      {box.name_th && box.name_en && (
                        <p className="truncate text-[11px] text-white/35">{box.name_en}</p>
                      )}
                    </div>
                  </div>

                  {!embedded && (
                  <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
                    {[
                      { k: th ? "ไอเทม" : "Items", v: String(stats.count), warn: !ready },
                      { k: th ? "มูลค่าเฉลี่ย" : "EV", v: fmt(Math.round(stats.ev)), warn: false },
                      { k: "RTP", v: `${stats.rtp.toFixed(0)}%`, warn: stats.rtp > 100 },
                    ].map((cell) => (
                      <div key={cell.k} className="rounded-lg border border-white/[0.06] bg-black/30 px-1.5 py-1.5">
                        <div className="text-[9px] uppercase tracking-wide text-white/35">{cell.k}</div>
                        <div
                          className={cn(
                            "font-mono text-xs font-bold tabular-nums",
                            cell.warn ? "text-amber-300" : "text-white/85",
                          )}
                        >
                          {cell.v}
                        </div>
                      </div>
                    ))}
                  </div>
                  )}

                  {/* CHANGED (Round 70): the slug path and the "ready to sell" filler line were
                      noise on every card — only a real blocker (no items) still shows. */}
                  {!ready && (
                    <p className="mt-2.5 flex items-center gap-1.5 text-[10px] leading-4 text-amber-300/80">
                      <PackagePlus className="h-3 w-3" />
                      {th ? "ยังไม่มีไอเทม — เปิดขายไม่ได้" : "No items yet — cannot go on sale"}
                    </p>
                  )}

                  {/* CHANGED (Round 72): a box now ends with the same two actions every game on the
                      admin index has — its own settings, and a jump to the player page. */}
                  <div className="mt-3 flex items-center gap-2">
                    <Link
                      href={`/admin/games/lootbox/${box.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/75 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      {th ? "ตั้งค่า" : "Settings"} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/games/lootbox/${box.slug}`}
                      aria-label={th ? "เปิดหน้าเกม" : "Open game page"}
                      className="inline-flex items-center justify-center rounded-[10px] border border-white/12 px-2.5 py-2 text-white/55 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
