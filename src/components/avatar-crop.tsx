"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Minus, Plus, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button, useBodyScrollLock } from "@/components/ui";

const STAGE = 280; // px of the round preview stage
const OUT = 512; // exported canvas size

/**
 * Round avatar cropper: pick any photo (any size / ratio), pan it by dragging
 * and zoom with the slider, then export a square crop — no more stretched or
 * tiny avatars.
 */
export function AvatarCropModal({
  file,
  onCancel,
  onConfirm,
}: {
  file: File;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void | Promise<void>;
}) {
  const { lang } = useI18n();
  const th = lang === "th";
  // CHANGED: the cropper is mounted only while its modal is open.
  useBodyScrollLock(true);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => setImg(im);
    im.onerror = () => setFailed(true);
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const clampCenter = (cx: number, cy: number, z: number) => {
    if (!img) return { x: 0.5, y: 0.5 };
    const base = Math.max(STAGE / img.width, STAGE / img.height);
    const k = base * z;
    const viewW = STAGE / k;
    const viewH = STAGE / k;
    const minX = viewW / 2 / img.width;
    const minY = viewH / 2 / img.height;
    return {
      x: Math.min(1 - minX, Math.max(minX, cx)),
      y: Math.min(1 - minY, Math.max(minY, cy)),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !img) return;
    const base = Math.max(STAGE / img.width, STAGE / img.height);
    const k = base * zoom;
    const dx = (e.clientX - drag.current.x) / k / img.width;
    const dy = (e.clientY - drag.current.y) / k / img.height;
    drag.current = { x: e.clientX, y: e.clientY };
    setCenter((c) => clampCenter(c.x - dx, c.y - dy, zoom));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const confirm = async () => {
    if (!img) return;
    setSaving(true);
    const base = Math.max(STAGE / img.width, STAGE / img.height);
    const k = base * zoom;
    const viewW = STAGE / k;
    const viewH = STAGE / k;
    const sx = center.x * img.width - viewW / 2;
    const sy = center.y * img.height - viewH / 2;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setSaving(false);
      return;
    }
    ctx.drawImage(img, sx, sy, viewW, viewH, 0, 0, OUT, OUT);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.92));
    setSaving(false);
    if (blob) await onConfirm(blob);
  };

  const k = img ? Math.max(STAGE / img.width, STAGE / img.height) * zoom : 1;

  return (
    <div className="mobile-safe-overlay fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom bg-black/80 p-4 backdrop-blur-md" role="dialog" aria-modal="true">
      <div className="mobile-dialog-panel animate-up my-auto w-full max-w-sm rounded-3xl border border-white/12 bg-[#0c0e14] p-5 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)]">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-white">{th ? "จัดกรอบรูปโปรไฟล์" : "Crop profile photo"}</h3>
          <button onClick={onCancel} aria-label="close" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/50 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-[11px] text-white/40">{th ? "ลากรูปเพื่อเลื่อนตำแหน่ง · ใช้แถบเลื่อนเพื่อซูมเข้า-ออก" : "Drag to reposition · use the slider to zoom in/out"}</p>

        <div
          className="relative mx-auto mt-4 touch-none select-none overflow-hidden rounded-full border border-white/15 bg-black/40 cursor-grab active:cursor-grabbing"
          style={{ width: STAGE, height: STAGE }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={img.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute max-w-none select-none"
              style={{
                width: img.width * k,
                height: img.height * k,
                left: STAGE / 2 - center.x * img.width * k,
                top: STAGE / 2 - center.y * img.height * k,
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/40">
              {failed ? (th ? "อ่านไฟล์ไม่ได้" : "Cannot read file") : <Loader2 className="h-5 w-5 animate-spin" />}
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_0_2px_rgba(255,255,255,0.25)]" />
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setZoom((z) => {
              const nz = Math.max(1, +(z - 0.25).toFixed(2));
              setCenter((c) => clampCenter(c.x, c.y, nz));
              return nz;
            })}
            aria-label={th ? "ซูมออก" : "Zoom out"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/30 text-white/70 hover:text-white"
          >
            <Minus className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            onChange={(e) => {
              const nz = Number(e.target.value);
              setZoom(nz);
              setCenter((c) => clampCenter(c.x, c.y, nz));
            }}
            className="w-full accent-violet"
            aria-label={th ? "ระดับซูม" : "Zoom level"}
          />
          <button
            type="button"
            onClick={() => setZoom((z) => {
              const nz = Math.min(3, +(z + 0.25).toFixed(2));
              setCenter((c) => clampCenter(c.x, c.y, nz));
              return nz;
            })}
            aria-label={th ? "ซูมเข้า" : "Zoom in"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/30 text-white/70 hover:text-white"
          >
            <Plus className="h-4 w-4" />
          </button>
          <span className="w-12 shrink-0 text-right text-xs tabular-nums text-white/50">{zoom.toFixed(2)}x</span>
        </div>

        <div className="mt-5 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={onCancel} disabled={saving}>
            {th ? "ยกเลิก" : "Cancel"}
          </Button>
          <Button className="flex-1" onClick={() => void confirm()} disabled={!img || saving} loading={saving}>
            <Check className="h-4 w-4" /> {th ? "ใช้รูปนี้" : "Use this crop"}
          </Button>
        </div>
      </div>
    </div>
  );
}
