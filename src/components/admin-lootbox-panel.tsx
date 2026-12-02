"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CreateBoxModal } from "@/components/admin-create-box-modal";
import { useConfirm } from "@/components/confirm";
import { Gem, PackagePlus, Plus, Save, Trash2 } from "lucide-react";
import { ImageUpload } from "@/components/image-upload";
import { useToast } from "@/components/providers";
import { Button, Card, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { RARITY_ORDER, rarityInfo } from "@/lib/loot-rarity";
import type { LootBox, LootItem } from "@/components/lootbox-game";
import { supabase } from "@/lib/supabase";
import { cn, fmt } from "@/lib/utils";

/**
 * Admin → Loot boxes manager (Round 64). Everything about a box is editable
 * here: name, slug, price, cover, description, on/off, and the full item pool
 * (name, image, rarity, draw weight, payout value). Chances and the expected
 * return are computed live from the weights, so a box can be priced with its
 * real RTP on screen before it goes on sale. Writes go straight to
 * tcg_loot_boxes / tcg_loot_items — RLS only lets admins touch them.
 */

type BoxDraft = Omit<LootBox, "price_points"> & { price_points: string };
type ItemDraft = Omit<LootItem, "weight" | "value_points" | "sort_order"> & {
  weight: string;
  value_points: string;
  sort_order: string;
};

const toBoxDraft = (b: LootBox): BoxDraft => ({ ...b, price_points: String(b.price_points) });
const toItemDraft = (i: LootItem): ItemDraft => ({
  ...i,
  weight: String(i.weight),
  value_points: String(i.value_points),
  sort_order: String(i.sort_order),
});

export function AdminLootboxPanel() {
  const confirm = useConfirm();
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();

  const [boxes, setBoxes] = useState<LootBox[]>([]);
  const searchParams = useSearchParams();
  const wantedBox = searchParams.get("box");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [boxDraft, setBoxDraft] = useState<BoxDraft | null>(null);
  const [items, setItems] = useState<LootItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState({ name: "", rarity: "common", weight: "100", value_points: "0", image_url: "" });

  const loadBoxes = useCallback(async () => {
    const { data, error } = await supabase
      .from("tcg_loot_boxes")
      .select("id,slug,name,image_url,description,price_points,is_active,sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) {
      push(error.message, "error");
      return;
    }
    const list = (data as LootBox[] | null) ?? [];
    setBoxes(list);
    setSelectedId((cur) => {
      if (cur && list.some((b) => b.id === cur)) return cur;
      if (wantedBox && list.some((b) => b.id === wantedBox)) return wantedBox;
      return list[0]?.id ?? null;
    });
  }, [push, wantedBox]);

  useEffect(() => {
    void Promise.resolve().then(() => loadBoxes());
  }, [loadBoxes]);

  const loadItems = useCallback(
    async (boxId: string) => {
      const { data, error } = await supabase
        .from("tcg_loot_items")
        .select("id,box_id,name,image_url,rarity,weight,value_points,sort_order")
        .eq("box_id", boxId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) {
        push(error.message, "error");
        return;
      }
      const list = (data as LootItem[] | null) ?? [];
      setItems(list);
      setDrafts(Object.fromEntries(list.map((i) => [i.id, toItemDraft(i)])));
    },
    [push],
  );

  useEffect(() => {
    void Promise.resolve().then(() => {
      const box = boxes.find((b) => b.id === selectedId) ?? null;
      setBoxDraft(box ? toBoxDraft(box) : null);
      if (box) void loadItems(box.id);
      else {
        setItems([]);
        setDrafts({});
      }
    });
  }, [boxes, selectedId, loadItems]);

  const stats = useMemo(() => {
    const list = Object.values(drafts);
    const totalWeight = list.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
    const ev = totalWeight > 0 ? list.reduce((sum, i) => sum + (Number(i.weight) || 0) * (Number(i.value_points) || 0), 0) / totalWeight : 0;
    const price = Number(boxDraft?.price_points) || 0;
    return { count: list.length, totalWeight, ev, rtp: price > 0 ? (ev / price) * 100 : 0 };
  }, [drafts, boxDraft?.price_points]);

  // ── box actions ─────────────────────────────────────────────────────────
  const createBox = () => setCreateOpen(true);

  const saveBox = async () => {
    if (!boxDraft) return;
    const slug = boxDraft.slug.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      push(th ? "slug ต้องเป็นตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข หรือ - เท่านั้น" : "Slug must be lowercase letters, numbers or -", "error");
      return;
    }
    if (!boxDraft.name.trim()) {
      push(th ? "ต้องใส่ชื่อกล่อง" : "The box needs a name", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("tcg_loot_boxes")
      .update({
        slug,
        name: boxDraft.name.trim(),
        image_url: boxDraft.image_url.trim(),
        description: boxDraft.description,
        price_points: Math.max(0, Math.floor(Number(boxDraft.price_points) || 0)),
        is_active: boxDraft.is_active,
        sort_order: Math.floor(Number(boxDraft.sort_order) || 0),
        updated_at: new Date().toISOString(),
      })
      .eq("id", boxDraft.id);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "บันทึกกล่องแล้ว" : "Box saved", "success");
    void loadBoxes();
  };

  const deleteBox = async () => {
    if (!boxDraft) return;
    const ok = await confirm({
      title: th ? `ลบกล่อง "${boxDraft.name}"?` : `Delete box "${boxDraft.name}"?`,
      body: th ? "ไอเทมทั้งหมดในกล่องจะถูกลบไปด้วย การลบนี้ย้อนกลับไม่ได้" : "All items in this box will be deleted too. This cannot be undone.",
      confirmText: th ? "ลบกล่อง" : "Delete box",
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    const { error } = await supabase.from("tcg_loot_boxes").delete().eq("id", boxDraft.id);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "ลบกล่องแล้ว" : "Box deleted", "success");
    setSelectedId(null);
    void loadBoxes();
  };

  // ── item actions ────────────────────────────────────────────────────────
  const saveItem = async (draft: ItemDraft) => {
    const weight = Math.floor(Number(draft.weight) || 0);
    if (!draft.name.trim() || weight <= 0) {
      push(th ? "ไอเทมต้องมีชื่อและน้ำหนักมากกว่า 0" : "Items need a name and a weight above 0", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("tcg_loot_items")
      .update({
        name: draft.name.trim(),
        image_url: draft.image_url.trim(),
        rarity: draft.rarity.trim().toLowerCase() || "common",
        weight,
        value_points: Math.max(0, Math.floor(Number(draft.value_points) || 0)),
        sort_order: Math.floor(Number(draft.sort_order) || 0),
      })
      .eq("id", draft.id);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "บันทึกไอเทมแล้ว" : "Item saved", "success");
    if (selectedId) void loadItems(selectedId);
  };

  const addItem = async () => {
    if (!selectedId) return;
    const weight = Math.floor(Number(newItem.weight) || 0);
    if (!newItem.name.trim() || weight <= 0) {
      push(th ? "ไอเทมต้องมีชื่อและน้ำหนักมากกว่า 0" : "Items need a name and a weight above 0", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("tcg_loot_items").insert({
      box_id: selectedId,
      name: newItem.name.trim(),
      image_url: newItem.image_url.trim(),
      rarity: newItem.rarity,
      weight,
      value_points: Math.max(0, Math.floor(Number(newItem.value_points) || 0)),
      sort_order: items.length,
    });
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    setNewItem({ name: "", rarity: "common", weight: "100", value_points: "0", image_url: "" });
    push(th ? "เพิ่มไอเทมแล้ว" : "Item added", "success");
    void loadItems(selectedId);
  };

  const deleteItem = async (item: LootItem) => {
    const ok = await confirm({
      title: th ? `ลบไอเทม "${item.name}"?` : `Delete item "${item.name}"?`,
      body: th ? "ไอเทมจะหายจากกล่องทันที การลบนี้ย้อนกลับไม่ได้" : "The item leaves the box immediately. This cannot be undone.",
      confirmText: th ? "ลบไอเทม" : "Delete item",
      tone: "danger",
    });
    if (!ok) return;
    const { error } = await supabase.from("tcg_loot_items").delete().eq("id", item.id);
    if (error) {
      push(error.message, "error");
      return;
    }
    if (selectedId) void loadItems(selectedId);
  };

  const label = "text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40";
  const dirty = (d: ItemDraft) => {
    const orig = items.find((i) => i.id === d.id);
    return orig ? JSON.stringify(toItemDraft(orig)) !== JSON.stringify(d) : false;
  };

  return (
    <Card className="mt-5 p-4">
      <div className="flex items-center gap-2">
        <Gem className="h-4 w-4 text-violet-300" />
        <h2 className="font-display text-base font-extrabold">{th ? "จัดการกล่องสุ่ม" : "Loot box manager"}</h2>
      </div>
      <p className="mt-1 text-xs leading-5 text-white/40">
        {th
          ? "สร้างกล่อง ตั้งราคา ใส่ไอเทม กำหนดระดับความหายาก น้ำหนักการสุ่ม และมูลค่าพอยต์ที่ผู้เล่นได้รับ — โอกาสและ RTP คำนวณสดจากน้ำหนัก"
          : "Create boxes, set the price, and stock them with items — rarity, draw weight and point value. Odds and RTP are computed live from the weights."}
      </p>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* box list */}
        <div className="flex flex-col gap-2">
          {boxes.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedId(b.id)}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                b.id === selectedId ? "border-violet/60 bg-violet/[0.10]" : "border-white/[0.08] bg-black/20 hover:border-white/25",
              )}
            >
              <span className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/40">
                {b.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.image_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Gem className="h-4 w-4 text-white/30" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-white/85">{b.name}</span>
                <span className="block font-mono text-[10px] tabular-nums text-gold">{fmt(Number(b.price_points))} pts</span>
              </span>
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", b.is_active ? "bg-emerald-400" : "bg-red-400/70")} />
            </button>
          ))}
          <Button onClick={createBox} disabled={saving} className="w-full">
            <PackagePlus className="mr-1.5 h-4 w-4" /> {th ? "สร้างกล่องใหม่" : "New box"}
          </Button>
          <CreateBoxModal
            open={createOpen}
            onClose={() => setCreateOpen(false)}
            onCreated={(box) => {
              setCreateOpen(false);
              setSelectedId(box.id);
              void loadBoxes();
            }}
          />
        </div>

        {/* editor */}
        {boxDraft ? (
          <div className="min-w-0">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className={label}>{th ? "ชื่อกล่อง" : "Box name"}</div>
                <Input className="mt-1" value={boxDraft.name} onChange={(e) => setBoxDraft({ ...boxDraft, name: e.target.value })} />
              </div>
              <div>
                <div className={label}>Slug (URL)</div>
                <Input className="mt-1 font-mono" value={boxDraft.slug} onChange={(e) => setBoxDraft({ ...boxDraft, slug: e.target.value })} />
              </div>
              <div>
                <div className={label}>{th ? "ราคาเปิด (พอยต์)" : "Open price (points)"}</div>
                <Input className="mt-1" inputMode="numeric" value={boxDraft.price_points} onChange={(e) => setBoxDraft({ ...boxDraft, price_points: e.target.value.replace(/[^0-9]/g, "") })} />
              </div>
              <div>
                <div className={label}>{th ? "ลำดับแสดงผล" : "Sort order"}</div>
                <Input className="mt-1" inputMode="numeric" value={String(boxDraft.sort_order)} onChange={(e) => setBoxDraft({ ...boxDraft, sort_order: Number(e.target.value.replace(/[^0-9-]/g, "")) || 0 })} />
              </div>
            </div>
            <div className="mt-3">
              <div className={label}>{th ? "คำอธิบาย" : "Description"}</div>
              <Input className="mt-1" value={boxDraft.description} onChange={(e) => setBoxDraft({ ...boxDraft, description: e.target.value })} />
            </div>
            <div className="mt-3">
              <div className={label}>{th ? "ภาพปกกล่อง" : "Cover image"}</div>
              <div className="mt-1">
                <ImageUpload value={boxDraft.image_url} onChange={(url) => setBoxDraft({ ...boxDraft, image_url: url })} folder="lootbox/covers" previewClass="h-16 w-28" />
              </div>
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-white/70">
              <input
                type="checkbox"
                checked={boxDraft.is_active}
                onChange={(e) => setBoxDraft({ ...boxDraft, is_active: e.target.checked })}
                className="h-4 w-4 accent-[#7c5cff]"
              />
              {th ? "เปิดขายกล่องนี้" : "On sale"}
            </label>

            {/* live economics */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { k: th ? "ไอเทม" : "Items", v: String(stats.count) },
                { k: th ? "น้ำหนักรวม" : "Total weight", v: fmt(stats.totalWeight) },
                { k: th ? "มูลค่าเฉลี่ย/ครั้ง" : "Expected value", v: fmt(Math.round(stats.ev)) },
                { k: "RTP", v: `${stats.rtp.toFixed(1)}%`, danger: stats.rtp > 100 },
              ].map((s) => (
                <div key={s.k} className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 text-center">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-white/35">{s.k}</div>
                  <div className={cn("mt-0.5 font-mono text-sm font-bold tabular-nums", s.danger ? "text-red-300" : "text-white")}>{s.v}</div>
                </div>
              ))}
            </div>
            {stats.rtp > 100 && (
              <p className="mt-2 text-xs text-red-300/85">
                {th ? "⚠ RTP เกิน 100% — กล่องนี้จ่ายคืนมากกว่าราคาเปิด ผู้เล่นได้กำไรเฉลี่ย" : "⚠ RTP over 100% — this box pays back more than its price on average."}
              </p>
            )}

            <div className="mt-3 flex gap-2">
              <Button onClick={saveBox} disabled={saving}>
                <Save className="mr-1.5 h-4 w-4" /> {th ? "บันทึกกล่อง" : "Save box"}
              </Button>
              <button
                type="button"
                onClick={deleteBox}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-red-400/30 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-500/10 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> {th ? "ลบกล่อง" : "Delete box"}
              </button>
            </div>

            {/* items */}
            <h3 className="mt-6 font-display text-sm font-extrabold">
              {th ? "ไอเทมในกล่อง" : "Items"} <span className="text-white/30">({items.length})</span>
            </h3>
            <div className="mt-2 flex flex-col gap-2">
              {items.map((item) => {
                const d = drafts[item.id];
                if (!d) return null;
                const info = rarityInfo(d.rarity);
                const chance = stats.totalWeight > 0 ? ((Number(d.weight) || 0) / stats.totalWeight) * 100 : 0;
                return (
                  <div key={item.id} className="rounded-xl border border-white/[0.08] bg-black/20 p-2.5" style={{ borderLeft: `3px solid ${info.color}` }}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black/40">
                        {d.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={d.image_url} alt="" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <Gem className="h-5 w-5 text-white/30" />
                        )}
                      </span>
                      <Input className="h-9 min-w-[7rem] flex-1" value={d.name} onChange={(e) => setDrafts({ ...drafts, [item.id]: { ...d, name: e.target.value } })} placeholder={th ? "ชื่อไอเทม" : "Item name"} />
                      <select
                        value={RARITY_ORDER.includes(d.rarity) ? d.rarity : "common"}
                        onChange={(e) => setDrafts({ ...drafts, [item.id]: { ...d, rarity: e.target.value } })}
                        className="h-9 rounded-lg border border-white/12 bg-black/30 px-2 text-xs font-semibold outline-none"
                        style={{ color: info.color }}
                      >
                        {RARITY_ORDER.map((code) => (
                          <option key={code} value={code}>
                            {rarityInfo(code).label[th ? 0 : 1]}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1 text-[10px] text-white/40">
                        {th ? "น้ำหนัก" : "Weight"}
                        <Input className="h-9 w-[4.5rem]" inputMode="numeric" value={d.weight} onChange={(e) => setDrafts({ ...drafts, [item.id]: { ...d, weight: e.target.value.replace(/[^0-9]/g, "") } })} />
                      </label>
                      <label className="flex items-center gap-1 text-[10px] text-white/40">
                        {th ? "มูลค่า" : "Value"}
                        <Input className="h-9 w-[5.5rem]" inputMode="numeric" value={d.value_points} onChange={(e) => setDrafts({ ...drafts, [item.id]: { ...d, value_points: e.target.value.replace(/[^0-9]/g, "") } })} />
                      </label>
                      <span className="w-14 text-right font-mono text-[11px] tabular-nums text-white/45">{chance.toFixed(2)}%</span>
                      <button
                        type="button"
                        onClick={() => void saveItem(d)}
                        disabled={saving || !dirty(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-violet/40 bg-violet/15 px-2.5 py-2 text-[11px] font-semibold text-violet-100 transition hover:bg-violet/25 disabled:opacity-30"
                      >
                        <Save className="h-3 w-3" /> {th ? "บันทึก" : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteItem(item)}
                        className="inline-flex rounded-lg border border-red-400/25 p-2 text-red-300/80 transition hover:bg-red-500/10"
                        aria-label={th ? "ลบไอเทม" : "Delete item"}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2">
                      <ImageUpload value={d.image_url} onChange={(url) => setDrafts({ ...drafts, [item.id]: { ...d, image_url: url } })} folder="lootbox/items" previewClass="h-10 w-10" rounded="rounded-lg" />
                    </div>
                  </div>
                );
              })}
              {items.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/[0.09] px-3 py-5 text-center text-xs text-white/40">
                  {th ? "ยังไม่มีไอเทม — เพิ่มชิ้นแรกด้านล่าง (กล่องที่ไม่มีไอเทมจะเปิดไม่ได้)" : "No items yet — add the first one below (an empty box cannot be opened)"}
                </p>
              )}
            </div>

            {/* add item */}
            <div className="mt-3 rounded-xl border border-dashed border-violet/30 bg-violet/[0.04] p-2.5">
              <div className="mb-2 text-[11px] font-bold text-violet-200">{th ? "เพิ่มไอเทมใหม่" : "Add item"}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Input className="h-9 min-w-[7rem] flex-1" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} placeholder={th ? "ชื่อไอเทม" : "Item name"} />
                <select
                  value={newItem.rarity}
                  onChange={(e) => setNewItem({ ...newItem, rarity: e.target.value })}
                  className="h-9 rounded-lg border border-white/12 bg-black/30 px-2 text-xs font-semibold text-white/80 outline-none"
                >
                  {RARITY_ORDER.map((code) => (
                    <option key={code} value={code}>
                      {rarityInfo(code).label[th ? 0 : 1]}
                    </option>
                  ))}
                </select>
                <Input className="h-9 w-[4.5rem]" inputMode="numeric" value={newItem.weight} onChange={(e) => setNewItem({ ...newItem, weight: e.target.value.replace(/[^0-9]/g, "") })} placeholder={th ? "น้ำหนัก" : "Weight"} />
                <Input className="h-9 w-[5.5rem]" inputMode="numeric" value={newItem.value_points} onChange={(e) => setNewItem({ ...newItem, value_points: e.target.value.replace(/[^0-9]/g, "") })} placeholder={th ? "มูลค่า" : "Value"} />
                <button
                  type="button"
                  onClick={() => void addItem()}
                  disabled={saving}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet px-3 py-2 text-[11px] font-bold text-white transition hover:brightness-110 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> {th ? "เพิ่ม" : "Add"}
                </button>
              </div>
              <div className="mt-2">
                <ImageUpload value={newItem.image_url} onChange={(url) => setNewItem({ ...newItem, image_url: url })} folder="lootbox/items" previewClass="h-10 w-10" rounded="rounded-lg" />
              </div>
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-white/40">
            {th ? "เลือกกล่องทางซ้าย หรือสร้างกล่องใหม่" : "Pick a box on the left, or create a new one"}
          </p>
        )}
      </div>
    </Card>
  );
}
