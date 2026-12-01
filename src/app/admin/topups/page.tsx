"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useState } from "react";
import { Check, ExternalLink, RefreshCw, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Modal, Select, Skeleton, Badge } from "@/components/ui";
import { fmt , fmtDateTime } from "@/lib/utils";

type Topup = {
  id: string;
  user_id: string;
  ref_code: string;
  amount_thb: number;
  points: number;
  status: string;
  slip_path: string | null;
  slip_hash: string | null;
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  username?: string;
};

export default function AdminTopups() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Topup[] | null>(null);
  const [status, setStatus] = useState("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Topup | null>(null);
  const [slipUrl, setSlipUrl] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Topup | null>(null);
  const [reason, setReason] = useState("ยอดเงินในสลิปไม่ตรง");

  const load = useCallback(async () => {
    let q = supabase
      .from("tcg_topups")
      .select("id,user_id,ref_code,amount_thb,points,status,slip_path,slip_hash,reject_reason,created_at,reviewed_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) {
      push(error.message, "error");
      return;
    }
    const list = (data as Topup[]) ?? [];
    if (list.length) {
      const { data: profs } = await supabase.from("tcg_profiles").select("id,username").in("id", [...new Set(list.map((r) => r.user_id))]);
      const map = new Map((profs ?? []).map((p) => [p.id, p.username]));
      list.forEach((r) => (r.username = map.get(r.user_id)));
    }
    setRows(list);
  }, [status, push]);

  useDeferredEffect(() => load(), [load]);

  const openSlip = async (row: Topup) => {
    setViewing(row);
    setSlipUrl(null);
    if (!row.slip_path) return;
    const { data } = await supabase.storage.from("slips").createSignedUrl(row.slip_path, 600);
    setSlipUrl(data?.signedUrl ?? null);
  };

  const approve = async (row: Topup) => {
    const ok = await confirm({
      title: lang === "th" ? "อนุมัติเติมพอยต์?" : "Approve this top-up?",
      body:
        lang === "th"
          ? "พอยต์จะเข้าบัญชีผู้เล่นทันทีและไม่สามารถย้อนกลับได้"
          : "Points are credited immediately and cannot be undone.",
      details: [
        { label: row.username ?? row.user_id, from: row.ref_code, to: `+${fmt(row.points)} pts` },
        { label: lang === "th" ? "ยอดเงิน" : "Amount", to: `฿${fmt(row.amount_thb)}` },
      ],
      confirmText: lang === "th" ? "อนุมัติ" : "Approve",
      tone: "gold",
    });
    if (!ok) return;
    setBusy(row.id);
    const { error } = await supabase.rpc("tcg_approve_topup", { p_topup_id: row.id, p_note: null });
    setBusy(null);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? `อนุมัติ ฿${fmt(row.amount_thb)} ให้ ${row.username} แล้ว` : `Approved ฿${fmt(row.amount_thb)}`, "success");
    setViewing(null);
    void load();
  };

  const reject = async () => {
    if (!rejecting) return;
    const ok = await confirm({
      title: lang === "th" ? "ปฏิเสธรายการนี้?" : "Reject this top-up?",
      body: lang === "th" ? "ผู้เล่นจะไม่ได้รับพอยต์จากสลิปนี้" : "The player will not receive these points.",
      details: [{ label: rejecting.username ?? rejecting.user_id, from: rejecting.ref_code, to: lang === "th" ? "ปฏิเสธ" : "rejected" }],
      confirmText: lang === "th" ? "ปฏิเสธ" : "Reject",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(rejecting.id);
    const { error } = await supabase.rpc("tcg_reject_topup", { p_topup_id: rejecting.id, p_reason: reason || "ไม่ระบุเหตุผล" });
    setBusy(null);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? "ปฏิเสธรายการแล้ว" : "Rejected", "success");
    setRejecting(null);
    setViewing(null);
    void load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.topups")}</h1>
        </div>
        <div className="flex gap-2">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-36 text-xs">
            <option value="pending">{lang === "th" ? "รอตรวจ" : "Pending"}</option>
            <option value="approved">{lang === "th" ? "อนุมัติ" : "Approved"}</option>
            <option value="rejected">{lang === "th" ? "ปฏิเสธ" : "Rejected"}</option>
            <option value="all">{lang === "th" ? "ทั้งหมด" : "All"}</option>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      {rows === null ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-4 p-12 text-center text-sm text-white/40">
          {lang === "th" ? "ไม่มีรายการในหมวดนี้" : "Nothing here."}
        </Card>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((row) => (
            <Card key={row.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-lg font-bold text-gold">฿{fmt(row.amount_thb)}</span>
                    <Badge className={row.status === "approved" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : row.status === "pending" ? "border-amber-400/30 bg-amber-500/10 text-amber-300" : "border-red-400/30 bg-red-500/10 text-red-300"}>
                      {row.status}
                    </Badge>
                    {!row.slip_path && <Badge className="border-white/15">no slip</Badge>}
                  </div>
                  <div className="mt-1 text-xs text-white/45">
                    @{row.username ?? "—"} · {row.ref_code} · {fmtDateTime(row.created_at, lang === "th" ? "th-TH" : "en-GB")}
                  </div>
                  {row.reject_reason && <div className="mt-1 text-[11px] text-red-300/80">{lang === "th" ? "เหตุผล" : "Reason"}: {row.reject_reason}</div>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => void openSlip(row)}>
                    <ExternalLink className="h-3.5 w-3.5" /> {lang === "th" ? "ดูสลิป" : "Slip"}
                  </Button>
                  {row.status === "pending" && (
                    <>
                      <Button size="sm" variant="danger" className="whitespace-nowrap" onClick={() => setRejecting(row)}>
                        <X className="h-3.5 w-3.5" /> {lang === "th" ? "ปฏิเสธ" : "Reject"}
                      </Button>
                      <Button size="sm" variant="gold" className="whitespace-nowrap" onClick={() => void approve(row)} loading={busy === row.id} disabled={!row.slip_path} title={row.slip_path ? undefined : lang === "th" ? "ต้องมีรูปสลิปจึงจะอนุมัติได้" : "A slip is required before approving"}>
                        <Check className="h-3.5 w-3.5" /> {lang === "th" ? "อนุมัติ" : "Approve"}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!viewing} onClose={() => setViewing(null)} wide>
        <div className="p-5">
          <h3 className="font-display text-lg font-bold">
            {lang === "th" ? "ตรวจสลิป" : "Slip review"} · {viewing?.ref_code}
          </h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_260px]">
            <div className="flex min-h-64 items-center justify-center rounded-xl border border-white/10 bg-black/40">
              {!viewing?.slip_path ? (
                <span className="text-sm text-white/40">{lang === "th" ? "ยังไม่แนบสลิป" : "No slip attached"}</span>
              ) : slipUrl ? (

                <img src={slipUrl} alt="slip" className="max-h-[60dvh] w-auto rounded-lg" />
              ) : (
                <Skeleton className="h-64 w-48" />
              )}
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-white/45">{lang === "th" ? "ผู้ใช้" : "User"}</span><span>@{viewing?.username}</span></div>
              <div className="flex justify-between"><span className="text-white/45">{lang === "th" ? "ยอด" : "Amount"}</span><span className="font-semibold text-gold">฿{fmt(viewing?.amount_thb ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-white/45">{lang === "th" ? "พอยต์" : "Points"}</span><span>{fmt(viewing?.points ?? 0)}</span></div>
              <div className="break-all text-[10px] text-white/30">hash: {viewing?.slip_hash?.slice(0, 32)}…</div>
              {viewing?.status === "pending" && (
                <div className="grid gap-2 pt-2">
                  <Button variant="gold" onClick={() => viewing && void approve(viewing)} loading={busy === viewing?.id} disabled={!viewing?.slip_path}>
                    <Check className="h-4 w-4" /> {lang === "th" ? "อนุมัติและเพิ่มพอยต์" : "Approve & credit"}
                  </Button>
                  {!viewing?.slip_path && (
                    <p className="text-center text-[11px] text-amber-300/80">
                      {lang === "th" ? "รายการนี้ยังไม่มีรูปสลิป — ผู้เล่นต้องแนบสลิปก่อนจึงจะอนุมัติได้ (ปฏิเสธได้ตลอด)" : "No slip attached — the player must upload one before approval (reject is always available)."}
                    </p>
                  )}
                  <Button variant="danger" onClick={() => viewing && setRejecting(viewing)}>
                    <X className="h-4 w-4" /> {lang === "th" ? "ปฏิเสธ" : "Reject"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={!!rejecting} onClose={() => setRejecting(null)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">{lang === "th" ? "ปฏิเสธรายการเติมเงิน" : "Reject top-up"}</h3>
          <p className="mt-1 text-xs text-white/45">{lang === "th" ? "เหตุผลจะแสดงให้ลูกค้าเห็น" : "The reason is shown to the customer."}</p>
          <Input className="mt-3" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejecting(null)}>{t("common.cancel")}</Button>
            <Button variant="danger" onClick={reject} loading={busy === rejecting?.id}>{lang === "th" ? "ยืนยันปฏิเสธ" : "Confirm reject"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
