"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Save } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input } from "@/components/ui";
import { ImageUpload } from "@/components/image-upload";
import { cn } from "@/lib/utils";

export type SettingField = {
  key: string;
  label: [string, string];
  type: "text" | "number" | "image" | "toggle";
  folder?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: [string, string];
  options?: { value: string; label: [string, string] }[];
};

export type SettingSection = { id: string; label: [string, string]; keys: string[] };

/**
 * Shared settings form used by Store settings and the Games settings page.
 * Saves plain values through `tcg_admin_upsert_setting`; the optional
 * `groupSave` hook lets a caller commit related keys atomically through
 * their own RPC (the card-upgrade game does this).
 */
export function SettingsForm({
  fields,
  sections,
  defaults,
  groupSave,
  footer,
  validate,
  stickySave = false,
}: {
  fields: SettingField[];
  sections?: SettingSection[];
  defaults?: Record<string, string>;
  groupSave?: (changed: SettingField[], values: Record<string, string>) => Promise<{ error: { message: string } | null } | null>;
  footer?: React.ReactNode;
  /** Per-form validation run before the confirm dialog; keeps game-specific rules out of this file. */
  validate?: (values: Record<string, string>) => { ok: false; message: [string, string] } | { ok: true };
  /** Keep the save bar pinned while scrolling so it is always reachable on tall forms. */
  stickySave?: boolean;
}) {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [values, setValues] = useState<Record<string, string>>({});
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loaded = useRef(false);

  useEffect(() => {
    // Load the current values once on mount.
    if (loaded.current) return;
    loaded.current = true;
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .then(({ data }) => {
        const map: Record<string, string> = {};
        const wanted = new Set(fields.map((f) => f.key));
        (data ?? []).forEach((row) => {
          if (!wanted.has(row.key)) return;
          const v = row.value;
          const field = fields.find((f) => f.key === row.key);
          if (field?.type === "toggle") {
            // Older seed rows stored booleans while the toggle contract is "1"/"0".
            // Normalise both shapes so the active option is always visible.
            map[row.key] = v === true || v === "true" || v === 1 || v === "1" ? "1" : "0";
          } else {
            map[row.key] = typeof v === "string" ? v : String(v ?? "");
          }
        });
        const merged = { ...(defaults ?? {}), ...map };
        setValues(merged);
        setOriginal(merged);
        setLoading(false);
      });
  }, [defaults, fields]);

  const changed = useMemo(
    () => fields.filter((f) => (values[f.key] ?? "") !== (original[f.key] ?? "")),
    [fields, values, original],
  );

  const save = async () => {
    if (!changed.length) {
      push(lang === "th" ? "ยังไม่มีการเปลี่ยนแปลง" : "Nothing changed yet", "info");
      return;
    }
    if (validate) {
      const result = validate(values);
      if (!result.ok) {
        push(lang === "th" ? result.message[0] : result.message[1], "error");
        return;
      }
    }

    const ok = await confirm({
      title: lang === "th" ? "บันทึกการตั้งค่า?" : "Save these settings?",
      body:
        lang === "th"
          ? "ค่าต่อไปนี้จะเปลี่ยนบนหน้าร้านทันทีหลังยืนยัน"
          : "These values go live on the storefront as soon as you confirm.",
      details: changed.map((f) => ({
        label: lang === "th" ? f.label[0] : f.label[1],
        from: (original[f.key] || "—").slice(0, 42),
        to: (values[f.key] || "—").slice(0, 42) || "—",
      })),
      confirmText: lang === "th" ? "ยืนยันบันทึก" : "Save changes",
    });
    if (!ok) return;

    setBusy(true);
    const fieldsForGroup = groupSave ? changed : [];
    const plain = changed.filter((field) => !fieldsForGroup.includes(field));
    const results = await Promise.all([
      ...plain.map((field) => {
        const raw = values[field.key] ?? "";
        const value = field.type === "number" ? Number(raw || 0) : raw;
        return supabase.rpc("tcg_admin_upsert_setting", { p_key: field.key, p_value: value });
      }),
    ]);
    const groupResult = groupSave && fieldsForGroup.length ? await groupSave(fieldsForGroup, values) : null;
    setBusy(false);
    const err = results.find((r) => r.error)?.error ?? groupResult?.error;
    if (err) {
      push(err.message, "error");
      return;
    }
    setOriginal({ ...values });
    push(t("common.save"), "success");
  };

  if (loading) {
    return (
      <div className="mt-4 space-y-3">
        <span className="shimmer block h-40 rounded-2xl" />
        <span className="shimmer block h-64 rounded-2xl" />
      </div>
    );
  }

  const layout = sections?.length
    ? sections.map((section) => ({ ...section, items: fields.filter((f) => section.keys.includes(f.key)) })).filter((s) => s.items.length)
    : [{ id: "all", label: ["", ""] as [string, string], items: fields }];

  const renderToggle = (f: SettingField) => (
    <div key={f.key} className="text-xs text-white/50">
      {lang === "th" ? f.label[0] : f.label[1]}
      {/* Both choices keep a visible colour; the selected one is filled, the other stays tinted
          so the control never looks like plain text before it is touched. */}
      <div className="mt-1 flex gap-1">
        {(f.options ?? []).map((o) => {
          const active = (values[f.key] ?? "") === o.value;
          const warm = o.value === "1";
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => setValues((v) => ({ ...v, [f.key]: o.value }))}
              className={cn(
                "flex-1 rounded-[10px] border px-3 py-1.5 text-[12px] font-semibold transition",
                active
                  ? "border-violet bg-violet text-white"
                  : warm
                    ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200/80 hover:bg-emerald-500/15 hover:text-emerald-100"
                    : "border-rose-400/25 bg-rose-500/10 text-rose-200/80 hover:bg-rose-500/15 hover:text-rose-100",
              )}
            >
              {lang === "th" ? o.label[0] : o.label[1]}
            </button>
          );
        })}
      </div>
      {f.hint && <span className="mt-1 block px-1 text-[10px] leading-relaxed text-white/30">{lang === "th" ? f.hint[0] : f.hint[1]}</span>}
    </div>
  );

  const renderImage = (f: SettingField) => (
    <div key={f.key}>
      <ImageUpload
        folder={f.folder ?? "uploads"}
        label={lang === "th" ? f.label[0] : f.label[1]}
        hint={f.hint ? (lang === "th" ? f.hint[0] : f.hint[1]) : undefined}
        value={values[f.key] ?? ""}
        onChange={(url) => setValues((v) => ({ ...v, [f.key]: url }))}
        previewClass="h-24 w-24"
      />
    </div>
  );

  const renderInput = (f: SettingField) => (
    <label key={f.key} className="text-xs text-white/50">
      {lang === "th" ? f.label[0] : f.label[1]}
      <Input
        className="mt-1"
        type={f.type === "number" ? "number" : "text"}
        min={f.min}
        max={f.max}
        step={f.step}
        value={values[f.key] ?? ""}
        onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
      />
      {f.hint && <span className="mt-1 block px-1 text-[10px] leading-relaxed text-white/30">{lang === "th" ? f.hint[0] : f.hint[1]}</span>}
    </label>
  );

  return (
    <div>
      <div
        className={cn(
          "z-20 flex flex-wrap items-center justify-end gap-2",
          stickySave && "sticky top-[68px] mt-4 -mx-1 rounded-xl border border-white/[0.07] bg-[#0a0c13]/85 px-2 py-2 backdrop-blur-md",
        )}
      >
        <Button onClick={save} loading={busy} disabled={!changed.length}>
          <Save className="h-4 w-4" /> {t("common.save")}
          {changed.length > 0 && <span className="ml-1 rounded-full bg-black/20 px-1.5 text-[10px] font-bold">{changed.length}</span>}
        </Button>
      </div>

      {layout.map((section) => (
        <Card key={section.id} className="mt-4 p-5">
          {section.label[0] && (
            <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-white/40">
              {lang === "th" ? section.label[0] : section.label[1]}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {section.items.map((f) =>
              f.type === "image" ? renderImage(f) : f.type === "toggle" ? renderToggle(f) : renderInput(f),
            )}
          </div>
        </Card>
      ))}

      {footer}

      <p className="mt-3 text-[11px] text-white/30">
        {lang === "th" ? "ทุกการแก้ไขถูกบันทึกใน Audit Log พร้อมผู้แก้และเวลา" : "Every change is written to the audit log with actor and timestamp."}
      </p>
    </div>
  );
}
