"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import {useCallback, useRef, useState} from "react";
import { ImagePlus, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui";

const MAX_MB = 8;
export const SITE_ASSETS_BUCKET = "site-assets";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/** Shrinks big phone photos before upload so the site stays fast on mobile. */
async function shrink(file: File): Promise<{ blob: Blob; ext: string }> {
  const fallback = { blob: file, ext: EXT[file.type] ?? file.name.split(".").pop()?.toLowerCase() ?? "bin" };
  if (!file.type.startsWith("image/") || file.type === "image/gif") return fallback;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1600;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 600 * 1024) return fallback;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallback;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.9));
    if (!blob) return fallback;
    return blob.size < file.size ? { blob, ext: "webp" } : fallback;
  } catch {
    return fallback;
  }
}

export async function uploadSiteImage(file: File, folder = "uploads"): Promise<string> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`FILE_TOO_LARGE:${MAX_MB}`);
  const { blob, ext } = await shrink(file);
  const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(SITE_ASSETS_BUCKET).upload(path, blob, {
    cacheControl: "31536000",
    upsert: false,
    contentType: blob.type || file.type || "image/webp",
  });
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from(SITE_ASSETS_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

/**
 * Image field with a real upload button (pick from the phone) plus an optional
 * "paste a link" mode for people who already host the art somewhere.
 */
export function ImageUpload({
  value,
  onChange,
  folder = "uploads",
  label,
  hint,
  previewClass = "h-20 w-20",
  rounded = "rounded-2xl",
  hidePreview = false,
}: {
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  label?: string;
  hint?: string;
  previewClass?: string;
  rounded?: string;
  /** The caller already shows a bigger preview (loot box items do), so skip this one. */
  hidePreview?: boolean;
}) {
  const { lang } = useI18n();
  const { push } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [linkMode, setLinkMode] = useState(false);
  const [broken, setBroken] = useState(false);

  useDeferredEffect(() => setBroken(false), [value]);

  const pick = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setUploading(true);
      try {
        const url = await uploadSiteImage(file, folder);
        onChange(url);
        push(lang === "th" ? "อัปโหลดรูปแล้ว" : "Image uploaded", "success");
      } catch (e) {
        const msg = e instanceof Error ? e.message : "UPLOAD_FAILED";
        push(
          msg.startsWith("FILE_TOO_LARGE")
            ? lang === "th"
              ? `ไฟล์ใหญ่เกิน ${MAX_MB} MB`
              : `File is larger than ${MAX_MB} MB`
            : msg,
          "error",
        );
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [folder, onChange, push, lang],
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
      {label && <div className="mb-2 text-xs font-medium text-white/70">{label}</div>}
      <div className="flex items-center gap-3">
        {!hidePreview && (
          <div
            className={cn(
              "relative flex shrink-0 items-center justify-center overflow-hidden border border-white/10 bg-white/5",
              rounded,
              previewClass,
            )}
          >
            {value && !broken ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={value} alt="" className="h-full w-full object-contain" onError={() => setBroken(true)} />
            ) : (
              <ImagePlus className="h-6 w-6 text-white/25" />
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="hidden"
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-violet to-[#9d7bff] px-3 text-xs font-semibold text-white shadow-[0_10px_26px_-14px_#7c5cffcc] disabled:opacity-60"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {uploading
              ? lang === "th"
                ? "กำลังอัปโหลด…"
                : "Uploading…"
              : value
                ? lang === "th"
                  ? "เปลี่ยนรูป"
                  : "Replace image"
                : lang === "th"
                  ? "อัปโหลดรูป"
                  : "Upload image"}
          </button>
          <button
            type="button"
            onClick={() => setLinkMode((v) => !v)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium",
              linkMode ? "border-violet/50 bg-violet/15 text-white" : "border-white/10 bg-white/5 text-white/70",
            )}
          >
            <Link2 className="h-3.5 w-3.5" />
            {lang === "th" ? "วางลิงก์" : "Paste link"}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/5 px-3 text-xs text-white/50 hover:text-red-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {/* CHANGED: "ลบ" next to an item's own delete button read like the same action. */}
              {lang === "th" ? "ลบรูป" : "Remove"}
            </button>
          )}
        </div>
      </div>

      {linkMode && (
        <Input
          className="mt-2 font-mono text-[11px]"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://…"
        />
      )}
      {hint && <p className="mt-2 text-[11px] leading-relaxed text-white/35">{hint}</p>}
    </div>
  );
}
