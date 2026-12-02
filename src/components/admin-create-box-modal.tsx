"use client";

import { useState } from "react";
import { PackagePlus } from "lucide-react";
import { ImageUpload } from "@/components/image-upload";
import { useToast } from "@/components/providers";
import { Button, Input, Modal } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";

/**
 * Create-a-lootbox popup (owner request): name it, price it, cover it — the box
 * is created in tcg_loot_boxes and the caller lands in the box manager to stock
 * it with items. New boxes start OFF sale: an empty box cannot be opened, so
 * it goes live from the manager once it has items.
 */
export function CreateBoxModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (box: { id: string; slug: string; name: string }) => void;
}) {
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [price, setPrice] = useState("250");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [saving, setSaving] = useState(false);

  // Reset on the way out (every close path funnels through `close`), so the
  // next open starts from a clean form without an effect.
  const close = () => {
    setName("");
    setSlug("");
    setSlugTouched(false);
    setPrice("250");
    setDescription("");
    setImageUrl("");
    setSaving(false);
    onClose();
  };

  const suggestSlug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

  const submit = async () => {
    const finalName = name.trim();
    if (!finalName) {
      push(th ? "ต้องใส่ชื่อกล่อง" : "The box needs a name", "error");
      return;
    }
    const finalSlug = (slugTouched ? slug.trim().toLowerCase() : suggestSlug(finalName)) || `box-${Date.now().toString(36)}`;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(finalSlug)) {
      push(th ? "slug ต้องเป็นตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข หรือ - เท่านั้น" : "Slug must be lowercase letters, numbers or -", "error");
      return;
    }
    const finalPrice = Math.max(0, Math.floor(Number(price) || 0));
    setSaving(true);
    const { data, error } = await supabase
      .from("tcg_loot_boxes")
      .insert({
        slug: finalSlug,
        name: finalName,
        image_url: imageUrl.trim(),
        description: description.trim(),
        price_points: finalPrice,
        is_active: false,
        sort_order: 0,
      })
      .select("id,slug,name")
      .single();
    setSaving(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? `สร้างกล่อง "${finalName}" แล้ว — ใส่ไอเทมแล้วค่อยเปิดขาย` : `Box "${finalName}" created — stock it, then put it on sale`, "success");
    onCreated(data as { id: string; slug: string; name: string });
  };

  const label = "text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40";

  return (
    <Modal open={open} onClose={close}>
      <div className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet/40 bg-violet/15 text-violet-200">
            <PackagePlus className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-extrabold leading-tight">{th ? "สร้างกล่องสุ่มใหม่" : "New loot box"}</h2>
            <p className="text-xs text-white/40">
              {th ? "สร้างเสร็จจะพาไปหน้าใส่ไอเทม เปิดขายเมื่อพร้อม" : "You'll land in the editor to stock items; it goes on sale when ready"}
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          <div>
            <div className={label}>{th ? "ชื่อกล่อง" : "Box name"}</div>
            <Input
              className="mt-1"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(suggestSlug(e.target.value));
              }}
              placeholder={th ? "เช่น กล่องอัญมณี, กล่องซามูไร…" : "e.g. Gem Vault, Samurai Case…"}
              autoFocus
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className={label}>Slug (URL)</div>
              <Input
                className="mt-1 font-mono"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="gem-vault"
              />
              <p className="mt-1 text-[10px] text-white/30">/games/lootbox/{slug || "…"}</p>
            </div>
            <div>
              <div className={label}>{th ? "ราคาเปิด (พอยต์)" : "Open price (points)"}</div>
              <Input
                className="mt-1"
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))}
              />
            </div>
          </div>
          <div>
            <div className={label}>{th ? "คำอธิบาย" : "Description"}</div>
            <Input className="mt-1" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <div className={label}>{th ? "ภาพปกกล่อง" : "Cover image"}</div>
            <div className="mt-1">
              <ImageUpload value={imageUrl} onChange={setImageUrl} folder="lootbox/covers" previewClass="h-16 w-28" />
            </div>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <Button onClick={submit} disabled={saving} className="flex-1">
            {saving ? (th ? "กำลังสร้าง…" : "Creating…") : th ? "สร้างกล่อง" : "Create box"}
          </Button>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            className="rounded-[10px] border border-white/12 px-4 py-2 text-sm font-semibold text-white/65 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
          >
            {th ? "ยกเลิก" : "Cancel"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
