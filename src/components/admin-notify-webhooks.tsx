"use client";

/**
 * Item 3: Discord notification webhooks — multiple hooks, routed by event.
 * Backed by tcg_admin_notify_list/save/delete/test. Webhook URLs are secrets,
 * so they only ever travel through these admin-gated RPCs.
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Input, Modal, Select } from "@/components/ui";
import { Bell, Link2, Pencil, Send, Trash2, Webhook } from "lucide-react";

export const NOTIFY_EVENTS: { key: string; label: [string, string] }[] = [
  { key: "topup_new", label: ["คำขอเติมเงินใหม่", "New top-up request"] },
  { key: "topup_approved", label: ["เติมเงินอนุมัติ", "Top-up approved"] },
  { key: "topup_rejected", label: ["เติมเงินถูกปฏิเสธ", "Top-up rejected"] },
  { key: "withdraw_new", label: ["คำขอถอนเงินใหม่", "New withdrawal request"] },
  { key: "withdraw_approved", label: ["ถอนเงินอนุมัติ", "Withdrawal approved"] },
  { key: "withdraw_paid", label: ["ถอนเงินจ่ายแล้ว", "Withdrawal paid"] },
  { key: "withdraw_rejected", label: ["ถอนเงินถูกปฏิเสธ", "Withdrawal rejected"] },
  { key: "member_new", label: ["สมาชิกใหม่", "New member"] },
];

type Hook = {
  id: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  created_at: string;
};

type HookForm = { id: string; name: string; url: string; events: string[]; enabled: boolean };
const EMPTY_FORM: HookForm = { id: "", name: "", url: "", events: ["topup_new"], enabled: true };

export function DiscordWebhooks() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const th = lang === "th";
  const [hooks, setHooks] = useState<Hook[] | null>(null);
  const [form, setForm] = useState<HookForm | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("tcg_admin_notify_list");
    if (error) {
      push(error.message, "error");
      return;
    }
    setHooks((data as Hook[]) ?? []);
  }, [push]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 100);
    return () => clearTimeout(timer);
  }, [load]);

  const toggleEvent = (key: string) => {
    setForm((f) => f && ({ ...f, events: f.events.includes(key) ? f.events.filter((e) => e !== key) : [...f.events, key] }));
  };

  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return push(th ? "ตั้งชื่อ webhook ก่อน" : "Name the webhook", "error");
    if (!/^https:\/\/(canary\.|ptb\.)?(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(form.url.trim())) {
      return push(th ? "วาง URL เว็บฮุค Discord ให้ครบ (ช่อง → ตั้งค่าช่อง → Integrations → Webhooks)" : "Paste a full Discord webhook URL", "error");
    }
    if (form.events.length === 0) return push(th ? "เลือกเหตุการณ์อย่างน้อย 1 อย่าง" : "Pick at least one event", "error");
    const { error } = await supabase.rpc("tcg_admin_notify_save", {
      p_id: form.id || null,
      p_name: form.name.trim(),
      p_url: form.url.trim(),
      p_events: form.events,
      p_enabled: form.enabled,
    });
    if (error) return push(error.message, "error");
    push(th ? "บันทึก webhook แล้ว" : "Webhook saved", "success");
    setForm(null);
    await load();
  };

  const toggleEnabled = async (h: Hook) => {
    const { error } = await supabase.rpc("tcg_admin_notify_save", {
      p_id: h.id, p_name: h.name, p_url: h.url, p_events: h.events, p_enabled: !h.enabled,
    });
    if (error) return push(error.message, "error");
    await load();
  };

  const remove = async (h: Hook) => {
    const ok = await confirm({
      title: th ? `ลบ webhook "${h.name}"?` : `Delete webhook "${h.name}"?`,
      body: th ? "ระบบจะไม่ส่งการแจ้งเตือนไปที่ webhook นี้อีก การลบนี้ย้อนกลับไม่ได้" : "Notifications will stop going to this webhook. This cannot be undone.",
      confirmText: th ? "ลบ webhook" : "Delete webhook",
      tone: "danger",
    });
    if (!ok) return;
    const { error } = await supabase.rpc("tcg_admin_notify_delete", { p_id: h.id });
    if (error) return push(error.message, "error");
    push(th ? "ลบ webhook แล้ว" : "Webhook deleted", "success");
    await load();
  };

  const test = async (h: Hook) => {
    const { error } = await supabase.rpc("tcg_admin_notify_test", { p_id: h.id });
    if (error) return push(error.message, "error");
    push(th ? "ส่งข้อความทดสอบแล้ว — เช็คใน Discord" : "Test message sent — check Discord", "success");
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <Webhook className="h-4 w-4 text-violet-300" /> {th ? "การแจ้งเตือน Discord" : "Discord notifications"}
          </h2>
          <p className="mt-1 text-xs text-white/40">
            {th
              ? "ตั้งได้หลาย webhook แยกตามเหตุการณ์ — เติมเงิน / ถอนเงิน / สมาชิกใหม่ เข้าคนละช่องก็ได้"
              : "Add several webhooks and route events to different channels."}
          </p>
        </div>
        <Button onClick={() => setForm(EMPTY_FORM)}>
          <Link2 className="h-4 w-4" /> {th ? "เพิ่ม webhook" : "Add webhook"}
        </Button>
      </div>

      <div className="mt-3 space-y-2">
        {hooks === null ? (
          <p className="text-xs text-white/35">{t("common.loading")}</p>
        ) : hooks.length === 0 ? (
          <p className="text-xs text-white/35">{th ? "ยังไม่มี webhook — เพิ่มอันแรกเพื่อรับแจ้งเตือน" : "No webhooks yet — add your first to get alerts."}</p>
        ) : hooks.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={h.enabled}
              onClick={() => void toggleEnabled(h)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${h.enabled ? "bg-emerald-500/80" : "bg-white/15"}`}
              title={th ? "เปิด/ปิด webhook นี้" : "Toggle this webhook"}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${h.enabled ? "left-[22px]" : "left-0.5"}`} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                {h.name}
                {!h.enabled && <Badge className="border-white/15 bg-white/5 text-[9px] text-white/45">{th ? "ปิดอยู่" : "off"}</Badge>}
              </div>
              <div className="truncate font-mono text-[10px] text-white/30">{h.url.slice(0, 48)}…</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {h.events.map((ev) => (
                  <Badge key={ev} className="border-violet-400/25 bg-violet-500/10 text-[9px] text-violet-200">
                    {NOTIFY_EVENTS.find((e) => e.key === ev)?.label[th ? 0 : 1] ?? ev}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => void test(h)} title={th ? "ส่งข้อความทดสอบ" : "Send a test message"}>
                <Send className="h-3.5 w-3.5" />{th ? "ทดสอบ" : "Test"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setForm({ id: h.id, name: h.name, url: h.url, events: h.events, enabled: h.enabled })}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void remove(h)}>
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} wide>
        {form && (
          <div className="p-6">
            <h3 className="font-display text-lg font-bold">{form.id ? (th ? "แก้ไข webhook" : "Edit webhook") : (th ? "เพิ่ม webhook" : "Add webhook")}</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block text-xs text-white/60">{th ? "ชื่อ (เช่น #เติมเงิน)" : "Name (e.g. #deposits)"}</label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="#deposit-alerts" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-white/60">Webhook URL</label>
                <Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://discord.com/api/webhooks/…" autoComplete="off" />
                <p className="mt-1 text-[10px] leading-4 text-white/35">
                  {th ? "ใน Discord: ตั้งค่าช่อง → Integrations → Webhooks → New Webhook → Copy URL" : "In Discord: Channel settings → Integrations → Webhooks → New Webhook → Copy URL"}
                </p>
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs text-white/60"><Bell className="h-3.5 w-3.5" /> {th ? "เหตุการณ์ที่จะแจ้ง" : "Events to send"}</label>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {NOTIFY_EVENTS.map((ev) => {
                    const on = form.events.includes(ev.key);
                    return (
                      <button
                        key={ev.key}
                        type="button"
                        onClick={() => toggleEvent(ev.key)}
                        className={`flex items-center justify-between rounded-[10px] border px-3 py-2 text-left text-xs transition ${on ? "border-violet-400/50 bg-violet-500/15 text-white" : "border-white/10 bg-black/25 text-white/50 hover:border-white/25"}`}
                      >
                        {ev.label[th ? 0 : 1]}
                        <span className={`h-2 w-2 rounded-full ${on ? "bg-emerald-400" : "bg-white/20"}`} />
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-white/60">{th ? "สถานะ" : "Status"}</label>
                <Select value={form.enabled ? "1" : "0"} onChange={(e) => setForm({ ...form, enabled: e.target.value === "1" })}>
                  <option value="1">{th ? "เปิดแจ้งเตือน" : "Enabled"}</option>
                  <option value="0">{th ? "ปิดแจ้งเตือน" : "Disabled"}</option>
                </Select>
              </div>
            </div>
            <div className="mt-6 flex gap-2">
              <Button className="flex-1" onClick={() => void save()}>{th ? "บันทึก" : "Save"}</Button>
              <Button variant="ghost" onClick={() => setForm(null)}>{t("common.cancel")}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
