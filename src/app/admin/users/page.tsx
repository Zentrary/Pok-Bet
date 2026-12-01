"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Pencil, Search, ShieldBan, ShieldCheck, UserPlus, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Input, Modal, Select, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

type User = {
  id: string;
  username: string;
  display_name: string | null;
  role: string;
  status: string;
  created_at: string;
  balance?: number;
  lifetime_topup?: number;
  lifetime_topped_up?: number;
};

/** profile fields loaded on demand by the edit form (item 1) */
type EditForm = {
  id: string;
  username: string;
  display_name: string;
  role: string;
  status: string;
  first_name: string;
  last_name: string;
  nickname: string;
  phone: string;
  age: string;
  adult: boolean;
  email: string;
  new_password: string;
};

export default function AdminUsers() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<User[] | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [editing, setEditing] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [form, setForm] = useState({ delta: "", reason: "manual adjustment" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let query = supabase
      .from("tcg_profiles")
      .select("id,username,display_name,role,status,created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (role !== "all") query = query.eq("role", role);
    if (q) query = query.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`);
    const { data, error } = await query;
    if (error) {
      push(error.message, "error");
      return;
    }
    const list = (data as User[]) ?? [];
    if (list.length) {
      const { data: wallets } = await supabase.from("tcg_wallets").select("user_id,balance_points,lifetime_topped_up").in("user_id", list.map((u) => u.id));
      const map = new Map((wallets ?? []).map((w) => [w.user_id, w]));
      list.forEach((u) => {
        u.balance = map.get(u.id)?.balance_points ?? 0;
        u.lifetime_topup = map.get(u.id)?.lifetime_topped_up ?? 0;
      });
    }
    setRows(list);
  }, [q, role, push]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 300);
    return () => clearTimeout(timer);
  }, [load]);

  const openEdit = async (u: User) => {
    const { data, error } = await supabase.rpc("tcg_admin_user_detail", { p_user: u.id });
    if (error) {
      push(error.message, "error");
      return;
    }
    const prof = ((data as { profile?: Record<string, unknown> } | null)?.profile ?? {}) as Record<string, unknown>;
    setEditForm({
      id: u.id,
      username: u.username,
      display_name: u.display_name ?? "",
      role: u.role,
      status: u.status,
      first_name: String(prof.first_name ?? ""),
      last_name: String(prof.last_name ?? ""),
      nickname: String(prof.nickname ?? ""),
      phone: String(prof.phone ?? ""),
      age: prof.age == null ? "" : String(prof.age),
      adult: Boolean(prof.adult_confirmed),
      email: String(prof.email ?? ""),
      new_password: "",
    });
  };

  const saveEdit = async () => {
    if (!editForm || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_update_user", {
      p_user: editForm.id,
      p_username: editForm.username.trim(),
      p_email: editForm.email.trim(),
      p_password: editForm.new_password.trim() || null,
      p_display_name: editForm.display_name.trim(),
      p_first_name: editForm.first_name.trim(),
      p_last_name: editForm.last_name.trim(),
      p_nickname: editForm.nickname.trim(),
      p_phone: editForm.phone.trim(),
      p_age: editForm.age.trim() === "" ? null : Number(editForm.age),
      p_adult_confirmed: editForm.adult,
      p_role: editForm.role,
      p_status: editForm.status,
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? "อัปเดตข้อมูลสมาชิกแล้ว" : "Member updated", "success");
    setEditForm(null);
    void load();
  };

  const adjust = async () => {
    if (!editing) return;
    const delta = Number(form.delta);
    if (!delta) return;
    const ok = await confirm({
      title: lang === "th" ? "ปรับพอยต์บัญชีนี้?" : "Adjust this wallet?",
      body:
        lang === "th"
          ? "ยอดคงเหลือของผู้เล่นจะเปลี่ยนทันที และถูกบันทึกใน Audit Log"
          : "The wallet changes immediately and the action is audit-logged.",
      details: [{ label: editing.username, from: `${fmt(editing.balance ?? 0)} pts`, to: `${delta > 0 ? "+" : ""}${fmt(delta)} pts` }],
      confirmText: lang === "th" ? "ยืนยัน" : "Confirm",
      tone: delta > 0 ? "gold" : "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_adjust_points", { p_user: editing.id, p_delta: delta, p_reason: form.reason });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? `ปรับพอยต์ ${delta > 0 ? "+" : ""}${fmt(delta)} แล้ว` : `Adjusted ${delta} pts`, "success");
    setEditing(null);
    setForm({ delta: "", reason: "manual adjustment" });
    void load();
  };

  const setStatus = async (u: User, status: string) => {
    if (status === "banned" || status === "suspended") {
      const ok = await confirm({
        title: lang === "th" ? "ระงับบัญชีนี้?" : "Suspend this account?",
        body: lang === "th" ? "ผู้เล่นจะเข้าใช้งานไม่ได้จนกว่าจะปลดระงับ" : "The player is blocked until you lift it.",
        details: [{ label: u.username, from: u.status, to: status }],
        confirmText: lang === "th" ? "ระงับ" : "Suspend",
        tone: "danger",
      });
      if (!ok) return;
    }
    const { error } = await supabase.rpc("tcg_admin_set_user_status", { p_user: u.id, p_status: status, p_reason: null });
    if (error) {
      push(error.message, "error");
      return;
    }
    setRows((prev) => prev?.map((r) => (r.id === u.id ? { ...r, status } : r)) ?? null);
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.users")}</h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Button className="h-9 shrink-0 whitespace-nowrap text-xs" onClick={() => setCreating(true)}>
            <UserPlus className="h-4 w-4" /> {lang === "th" ? "สร้างสมาชิกใหม่" : "Create member"}
          </Button>
          <div className="relative min-w-0 flex-1 basis-36 sm:flex-none sm:basis-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <Input className="h-9 w-full pl-9 text-xs sm:w-56" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === "th" ? "ชื่อ / อีเมล" : "name / email"} />
          </div>
          <Select className="h-9 w-32 shrink-0 text-xs" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">{lang === "th" ? "ทุกบทบาท" : "All roles"}</option>
            <option value="customer">{lang === "th" ? "ลูกค้า" : "customer"}</option>
            <option value="admin">admin</option>
            <option value="staff">staff</option>
          </Select>
        </div>
      </div>

      {rows === null ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : (
        <>
        <div className="hidden md:block">
        <Card className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase tracking-wide text-white/35">
                <tr>
                  <th className="px-3 py-2">{lang === "th" ? "สมาชิก" : "Member"}</th>
                  <th className="px-3 py-2">{lang === "th" ? "พอยต์" : "Balance"}</th>
                  <th className="px-3 py-2">{lang === "th" ? "เติมสะสม" : "Lifetime"}</th>
                  <th className="px-3 py-2">{lang === "th" ? "สถานะ" : "Status"}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet/20 text-[11px] font-bold text-violet-200">
                          {u.username.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 font-medium text-white/85">
                            {u.username}
                            {u.role !== "customer" && <Badge className="border-gold/30 bg-gold/10 text-[9px] text-gold">{u.role}</Badge>}
                          </div>
                          <div className="text-[10px] text-white/35">{new Date(u.created_at).toLocaleDateString("th-TH")}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-gold">{fmt(u.balance ?? 0)}</td>
                    <td className="px-3 py-2 font-mono text-white/50">฿{fmt(u.lifetime_topup ?? 0)}</td>
                    <td className="px-3 py-2">
                      <Badge className={u.status === "active" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-red-400/30 bg-red-500/10 text-red-300"}>
                        {u.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Link href={`/admin/users/${u.id}`} className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-xs font-semibold text-violet-300 transition hover:bg-white/5">
                          <Eye className="h-3.5 w-3.5" /> {lang === "th" ? "รายละเอียด" : "Details"}
                        </Link>
                        <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => void openEdit(u)}>
                          <Pencil className="h-3.5 w-3.5" /> {lang === "th" ? "แก้ไข" : "Edit"}
                        </Button>
                        <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => setEditing(u)}>
                          <Wallet className="h-3.5 w-3.5" /> {lang === "th" ? "ปรับพอยต์" : "Adjust"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void setStatus(u, u.status === "active" ? "suspended" : "active")}>
                          {u.status === "active" ? <ShieldBan className="h-3.5 w-3.5 text-red-400" /> : <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        </div>

        {/* mobile: one card per member — every action visible without sideways scrolling */}
        <div className="mt-4 space-y-2 md:hidden">
          {rows.map((u) => (
            <Card key={u.id} className="p-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet/20 text-[11px] font-bold text-violet-200">
                  {u.username.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-white/85">
                    <span className="truncate">{u.username}</span>
                    {u.role !== "customer" && <Badge className="border-gold/30 bg-gold/10 text-[9px] text-gold">{u.role}</Badge>}
                  </div>
                  <div className="text-[10px] text-white/35">{new Date(u.created_at).toLocaleDateString("th-TH")}</div>
                </div>
                <Badge className={u.status === "active" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-red-400/30 bg-red-500/10 text-red-300"}>
                  {u.status}
                </Badge>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-white/8 bg-black/25 px-2.5 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-white/40">{lang === "th" ? "พอยต์" : "Balance"}</div>
                  <div className="font-mono text-sm text-gold">{fmt(u.balance ?? 0)}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-black/25 px-2.5 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-white/40">{lang === "th" ? "เติมสะสม" : "Lifetime"}</div>
                  <div className="font-mono text-sm text-white/60">฿{fmt(u.lifetime_topup ?? 0)}</div>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <Link href={`/admin/users/${u.id}`} className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-semibold text-violet-300 transition hover:bg-white/5">
                  <Eye className="h-3.5 w-3.5" /> {lang === "th" ? "รายละเอียด" : "Details"}
                </Link>
                <Button size="sm" variant="ghost" className="min-h-10 w-full whitespace-nowrap" onClick={() => void openEdit(u)}>
                  <Pencil className="h-3.5 w-3.5" /> {lang === "th" ? "แก้ไข" : "Edit"}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-10 w-full whitespace-nowrap" onClick={() => setEditing(u)}>
                  <Wallet className="h-3.5 w-3.5" /> {lang === "th" ? "ปรับพอยต์" : "Adjust"}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-10 w-full whitespace-nowrap" onClick={() => void setStatus(u, u.status === "active" ? "suspended" : "active")}>
                  {u.status === "active" ? <ShieldBan className="h-3.5 w-3.5 text-red-400" /> : <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />}
                  {u.status === "active" ? (lang === "th" ? "ระงับ" : "Suspend") : (lang === "th" ? "ปลดระงับ" : "Restore")}
                </Button>
              </div>
            </Card>
          ))}
        </div>
        </>
      )}


      <Modal open={!!editing} onClose={() => setEditing(null)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">@{editing?.username}</h3>
          <p className="mt-1 text-xs text-white/45">
            {lang === "th" ? "พอยต์คงเหลือ" : "Current balance"} {fmt(editing?.balance ?? 0)}
          </p>
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-white/50">
              {lang === "th" ? "จำนวนที่ปรับ (+ เพิ่ม / - ลด)" : "Delta (+ add / − deduct)"}
              <Input className="mt-1" type="number" value={form.delta} onChange={(e) => setForm({ ...form, delta: e.target.value })} placeholder="500" />
            </label>
            <label className="block text-xs text-white/50">
              {lang === "th" ? "เหตุผล (บันทึกใน audit log)" : "Reason (audit logged)"}
              <Input className="mt-1" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
            <Button onClick={adjust} loading={busy}>{t("common.confirm")}</Button>
          </div>
        </div>
      </Modal>
      <CreateUserModal open={creating} onClose={() => setCreating(false)} done={() => { setCreating(false); void load(); }} />

      <Modal open={!!editForm} onClose={() => setEditForm(null)} wide>
        {editForm && (
          <div className="p-6">
            <h3 className="font-display text-lg font-bold">{lang === "th" ? "แก้ไขข้อมูลสมาชิก" : "Edit member"} · @{editForm.username}</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label={lang === "th" ? "ชื่อผู้ใช้" : "Username"}>
                <Input value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
              </Field>
              <Field label="Email">
                <Input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "รหัสผ่านใหม่ (เว้นว่าง = ไม่เปลี่ยน)" : "New password (blank = unchanged)"}>
                <Input type="text" autoComplete="off" value={editForm.new_password} onChange={(e) => setEditForm({ ...editForm, new_password: e.target.value })} placeholder="•••" />
              </Field>
              <Field label={lang === "th" ? "ชื่อที่แสดง" : "Display name"}>
                <Input value={editForm.display_name} onChange={(e) => setEditForm({ ...editForm, display_name: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "ชื่อจริง" : "First name"}>
                <Input value={editForm.first_name} onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "นามสกุล" : "Last name"}>
                <Input value={editForm.last_name} onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "ชื่อเล่น" : "Nickname"}>
                <Input value={editForm.nickname} onChange={(e) => setEditForm({ ...editForm, nickname: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "เบอร์โทร" : "Phone"}>
                <Input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "อายุ" : "Age"}>
                <Input type="number" min={0} max={120} value={editForm.age} onChange={(e) => setEditForm({ ...editForm, age: e.target.value })} />
              </Field>
              <Field label={lang === "th" ? "บทบาท" : "Role"}>
                <Select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}>
                  <option value="customer">customer</option>
                  <option value="staff">staff</option>
                  <option value="admin">admin</option>
                </Select>
              </Field>
              <Field label={lang === "th" ? "สถานะ" : "Status"}>
                <Select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                  <option value="active">active</option>
                  <option value="suspended">suspended</option>
                </Select>
              </Field>
              <Field label={lang === "th" ? "ยืนยันตัวตน 18+" : "18+ confirmed"}>
                <Select value={editForm.adult ? "1" : "0"} onChange={(e) => setEditForm({ ...editForm, adult: e.target.value === "1" })}>
                  <option value="1">{lang === "th" ? "ยืนยันแล้ว" : "Confirmed"}</option>
                  <option value="0">{lang === "th" ? "ยังไม่ยืนยัน" : "Not confirmed"}</option>
                </Select>
              </Field>
            </div>
            <div className="mt-6 flex gap-2">
              <Button className="flex-1" disabled={busy} onClick={() => void saveEdit()}>{t("common.save")}</Button>
              <Button variant="ghost" onClick={() => setEditForm(null)}>{t("common.cancel")}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-xs text-white/60">{label}</label>
      {children}
    </div>
  );
}

function CreateUserModal({ open, onClose, done }: { open: boolean; onClose: () => void; done: () => void }) {
  const { lang } = useI18n();
  const { push } = useToast();
  const th = lang === "th";
  const [form, setForm] = useState({ email: "", password: "", username: "", display_name: "", role: "customer" });
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!form.email.includes("@") || form.password.length < 6 || !form.username.trim()) {
      push(th ? "กรอกอีเมล / รหัสผ่าน (≥6 ตัว) / ชื่อผู้ใช้ให้ครบ" : "Email, a 6+ character password and a username are required", "error");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_create_user", {
      p_email: form.email.trim(),
      p_password: form.password,
      p_username: form.username.trim(),
      p_display_name: form.display_name.trim() || null,
      p_role: form.role,
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(th ? "สร้างสมาชิกแล้ว" : "Member created", "success");
    setForm({ email: "", password: "", username: "", display_name: "", role: "customer" });
    done();
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="p-6">
        <h3 className="font-display text-lg font-bold">{th ? "สร้างสมาชิกใหม่" : "Create member"}</h3>
        <div className="mt-4 space-y-3">
          <Field label="Email">
            <Input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="player@example.com" />
          </Field>
          <Field label={th ? "รหัสผ่าน" : "Password"}>
            <Input type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={th ? "อย่างน้อย 6 ตัว" : "At least 6 characters"} />
          </Field>
          <Field label={th ? "ชื่อผู้ใช้" : "Username"}>
            <Input autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="player01" />
          </Field>
          <Field label={th ? "ชื่อที่แสดง (ไม่บังคับ)" : "Display name (optional)"}>
            <Input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
          </Field>
          <Field label={th ? "บทบาท" : "Role"}>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="customer">customer</option>
              <option value="staff">staff</option>
              <option value="admin">admin</option>
            </Select>
          </Field>
        </div>
        <div className="mt-6 flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={() => void create()}>{th ? "สร้างสมาชิก" : "Create member"}</Button>
          <button type="button" onClick={onClose} className="px-3 text-sm text-white/50 hover:text-white">{th ? "ยกเลิก" : "Cancel"}</button>
        </div>
      </div>
    </Modal>
  );
}
