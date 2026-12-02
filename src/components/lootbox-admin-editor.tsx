"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ExternalLink, Gem, ImagePlus, PackagePlus, Plus, Save, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/confirm";
import { ImageUpload } from "@/components/image-upload";
import { useToast } from "@/components/providers";
import { Button, Card, Input, Select, Skeleton } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { RARITY_ORDER, rarityInfo } from "@/lib/loot-rarity";
import { lootStats, type LootBox, type LootItem } from "@/lib/lootbox-types";
import { supabase } from "@/lib/supabase";
import { cn, fmt } from "@/lib/utils";

/**
 * Admin → loot box create + edit pages.
 *
 * The old screen stacked a box list, a box form, an item editor and a "new box"
 * popup on one page, which is why the create button appeared twice. Now:
 *
 *   /admin/games/lootbox          → read-only list (one card per box)
 *   /admin/games/lootbox/new      → this file's `LootboxCreate`
 *   /admin/games/lootbox/[boxId]  → this file's `LootboxEditor`
 *
 * Typography inside the editor is deliberately one tone (white/muted): the only
 * coloured text is the rarity badge, so an item's tier is the thing that carries
 * colour instead of every field label.
 */

const LABEL = "text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40";
const FIELD_HINT = "mt-1 text-[10px] leading-4 text-white/35";

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function suggestSlug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type BoxDraft = {
  name: string;
  /** Round 76: the Thai name is a separate column, so the site can switch language on a box. */
  name_th: string;
  slug: string;
  price_points: string;
  description: string;
  image_url: string;
  sort_order: string;
  is_active: boolean;
};

const emptyDraft = (): BoxDraft => ({
  name: "",
  name_th: "",
  slug: "",
  price_points: "250",
  description: "",
  image_url: "",
  sort_order: "0",
  is_active: false,
});

function BoxFields({
  draft,
  onChange,
  th,
  slugTouched,
  onSlugTouched,
}: {
  draft: BoxDraft;
  onChange: (patch: Partial<BoxDraft>) => void;
  th: boolean;
  slugTouched?: boolean;
  onSlugTouched?: () => void;
}) {
  return (
    <div className="grid gap-3">
      <div>
        <label className={LABEL} htmlFor="box-name">
          {th ? "ชื่ออังกฤษ" : "English name"}
        </label>
        <Input
          id="box-name"
          className="mt-1"
          value={draft.name}
          onChange={(event) => {
            const name = event.target.value;
            onChange(slugTouched === false ? { name, slug: suggestSlug(name) } : { name });
          }}
          placeholder={th ? "เช่น Crystal Cavern, Samurai Case…" : "e.g. Crystal Cavern, Samurai Case…"}
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="box-name-th">
          {th ? "ชื่อไทย" : "Thai name"}
        </label>
        <Input
          id="box-name-th"
          className="mt-1"
          value={draft.name_th}
          onChange={(event) => onChange({ name_th: event.target.value })}
          placeholder="เช่น ถ้ำคริสตัล, ซุ้มซามูไร…"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="box-slug">
            Slug (URL)
          </label>
          <Input
            id="box-slug"
            className="mt-1 font-mono"
            value={draft.slug}
            onChange={(event) => {
              onSlugTouched?.();
              onChange({ slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") });
            }}
            placeholder="gem-vault"
          />
          <p className={FIELD_HINT}>/games/lootbox/{draft.slug || "…"}</p>
        </div>
        <div>
          <label className={LABEL} htmlFor="box-price">
            {th ? "ราคาเปิด (พอยต์)" : "Open price (points)"}
          </label>
          <Input
            id="box-price"
            className="mt-1 font-mono tabular-nums"
            inputMode="numeric"
            value={draft.price_points}
            onChange={(event) => onChange({ price_points: event.target.value.replace(/[^0-9]/g, "") })}
          />
          <p className={FIELD_HINT}>{th ? "ผู้เล่นจ่ายกี่พอยต์ต่อการเปิด 1 ครั้ง" : "Points a player pays per open"}</p>
        </div>
      </div>

      <div>
        <label className={LABEL} htmlFor="box-desc">
          {th ? "คำอธิบาย" : "Description"}
        </label>
        <Input
          id="box-desc"
          className="mt-1"
          value={draft.description}
          onChange={(event) => onChange({ description: event.target.value })}
          placeholder={th ? "ข้อความสั้น ๆ ที่แสดงใต้ชื่อกล่อง" : "Short line shown under the box name"}
        />
      </div>

      <div>
        <div className={LABEL}>{th ? "ภาพปกกล่อง" : "Cover image"}</div>
        <div className="mt-1.5">
          <ImageUpload
            value={draft.image_url}
            onChange={(url) => onChange({ image_url: url })}
            folder="lootbox/covers"
            previewClass="h-16 w-28"
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Create
// ─────────────────────────────────────────────────────────────────────────────

export function LootboxCreate() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();
  const router = useRouter();
  const [draft, setDraft] = useState<BoxDraft>(emptyDraft);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const name = draft.name.trim();
    if (!name) {
      push(th ? "ต้องใส่ชื่อกล่อง" : "The box needs a name", "error");
      return;
    }
    const slug = (draft.slug.trim() || suggestSlug(name) || `box-${Date.now().toString(36)}`).toLowerCase();
    if (!SLUG_RE.test(slug)) {
      push(th ? "slug ต้องเป็นตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข หรือ - เท่านั้น" : "Slug must be lowercase letters, numbers or -", "error");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase
      .from("tcg_loot_boxes")
      .insert({
        slug,
        name,
        name_th: draft.name_th.trim(),
        name_en: name,
        image_url: draft.image_url.trim(),
        description: draft.description.trim(),
        price_points: Math.max(0, Math.floor(Number(draft.price_points) || 0)),
        sort_order: Math.floor(Number(draft.sort_order) || 0),
        // CHANGED: a new box always starts off sale — it has no items yet.
        is_active: false,
      })
      .select("id")
      .single();
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    // CHANGED: without an id we would land on /admin/games/lootbox/undefined, so say so instead.
    const id = (data as { id?: string } | null)?.id;
    if (!id) {
      push(th ? "สร้างกล่องแล้วแต่ไม่ได้รับรหัสกลับมา — เปิดหน้ากล่องทั้งหมดเพื่อตรวจสอบ" : "The box was created but no id came back — open the box list to check.", "error");
      router.replace("/admin/games/lootbox");
      return;
    }
    push(th ? `สร้างกล่อง "${name}" แล้ว — ใส่ไอเทมแล้วค่อยเปิดขาย` : `Box "${name}" created — stock it, then put it on sale`, "success");
    router.replace(`/admin/games/lootbox/${id}`);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/admin/games/lootbox" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/50 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กล่องทั้งหมด" : "All boxes"}
      </Link>

      <div className="mt-3 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-violet/35 bg-violet/12 text-violet-200">
          <PackagePlus className="h-5 w-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-extrabold">{th ? "สร้างกล่องสุ่มใหม่" : "New loot box"}</h1>
          <p className="text-sm text-white/45">
            {th ? "ตั้งชื่อ ราคา และภาพปกก่อน — สร้างเสร็จจะพาไปหน้าใส่ไอเทมทันที" : "Name it, price it, add a cover — you land in the item editor next."}
          </p>
        </div>
      </div>

      <Card className="mt-5 p-4 sm:p-5">
        <BoxFields
          draft={draft}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          th={th}
          slugTouched={slugTouched}
          onSlugTouched={() => setSlugTouched(true)}
        />

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-[11px] leading-5 text-white/50">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300/80" />
          {th
            ? "กล่องใหม่เริ่มแบบปิดขายเสมอ เปิดขายได้หลังใส่ไอเทมอย่างน้อย 1 ชิ้น"
            : "A new box always starts off sale. Switch it on once it has at least one item."}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button onClick={submit} disabled={saving} className="sm:w-auto">
            <PackagePlus className="mr-1.5 h-4 w-4" />
            {saving ? (th ? "กำลังสร้าง…" : "Creating…") : th ? "สร้างแล้วไปใส่ไอเทม" : "Create and add items"}
          </Button>
          <Link
            href="/admin/games/lootbox"
            className="inline-flex items-center justify-center rounded-[10px] border border-white/12 px-4 py-2 text-sm font-semibold text-white/65 transition hover:bg-white/[0.06] hover:text-white"
          >
            {th ? "ยกเลิก" : "Cancel"}
          </Link>
        </div>
      </Card>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Edit one box
// ─────────────────────────────────────────────────────────────────────────────

type ItemDraft = {
  name: string;
  rarity: string;
  weight: string;
  value_points: string;
  image_url: string;
};

const toItemDraft = (item: LootItem): ItemDraft => ({
  name: item.name,
  rarity: item.rarity,
  weight: String(item.weight),
  value_points: String(item.value_points),
  image_url: item.image_url,
});

const emptyItem = (): ItemDraft => ({ name: "", rarity: "common", weight: "100", value_points: "0", image_url: "" });

export function LootboxEditor({ boxId }: { boxId: string }) {
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();
  const confirm = useConfirm();
  const router = useRouter();

  const [box, setBox] = useState<LootBox | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<BoxDraft>(emptyDraft);
  const [slugTouched, setSlugTouched] = useState(true);
  const [items, setItems] = useState<LootItem[]>([]);
  const [itemDrafts, setItemDrafts] = useState<Record<string, ItemDraft>>({});
  const [newItem, setNewItem] = useState<ItemDraft>(emptyItem);
  const [saving, setSaving] = useState(false);

  const loadBox = useCallback(async () => {
    const { data, error } = await supabase
      .from("tcg_loot_boxes")
      .select("id,slug,name,name_th,name_en,image_url,description,price_points,is_active,sort_order")
      .eq("id", boxId)
      .maybeSingle();
    if (error) {
      push(error.message, "error");
      setMissing(true);
      return;
    }
    const row = data as LootBox | null;
    if (!row) {
      setMissing(true);
      return;
    }
    setBox(row);
    setDraft({
      name: row.name_en?.trim() || row.name,
      name_th: row.name_th ?? "",
      slug: row.slug,
      price_points: String(row.price_points),
      description: row.description ?? "",
      image_url: row.image_url ?? "",
      sort_order: String(row.sort_order ?? 0),
      is_active: Boolean(row.is_active),
    });
  }, [boxId, push]);

  const loadItems = useCallback(async () => {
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
    setItemDrafts(Object.fromEntries(list.map((item) => [item.id, toItemDraft(item)])));
  }, [boxId, push]);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      await loadBox();
      await loadItems();
    });
  }, [loadBox, loadItems]);

  const stats = useMemo(() => {
    const list = Object.values(itemDrafts).map((item) => ({
      weight: Number(item.weight) || 0,
      value_points: Number(item.value_points) || 0,
    }));
    return lootStats(list, Number(draft.price_points));
  }, [itemDrafts, draft.price_points]);

  const saveBox = async () => {
    const name = draft.name.trim();
    const slug = draft.slug.trim().toLowerCase();
    if (!name) {
      push(th ? "ต้องใส่ชื่อกล่อง" : "The box needs a name", "error");
      return;
    }
    if (!SLUG_RE.test(slug)) {
      push(th ? "slug ต้องเป็นตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข หรือ - เท่านั้น" : "Slug must be lowercase letters, numbers or -", "error");
      return;
    }
    if (draft.is_active && items.length === 0) {
      push(th ? "เปิดขายไม่ได้ — กล่องยังไม่มีไอเทม" : "Cannot go on sale — the box has no items yet", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("tcg_loot_boxes")
      .update({
        slug,
        name,
        name_th: draft.name_th.trim(),
        name_en: name,
        image_url: draft.image_url.trim(),
        description: draft.description.trim(),
        price_points: Math.max(0, Math.floor(Number(draft.price_points) || 0)),
        sort_order: Math.floor(Number(draft.sort_order) || 0),
        is_active: draft.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq("id", boxId);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "บันทึกกล่องแล้ว" : "Box saved", "success");
    void loadBox();
  };

  const deleteBox = async () => {
    const ok = await confirm({
      title: th ? `ลบกล่อง "${draft.name}"?` : `Delete box "${draft.name}"?`,
      body: th ? "ไอเทมทั้งหมดในกล่องจะถูกลบไปด้วย การลบนี้ย้อนกลับไม่ได้" : "All items in this box will be deleted too. This cannot be undone.",
      confirmText: th ? "ลบกล่อง" : "Delete box",
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    const { error } = await supabase.from("tcg_loot_boxes").delete().eq("id", boxId);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "ลบกล่องแล้ว" : "Box deleted", "success");
    router.replace("/admin/games/lootbox");
  };

  const toggleSale = (next: boolean) => {
    if (next && items.length === 0) {
      push(th ? "ใส่ไอเทมอย่างน้อย 1 ชิ้นก่อนเปิดขาย" : "Add at least one item before going on sale", "error");
      return;
    }
    setDraft((current) => ({ ...current, is_active: next }));
  };

  const saveItem = async (itemId: string) => {
    const item = itemDrafts[itemId];
    if (!item) return;
    const weight = Math.floor(Number(item.weight) || 0);
    if (!item.name.trim() || weight <= 0) {
      push(th ? "ไอเทมต้องมีชื่อและน้ำหนักมากกว่า 0" : "Items need a name and a weight above 0", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("tcg_loot_items")
      .update({
        name: item.name.trim(),
        image_url: item.image_url.trim(),
        rarity: item.rarity.trim().toLowerCase() || "common",
        weight,
        value_points: Math.max(0, Math.floor(Number(item.value_points) || 0)),
      })
      .eq("id", itemId);
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "บันทึกไอเทมแล้ว" : "Item saved", "success");
    void loadItems();
  };

  const addItem = async () => {
    const weight = Math.floor(Number(newItem.weight) || 0);
    if (!newItem.name.trim() || weight <= 0) {
      push(th ? "ไอเทมต้องมีชื่อและน้ำหนักมากกว่า 0" : "Items need a name and a weight above 0", "error");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("tcg_loot_items").insert({
      box_id: boxId,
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
    setNewItem(emptyItem());
    push(th ? "เพิ่มไอเทมแล้ว" : "Item added", "success");
    void loadItems();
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
    void loadItems();
  };

  const dirtyItem = (itemId: string) => {
    const original = items.find((row) => row.id === itemId);
    const draftItem = itemDrafts[itemId];
    if (!original || !draftItem) return false;
    return JSON.stringify(toItemDraft(original)) !== JSON.stringify(draftItem);
  };

  if (missing) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <Gem className="mx-auto h-8 w-8 text-white/25" />
        <h1 className="mt-3 font-display text-lg font-bold">{th ? "ไม่พบกล่องนี้" : "Box not found"}</h1>
        <Link href="/admin/games/lootbox" className="mt-4 inline-block text-sm text-violet-300 underline">
          {th ? "กลับไปหน้ากล่องทั้งหมด" : "Back to all boxes"}
        </Link>
      </div>
    );
  }

  if (!box) {
    return (
      <div className="mx-auto max-w-5xl">
        <Skeleton className="h-8 w-52" />
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/admin/games/lootbox" className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/50 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กล่องทั้งหมด" : "All boxes"}
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black/40">
            {draft.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.image_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <Gem className="h-5 w-5 text-white/30" />
            )}
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-extrabold">{(th ? draft.name_th : draft.name) || draft.name || draft.name_th || (th ? "กล่องไม่มีชื่อ" : "Untitled box")}</h1>
            <div className="mt-1 flex items-center gap-2 text-[11px] text-white/40">
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-bold", draft.is_active ? "bg-emerald-500/15 text-emerald-300" : "bg-white/[0.06] text-white/55")}>
                <span className={cn("h-1.5 w-1.5 rounded-full", draft.is_active ? "bg-emerald-400" : "bg-white/40")} />
                {draft.is_active ? (th ? "เปิดขาย" : "On sale") : th ? "ปิดขาย" : "Off sale"}
              </span>
              <span className="truncate font-mono">/games/lootbox/{draft.slug || "…"}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/games/lootbox/${box.slug}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/65 transition hover:bg-white/[0.06] hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> {th ? "เปิดหน้าเกม" : "Open game"}
          </Link>
        </div>
      </div>

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        {/* box settings */}
        <Card className="p-4 lg:sticky lg:top-20">
          <h2 className="font-display text-sm font-extrabold">{th ? "ตั้งค่ากล่อง" : "Box settings"}</h2>
          <p className="mt-0.5 text-[11px] leading-4 text-white/40">
            {th ? "ชื่อ ราคา และภาพปกที่ผู้เล่นเห็นในหน้ากล่อง" : "The name, price and cover players see on the box."}
          </p>

          <div className="mt-3">
            <BoxFields
              draft={draft}
              onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
              th={th}
              slugTouched={slugTouched}
              onSlugTouched={() => setSlugTouched(true)}
            />
          </div>

          <div className="mt-3">
            <label className={LABEL} htmlFor="box-sort">
              {th ? "ลำดับแสดงผล" : "Sort order"}
            </label>
            <Input
              id="box-sort"
              className="mt-1 w-28 font-mono tabular-nums"
              inputMode="numeric"
              value={draft.sort_order}
              onChange={(event) => setDraft((current) => ({ ...current, sort_order: event.target.value.replace(/[^0-9-]/g, "") }))}
            />
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={draft.is_active}
            onClick={() => toggleSale(!draft.is_active)}
            className={cn(
              "mt-4 flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition",
              draft.is_active ? "border-emerald-400/35 bg-emerald-500/[0.08]" : "border-white/10 bg-white/[0.02]",
            )}
          >
            <span className="min-w-0">
              <span className="block text-xs font-bold text-white/85">{th ? "เปิดขายกล่องนี้" : "On sale"}</span>
              <span className="mt-0.5 block text-[10px] leading-4 text-white/40">
                {items.length === 0
                  ? th ? "ต้องมีไอเทมก่อน" : "Needs at least one item"
                  : th ? "ผู้เล่นเห็นและเปิดกล่องนี้ได้" : "Players can see and open this box"}
              </span>
            </span>
            <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", draft.is_active ? "bg-emerald-500" : "bg-white/15")}>
              <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", draft.is_active ? "left-[1.375rem]" : "left-0.5")} />
            </span>
          </button>

          <div className="mt-4 flex flex-col gap-2">
            <Button onClick={saveBox} disabled={saving} className="w-full">
              <Save className="mr-1.5 h-4 w-4" /> {saving ? (th ? "กำลังบันทึก…" : "Saving…") : th ? "บันทึกกล่อง" : "Save box"}
            </Button>
            <button
              type="button"
              onClick={deleteBox}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-red-400/25 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-500/10 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> {th ? "ลบกล่องนี้" : "Delete box"}
            </button>
          </div>
        </Card>

        {/* items */}
        <div className="min-w-0">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-extrabold">
                  {th ? "ไอเทมในกล่อง" : "Items"} <span className="text-white/30">({stats.count})</span>
                </h2>
                <p className="mt-0.5 text-[11px] leading-4 text-white/40">
                  {th ? "โอกาสคำนวณสดจากน้ำหนัก · สีแสดงเฉพาะระดับความหายาก" : "Chances are computed live from the weights · colour marks the rarity only"}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { k: th ? "น้ำหนักรวม" : "Weight", v: fmt(stats.totalWeight) },
                  { k: th ? "EV" : "EV", v: fmt(Math.round(stats.ev)) },
                  { k: "RTP", v: `${stats.rtp.toFixed(1)}%`, warn: stats.rtp > 100 },
                ].map((cell) => (
                  <span
                    key={cell.k}
                    className={cn(
                      "rounded-lg border px-2 py-1 text-[10px] tabular-nums",
                      cell.warn ? "border-red-400/30 bg-red-500/[0.08] text-red-300" : "border-white/[0.08] bg-white/[0.03] text-white/60",
                    )}
                  >
                    {cell.k} <span className="font-mono font-bold text-white/85">{cell.v}</span>
                  </span>
                ))}
              </div>
            </div>

            {stats.rtp > 100 && (
              <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-400/25 bg-red-500/[0.06] px-2.5 py-2 text-[11px] leading-4 text-red-200/85">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {th ? "RTP เกิน 100% — กล่องนี้จ่ายคืนมากกว่าราคาเปิด ผู้เล่นได้กำไรเฉลี่ย" : "RTP over 100% — this box pays back more than its price on average."}
              </p>
            )}

            <div className="mt-3 flex flex-col gap-2.5">
              {items.map((item) => {
                const itemDraft = itemDrafts[item.id];
                if (!itemDraft) return null;
                const rarity = rarityInfo(itemDraft.rarity);
                const chance = stats.totalWeight > 0 ? ((Number(itemDraft.weight) || 0) / stats.totalWeight) * 100 : 0;
                return (
                  <div key={item.id} className="rounded-xl border border-white/[0.08] bg-black/20 p-3">
                    <div className="flex gap-3">
                      <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-black/40">
                        {itemDraft.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={itemDraft.image_url} alt="" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <ImagePlus className="h-5 w-5 text-white/25" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Input
                            className="h-9 min-w-0 flex-1 text-sm text-white/85"
                            value={itemDraft.name}
                            onChange={(event) =>
                              setItemDrafts((current) => ({ ...current, [item.id]: { ...itemDraft, name: event.target.value } }))
                            }
                            placeholder={th ? "ชื่อไอเทม" : "Item name"}
                            aria-label={th ? "ชื่อไอเทม" : "Item name"}
                          />
                          <span
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold"
                            style={{ color: rarity.color, borderColor: `${rarity.color}55`, background: `${rarity.color}14` }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: rarity.color }} />
                            {rarity.label[th ? 0 : 1]}
                          </span>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <label className="min-w-0">
                            <span className={LABEL}>{th ? "ระดับ" : "Rarity"}</span>
                            <Select
                              className="mt-1 h-9 text-white/85"
                              value={RARITY_ORDER.includes(itemDraft.rarity) ? itemDraft.rarity : "common"}
                              onChange={(event) =>
                                setItemDrafts((current) => ({ ...current, [item.id]: { ...itemDraft, rarity: event.target.value } }))
                              }
                              aria-label={th ? "ระดับความหายาก" : "Rarity"}
                            >
                              {RARITY_ORDER.map((code) => (
                                <option key={code} value={code}>
                                  {rarityInfo(code).label[th ? 0 : 1]}
                                </option>
                              ))}
                            </Select>
                          </label>
                          <label className="min-w-0">
                            <span className={LABEL}>{th ? "น้ำหนัก" : "Weight"}</span>
                            <Input
                              className="mt-1 h-9 font-mono tabular-nums text-white/85"
                              inputMode="numeric"
                              value={itemDraft.weight}
                              onChange={(event) =>
                                setItemDrafts((current) => ({
                                  ...current,
                                  [item.id]: { ...itemDraft, weight: event.target.value.replace(/[^0-9]/g, "") },
                                }))
                              }
                              aria-label={th ? "น้ำหนักการสุ่ม" : "Draw weight"}
                            />
                          </label>
                          <label className="min-w-0">
                            <span className={LABEL}>{th ? "มูลค่า (พอยต์)" : "Value (pts)"}</span>
                            <Input
                              className="mt-1 h-9 font-mono tabular-nums text-white/85"
                              inputMode="numeric"
                              value={itemDraft.value_points}
                              onChange={(event) =>
                                setItemDrafts((current) => ({
                                  ...current,
                                  [item.id]: { ...itemDraft, value_points: event.target.value.replace(/[^0-9]/g, "") },
                                }))
                              }
                              aria-label={th ? "มูลค่าพอยต์" : "Point value"}
                            />
                          </label>
                          <div className="min-w-0">
                            <span className={LABEL}>{th ? "โอกาส" : "Chance"}</span>
                            <div className="mt-1 flex h-9 items-center justify-end rounded-lg border border-white/[0.06] bg-black/30 px-2 font-mono text-xs font-bold tabular-nums text-white/75">
                              {chance.toFixed(2)}%
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* CHANGED: stacks on a phone — the image buttons used to be squeezed into a
                        narrow column and wrapped into unreadable two-line labels. */}
                    <div className="mt-2.5 flex flex-col gap-2 border-t border-white/[0.05] pt-2.5 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <ImageUpload
                          value={itemDraft.image_url}
                          onChange={(url) =>
                            setItemDrafts((current) => ({ ...current, [item.id]: { ...itemDraft, image_url: url } }))
                          }
                          folder="lootbox/items"
                          rounded="rounded-lg"
                          hidePreview
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void saveItem(item.id)}
                          disabled={saving || !dirtyItem(item.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-violet px-3 py-2 text-[11px] font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35 sm:flex-none"
                        >
                          <Save className="h-3.5 w-3.5" /> {th ? "บันทึก" : "Save"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteItem(item)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-400/25 px-2.5 py-2 text-[11px] font-semibold text-red-300/85 transition hover:bg-red-500/10 sm:flex-none"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {th ? "ลบ" : "Delete"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {items.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/[0.12] px-3 py-6 text-center text-xs leading-5 text-white/40">
                  {th ? "ยังไม่มีไอเทม — เพิ่มชิ้นแรกด้านล่าง กล่องที่ไม่มีไอเทมจะเปิดขายไม่ได้" : "No items yet — add the first one below. A box cannot go on sale without items."}
                </p>
              )}
            </div>
          </Card>

          {/* add item */}
          <Card className="mt-3 p-4">
            <h3 className="flex items-center gap-1.5 font-display text-sm font-extrabold">
              <Plus className="h-4 w-4 text-violet-300" /> {th ? "เพิ่มไอเทมใหม่" : "Add an item"}
            </h3>
            <p className="mt-0.5 text-[11px] leading-4 text-white/40">
              {th ? "ชื่อ น้ำหนัก และมูลค่าเป็นตัวกำหนดโอกาสกับยอดที่ผู้เล่นได้คืน" : "Name, weight and value decide the odds and the payout."}
            </p>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="min-w-0 sm:col-span-2">
                <span className={LABEL}>{th ? "ชื่อไอเทม" : "Item name"}</span>
                <Input
                  className="mt-1 text-white/85"
                  value={newItem.name}
                  onChange={(event) => setNewItem({ ...newItem, name: event.target.value })}
                  placeholder={th ? "เช่น เพชรสีแดง, การ์ด Charizard" : "e.g. Red gem, Charizard card"}
                />
              </label>
              <label className="min-w-0">
                <span className={LABEL}>{th ? "ระดับความหายาก" : "Rarity"}</span>
                <Select
                  className="mt-1 text-white/85"
                  value={newItem.rarity}
                  onChange={(event) => setNewItem({ ...newItem, rarity: event.target.value })}
                >
                  {RARITY_ORDER.map((code) => (
                    <option key={code} value={code}>
                      {rarityInfo(code).label[th ? 0 : 1]}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0">
                  <span className={LABEL}>{th ? "น้ำหนัก" : "Weight"}</span>
                  <Input
                    className="mt-1 font-mono tabular-nums text-white/85"
                    inputMode="numeric"
                    value={newItem.weight}
                    onChange={(event) => setNewItem({ ...newItem, weight: event.target.value.replace(/[^0-9]/g, "") })}
                  />
                </label>
                <label className="min-w-0">
                  <span className={LABEL}>{th ? "มูลค่า" : "Value"}</span>
                  <Input
                    className="mt-1 font-mono tabular-nums text-white/85"
                    inputMode="numeric"
                    value={newItem.value_points}
                    onChange={(event) => setNewItem({ ...newItem, value_points: event.target.value.replace(/[^0-9]/g, "") })}
                  />
                </label>
              </div>
              <div className="sm:col-span-2">
                <span className={LABEL}>{th ? "รูปไอเทม" : "Item image"}</span>
                <div className="mt-1.5">
                  <ImageUpload
                    value={newItem.image_url}
                    onChange={(url) => setNewItem({ ...newItem, image_url: url })}
                    folder="lootbox/items"
                    previewClass="h-10 w-10"
                    rounded="rounded-lg"
                  />
                </div>
              </div>
            </div>

            <Button onClick={addItem} disabled={saving} className="mt-3 w-full sm:w-auto">
              <Plus className="mr-1.5 h-4 w-4" /> {th ? "เพิ่มไอเทม" : "Add item"}
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
