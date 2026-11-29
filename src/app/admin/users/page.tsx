"use client";
import { useCallback, useEffect, useState } from "react";
import { Search, ShieldBan, ShieldCheck, Wallet } from "lucide-react";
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

export default function AdminUsers() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<User[] | null>(null);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [editing, setEditing] = useState<User | null>(null);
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
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <Input className="h-9 w-56 pl-9 text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === "th" ? "ชื่อ / อีเมล" : "name / email"} />
          </div>
          <Select className="h-9 w-32 text-xs" value={role} onChange={(e) => setRole(e.target.value)}>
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
                        <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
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
              <div className="mt-2.5 flex gap-2">
                <Button size="sm" variant="ghost" className="min-h-10 flex-1" onClick={() => setEditing(u)}>
                  <Wallet className="h-3.5 w-3.5" /> {lang === "th" ? "ปรับพอยต์" : "Adjust"}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-10 flex-1" onClick={() => void setStatus(u, u.status === "active" ? "suspended" : "active")}>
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
    </div>
  );
}
