"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Gift, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type CouponState = "off" | "scheduled" | "expired" | "exhausted" | "active";

type Coupon = {
  code: string;
  kind: string;
  value: number;
  max_redemptions: number | null;
  redeemed_count: number;
  per_user_limit: number;
  min_amount: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
  state: CouponState;
  ends_label: string;
};

function couponState(c: Omit<Coupon, "state" | "ends_label">, now: number): CouponState {
  if (!c.is_active) return "off";
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return "scheduled";
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return "expired";
  if (c.max_redemptions != null && c.redeemed_count >= c.max_redemptions) return "exhausted";
  return "active";
}

const emptyForm = {
  code: "",
  kind: "points",
  value: "100",
  max_redemptions: "",
  per_user_limit: "1",
  starts_at: "",
  ends_at: "",
  is_active: true,
};

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminCodesPage() {
  const { lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const th = lang === "th";

  const [rows, setRows] = useState<Coupon[] | null>(null);
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(true);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("tcg_coupons")
      .select("code,kind,value,max_redemptions,redeemed_count,per_user_limit,min_amount,starts_at,ends_at,is_active,created_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      push(error.message, "error");
      setRows([]);
      return;
    }
    const now = Date.now();
    const list = ((data as Coupon[]) ?? []).map((c) => ({
      ...c,
      state: couponState(c, now),
      ends_label: c.ends_at ? new Date(c.ends_at).toLocaleDateString(th ? "th-TH" : "en-GB") : "",
    }));
    setRows(list);
  }, [push, th]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data load, same pattern as other admin pages
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    let list = rows ?? [];
    if (!showInactive) list = list.filter((r) => r.is_active);
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      list = list.filter((r) => String(r.code).toLowerCase().includes(needle));
    }
    return list;
  }, [rows, q, showInactive]);

  const openCreate = () => {
    setForm({ ...emptyForm });
    setEditing(null);
    setCreating(true);
  };

  const openEdit = (c: Coupon) => {
    setForm({
      code: String(c.code),
      kind: c.kind,
      value: String(c.value),
      max_redemptions: c.max_redemptions != null ? String(c.max_redemptions) : "",
      per_user_limit: String(c.per_user_limit ?? 1),
      starts_at: toLocalInput(c.starts_at),
      ends_at: toLocalInput(c.ends_at),
      is_active: c.is_active,
    });
    setEditing(c);
    setCreating(true);
  };

  const save = async () => {
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      push(th ? "รหัสคูปองต้องเป็น A-Z 0-9 _ - ยาว 3-40 ตัว" : "Coupon code must be A-Z 0-9 _ - (3-40 chars)", "error");
      return;
    }
    const value = Number(form.value);
    if (!Number.isFinite(value) || value <= 0) {
      push(th ? "กรอกมูลค่าให้ถูกต้อง" : "Enter a valid value", "error");
      return;
    }
    const max = form.max_redemptions.trim() ? Number(form.max_redemptions) : null;
    if (max !== null && (!Number.isInteger(max) || max < 1)) {
      push(th ? "จำนวนครั้งที่ใช้ได้ต้องเป็นเลขจำนวนเต็ม ≥ 1" : "Max redemptions must be an integer ≥ 1", "error");
      return;
    }
    const perUser = Number(form.per_user_limit || "1");
    if (!Number.isInteger(perUser) || perUser < 1) {
      push(th ? "จำนวนครั้งต่อคนต้องเป็นเลขจำนวนเต็ม ≥ 1" : "Per-user limit must be an integer ≥ 1", "error");
      return;
    }
    const payload = {
      code,
      kind: form.kind,
      value,
      max_redemptions: max,
      per_user_limit: perUser,
      starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
      ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
      is_active: form.is_active,
    };
    setBusy(true);
    const { error } = editing
      ? await supabase.from("tcg_coupons").update(payload).eq("code", String(editing.code))
      : await supabase.from("tcg_coupons").insert(payload);
    setBusy(false);
    if (error) {
      push(
        error.message.toLowerCase().includes("duplicate") || error.message.includes("unique")
          ? th ? "มีรหัสคูปองนี้อยู่แล้ว" : "Coupon code already exists"
          : error.message,
        "error",
      );
      return;
    }
    push(editing ? (th ? `แก้ไขคูปอง ${code} แล้ว` : `Updated ${code}`) : th ? `สร้างคูปอง ${code} แล้ว` : `Created ${code}`, "success");
    setCreating(false);
    setEditing(null);
    await load();
  };

  const remove = async (c: Coupon) => {
    const ok = await confirm({
      title: th ? `ลบคูปอง ${String(c.code)}?` : `Delete ${String(c.code)}?`,
      body: th ? "ผู้ใช้จะไม่สามารถใช้คูปองนี้ได้อีก การลบไม่สามารถย้อนกลับได้" : "Users will no longer be able to redeem it. This cannot be undone.",
      tone: "danger",
      confirmText: th ? "ลบคูปอง" : "Delete",
      cancelText: th ? "ยกเลิก" : "Cancel",
    });
    if (!ok) return;
    const { error } = await supabase.from("tcg_coupons").delete().eq("code", String(c.code));
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "ลบคูปองแล้ว" : "Deleted", "success");
    await load();
  };

  const toggleActive = async (c: Coupon) => {
    const { error } = await supabase
      .from("tcg_coupons")
      .update({ is_active: !c.is_active })
      .eq("code", String(c.code));
    if (error) {
      push(error.message, "error");
      return;
    }
    await load();
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(String(code));
      push(th ? "คัดลอกรหัสคูปองแล้ว" : "Code copied", "success");
    } catch {
      push(th ? "คัดลอกไม่สำเร็จ" : "Copy failed", "error");
    }
  };

  const stateBadge: Record<CouponState, string> = {
    off: "border-white/15 bg-white/5 text-white/45",
    scheduled: "border-amber-400/30 bg-amber-500/10 text-amber-300",
    expired: "border-red-400/30 bg-red-500/10 text-red-300",
    exhausted: "border-red-400/30 bg-red-500/10 text-red-300",
    active: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  };
  const stateLabel = (st: CouponState) =>
    th
      ? { off: "ปิดใช้งาน", scheduled: "ยังไม่เริ่ม", expired: "หมดอายุ", exhausted: "ใช้ครบแล้ว", active: "ใช้งานได้" }[st]
      : { off: "Off", scheduled: "Scheduled", expired: "Expired", exhausted: "Exhausted", active: "Active" }[st];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold">{th ? "คูปอง" : "Coupons"}</h1>
        <Button variant="gold" onClick={openCreate}>
          <Plus className="h-4 w-4" /> {th ? "สร้างคูปอง" : "New coupon"}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={th ? "ค้นหาคูปอง…" : "Search coupons…"} className="pl-9" />
        </div>
        <button
          type="button"
          onClick={() => setShowInactive((v) => !v)}
          className={`whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-semibold transition ${
            showInactive ? "border-white/10 bg-white/5 text-white/55" : "border-violet-400/60 bg-violet-500/20 text-white"
          }`}
        >
          {showInactive ? (th ? "แสดง: ทั้งหมด (รวมปิดใช้งาน)" : "Showing all (incl. off)") : th ? "แสดง: เฉพาะที่เปิดใช้งาน" : "Showing active only"}
        </button>
        <Badge>{filtered.length} {th ? "คูปอง" : "coupons"}</Badge>
      </div>

      <div className="mt-4 space-y-2">
        {!rows ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)
        ) : filtered.length === 0 ? (
          <Card className="p-10 text-center text-sm text-white/40">
            <Gift className="mx-auto mb-2 h-8 w-8 opacity-40" />
            {th ? "ยังไม่มีคูปอง — กด “สร้างคูปอง” เพื่อเริ่ม" : "No coupons yet — create one to get started."}
          </Card>
        ) : (
          filtered.map((c) => (
            <Card key={String(c.code)} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-gold">{String(c.code)}</span>
                  <Badge className={stateBadge[c.state]}>{stateLabel(c.state)}</Badge>
                  {c.kind !== "points" && <Badge>{c.kind}</Badge>}
                </div>
                <div className="mt-1 text-xs text-white/40">
                  {th ? "มูลค่า" : "Value"} {fmt(Number(c.value))} {th ? "พอยต์" : "pts"} · {th ? "ใช้แล้ว" : "used"} {c.redeemed_count}
                  {c.max_redemptions != null ? `/${c.max_redemptions}` : ""} · {th ? "ต่อคน" : "per user"} {c.per_user_limit}
                  {c.ends_label ? ` · ${th ? "หมดอายุ" : "ends"} ${c.ends_label}` : ""}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 min-[560px]:flex min-[560px]:shrink-0 min-[560px]:flex-wrap min-[560px]:items-center">
                <Button size="sm" variant="ghost" className="w-full whitespace-nowrap min-[560px]:w-auto" onClick={() => void copyCode(String(c.code))}>
                  <Copy className="h-3.5 w-3.5" /> {th ? "คัดลอก" : "Copy"}
                </Button>
                <Button size="sm" variant="ghost" className="w-full whitespace-nowrap min-[560px]:w-auto" onClick={() => void toggleActive(c)}>
                  {c.is_active ? (th ? "ปิดใช้งาน" : "Disable") : th ? "เปิดใช้งาน" : "Enable"}
                </Button>
                <Button size="sm" variant="ghost" className="w-full whitespace-nowrap min-[560px]:w-auto" onClick={() => openEdit(c)}>
                  <Pencil className="h-3.5 w-3.5" /> {th ? "แก้ไข" : "Edit"}
                </Button>
                <Button size="sm" variant="danger" className="w-full whitespace-nowrap min-[560px]:w-auto" onClick={() => void remove(c)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>

      <Modal open={creating} onClose={() => setCreating(false)}>
        <div className="p-6">
          <h2 className="font-display text-lg font-extrabold">
            {editing ? (th ? `แก้ไขคูปอง ${String(editing.code)}` : `Edit ${String(editing.code)}`) : th ? "สร้างคูปองใหม่" : "Create coupon"}
          </h2>
          <p className="mt-0.5 text-xs text-white/40">
            {th ? "ตั้งค่ารหัสคูปอง ขีดจำกัด และช่วงเวลาที่ใช้ได้" : "Set the coupon code, its limits and the active window"}
          </p>

          <div className="mt-5 space-y-5">
            <section>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/35">{th ? "ข้อมูลคูปอง" : "Coupon details"}</p>
              <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                <label className="block">
                  <span className="mb-1 block text-xs text-white/50">{th ? "รหัสคูปอง" : "Coupon code"}</span>
                  <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="TCGBET100" className="font-mono" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-white/50">{th ? "มูลค่า" : "Value"}</span>
                  <Input type="number" min={1} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
                </label>
              </div>
              <p className="mt-1 text-[11px] text-white/30">{th ? "A-Z 0-9 _ - ยาว 3–40 ตัว · มูลค่าเป็นพอยต์" : "A-Z 0-9 _ - (3–40 chars) · value in points"}</p>
            </section>

            <section className="border-t border-white/8 pt-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/35">{th ? "ขีดจำกัดการใช้งาน" : "Usage limits"}</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-white/50">{th ? "ใช้ได้ทั้งหมด" : "Max redemptions"}</span>
                  <Input type="number" min={1} value={form.max_redemptions} onChange={(e) => setForm({ ...form, max_redemptions: e.target.value })} placeholder="100" />
                  <span className="mt-1 block text-[11px] text-white/30">{th ? "เว้นว่าง = ไม่จำกัด" : "Blank = unlimited"}</span>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-white/50">{th ? "ต่อผู้ใช้ 1 คน" : "Per user"}</span>
                  <Input type="number" min={1} value={form.per_user_limit} onChange={(e) => setForm({ ...form, per_user_limit: e.target.value })} />
                  <span className="mt-1 block text-[11px] text-white/30">{th ? "ครั้ง" : "times"}</span>
                </label>
              </div>
            </section>

            <section className="border-t border-white/8 pt-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/35">{th ? "ช่วงเวลา (ไม่บังคับ)" : "Active window (optional)"}</p>
              <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-white/50">{th ? "เริ่มใช้" : "Starts at"}</span>
                  <Input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} className="min-w-0 max-w-full" />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-xs text-white/50">{th ? "หมดอายุ" : "Ends at"}</span>
                  <Input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} className="min-w-0 max-w-full" />
                </label>
              </div>
            </section>

            <button
              type="button"
              onClick={() => setForm({ ...form, is_active: !form.is_active })}
              className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left transition hover:border-white/20"
            >
              <span>
                <span className="block text-sm font-semibold text-white/80">{th ? "เปิดใช้งานคูปองนี้" : "Active"}</span>
                <span className="block text-[11px] text-white/35">{form.is_active ? (th ? "ผู้ใช้เอารหัสคูปองไปแลกได้ตอนนี้" : "Users can redeem it now") : th ? "ปิดอยู่ — ยังแลกไม่ได้" : "Off — cannot be redeemed yet"}</span>
              </span>
              <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${form.is_active ? "bg-gold" : "bg-white/15"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${form.is_active ? "left-[22px]" : "left-0.5"}`} />
              </span>
            </button>

            <div className="flex justify-end gap-2 border-t border-white/8 pt-4">
              <Button variant="ghost" onClick={() => setCreating(false)}>{th ? "ยกเลิก" : "Cancel"}</Button>
              <Button variant="gold" onClick={save} loading={busy}>{editing ? (th ? "บันทึกการแก้ไข" : "Save changes") : th ? "สร้างคูปอง" : "Create coupon"}</Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
