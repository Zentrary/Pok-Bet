"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useState } from "react";
import { Check, ExternalLink, Gift, RefreshCw, ShieldCheck, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Modal, Select, Skeleton, Badge } from "@/components/ui";
import { fmt , fmtDateTime } from "@/lib/utils";
import { parseBahtAmount } from "@/lib/truemoney";

type Topup = {
  id: string;
  user_id: string;
  ref_code: string;
  amount_thb: number;
  points: number;
  status: string;
  payment_method?: string;
  slip_path: string | null;
  slip_hash: string | null;
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  username?: string;
};

// CHANGED: TrueMoney claims need a reconciliation queue for ambiguous outcomes.
type AngpaoClaim = {
  id: string;
  user_id: string;
  status: "processing" | "succeeded" | "failed" | "unknown";
  amount_thb: number | null;
  points: number | null;
  topup_id: string | null;
  provider_code: string | null;
  provider_message: string | null;
  resolution_note: string | null;
  created_at: string;
  completed_at: string | null;
  username?: string;
};

export default function AdminTopups() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Topup[] | null>(null);
  const [status, setStatus] = useState("pending");
  const [method, setMethod] = useState<"promptpay" | "truemoney">("promptpay");
  const [claims, setClaims] = useState<AngpaoClaim[] | null>(null);
  const [claimFilter, setClaimFilter] = useState("review");
  const [resolving, setResolving] = useState<AngpaoClaim | null>(null);
  const [resolveAmount, setResolveAmount] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Topup | null>(null);
  const [slipUrl, setSlipUrl] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Topup | null>(null);
  const [reason, setReason] = useState("ยอดเงินในสลิปไม่ตรง");

  const load = useCallback(async () => {
    let q = supabase
      .from("tcg_topups")
      .select("id,user_id,ref_code,amount_thb,points,status,payment_method,slip_path,slip_hash,reject_reason,created_at,reviewed_at")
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

  // CHANGED: TrueMoney claims include ambiguous outcomes that need human review.
  const loadClaims = useCallback(async () => {
    let q = supabase
      .from("tcg_angpao_claims")
      .select("id,user_id,status,amount_thb,points,topup_id,provider_code,provider_message,resolution_note,created_at,completed_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (claimFilter === "review") q = q.in("status", ["unknown", "processing"]);
    else if (claimFilter !== "all") q = q.eq("status", claimFilter);

    const { data, error } = await q;
    if (error) {
      push(error.message, "error");
      return;
    }
    const list = (data as AngpaoClaim[]) ?? [];
    if (list.length) {
      const { data: profs } = await supabase
        .from("tcg_profiles")
        .select("id,username")
        .in("id", [...new Set(list.map((r) => r.user_id))]);
      const map = new Map((profs ?? []).map((p) => [p.id, p.username]));
      list.forEach((r) => (r.username = map.get(r.user_id)));
    }
    setClaims(list);
  }, [claimFilter, push]);

  useDeferredEffect(() => load(), [load]);
  useDeferredEffect(() => loadClaims(), [loadClaims]);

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

  // CHANGED: staff can reconcile an ambiguous TrueMoney redeem without asking
  // the customer to submit the same bearer voucher again.
  const openResolve = (claim: AngpaoClaim) => {
    setResolving(claim);
    setResolveAmount(claim.amount_thb != null ? String(claim.amount_thb) : "");
    setResolveNote(claim.resolution_note ?? "");
  };

  const resolveClaim = async () => {
    if (!resolving) return;
    const amount = parseBahtAmount(resolveAmount);
    if (!amount) {
      push(
        lang === "th"
          ? "กรอกยอดเงินจริงเป็นตัวเลขทศนิยมไม่เกิน 2 ตำแหน่ง"
          : "Enter a valid amount with at most 2 decimal places",
        "error",
      );
      return;
    }
    if (resolveNote.trim().length < 5) {
      push(lang === "th" ? "กรอกหมายเหตุอย่างน้อย 5 ตัวอักษร" : "Enter a note of at least 5 characters", "error");
      return;
    }
    const ok = await confirm({
      title: lang === "th" ? "ยืนยันยอดและเพิ่มพอยต์?" : "Credit verified amount?",
      body:
        lang === "th"
          ? "ใช้เมื่อตรวจสอบใน TrueMoney แล้วว่าเงินเข้ากระเป๋าร้านจริงเท่านั้น"
          : "Only do this after verifying the funds arrived in the merchant wallet.",
      details: [
        { label: resolving.username ?? resolving.user_id, from: resolving.provider_code ?? "TrueMoney", to: `฿${fmt(Number(amount))}` },
      ],
      confirmText: lang === "th" ? "เพิ่มพอยต์" : "Credit points",
      tone: "gold",
    });
    if (!ok) return;

    setBusy(resolving.id);
    const { error } = await supabase.rpc("tcg_admin_resolve_angpao_claim", {
      p_claim_id: resolving.id,
      p_amount: amount,
      p_note: resolveNote.trim(),
    });
    setBusy(null);
    if (error) {
      push(
        error.message.includes("CLAIM_STILL_PROCESSING")
          ? lang === "th"
            ? "ซองนี้เพิ่งส่งไปตรวจสอบ รออย่างน้อย 5 นาทีก่อนปิดรายการ"
            : "This claim was just submitted. Wait at least 5 minutes before resolving it."
          : error.message,
        "error",
      );
      return;
    }
    push(lang === "th" ? "เพิ่มพอยต์และปิดรายการแล้ว" : "Points credited and claim closed", "success");
    setResolving(null);
    void loadClaims();
    void load();
  };

  const rejectClaim = async () => {
    if (!resolving) return;
    if (resolveNote.trim().length < 5) {
      push(lang === "th" ? "กรอกเหตุผลอย่างน้อย 5 ตัวอักษร" : "Enter a reason of at least 5 characters", "error");
      return;
    }
    const ok = await confirm({
      title: lang === "th" ? "ปิดรายการโดยไม่เพิ่มพอยต์?" : "Close claim without credit?",
      body:
        lang === "th"
          ? "ใช้เมื่อตรวจสอบแล้วว่าเงินไม่เข้ากระเป๋าร้านเท่านั้น"
          : "Only use this after verifying that no funds reached the merchant wallet.",
      details: [{ label: resolving.username ?? resolving.user_id, to: resolveNote.trim() }],
      confirmText: lang === "th" ? "ปิดรายการ" : "Close claim",
      tone: "danger",
    });
    if (!ok) return;

    setBusy(resolving.id);
    const { error } = await supabase.rpc("tcg_admin_reject_angpao_claim", {
      p_claim_id: resolving.id,
      p_reason: resolveNote.trim(),
    });
    setBusy(null);
    if (error) {
      push(
        error.message.includes("CLAIM_STILL_PROCESSING")
          ? lang === "th"
            ? "ซองนี้เพิ่งส่งไปตรวจสอบ รออย่างน้อย 5 นาทีก่อนปิดรายการ"
            : "This claim was just submitted. Wait at least 5 minutes before closing it."
          : error.message,
        "error",
      );
      return;
    }
    push(lang === "th" ? "ปิดรายการแล้ว" : "Claim closed", "success");
    setResolving(null);
    void loadClaims();
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.topups")}</h1>
        </div>
        <div className="flex gap-2">
          {method === "promptpay" ? (
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-36 text-xs">
              <option value="pending">{lang === "th" ? "รอตรวจ" : "Pending"}</option>
              <option value="approved">{lang === "th" ? "อนุมัติ" : "Approved"}</option>
              <option value="rejected">{lang === "th" ? "ปฏิเสธ" : "Rejected"}</option>
              <option value="all">{lang === "th" ? "ทั้งหมด" : "All"}</option>
            </Select>
          ) : (
            <Select value={claimFilter} onChange={(e) => setClaimFilter(e.target.value)} className="h-9 w-40 text-xs">
              <option value="review">{lang === "th" ? "รอตรวจสอบ" : "Needs review"}</option>
              <option value="unknown">unknown</option>
              <option value="processing">processing</option>
              <option value="succeeded">{lang === "th" ? "สำเร็จ" : "Succeeded"}</option>
              <option value="failed">{lang === "th" ? "ไม่สำเร็จ" : "Failed"}</option>
              <option value="all">{lang === "th" ? "ทั้งหมด" : "All"}</option>
            </Select>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void (method === "promptpay" ? load() : loadClaims())}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* CHANGED: separate PromptPay slips from TrueMoney reconciliation. */}
      <div className="mt-4 inline-flex rounded-xl border border-white/10 bg-black/25 p-1">
        <button
          onClick={() => setMethod("promptpay")}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            method === "promptpay" ? "bg-white/10 text-white" : "text-white/45 hover:text-white/75"
          }`}
        >
          <ExternalLink className="h-4 w-4" /> PromptPay
        </button>
        <button
          onClick={() => setMethod("truemoney")}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            method === "truemoney" ? "bg-gold/15 text-gold" : "text-white/45 hover:text-white/75"
          }`}
        >
          <Gift className="h-4 w-4" /> TrueMoney Angpao
        </button>
      </div>

      <div className={method === "promptpay" ? "mt-4" : "hidden"}>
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
                    {row.payment_method === "truemoney" ? (
                      <Badge className="border-gold/30 bg-gold/10 text-gold">TrueMoney</Badge>
                    ) : (
                      !row.slip_path && <Badge className="border-white/15">no slip</Badge>
                    )}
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
      </div>

      {method === "truemoney" && (
        <div className="mt-4 space-y-2">
          {claims === null ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
          ) : claims.length === 0 ? (
            <Card className="p-12 text-center text-sm text-white/40">
              {lang === "th" ? "ไม่มีรายการในหมวดนี้" : "Nothing here."}
            </Card>
          ) : (
            claims.map((claim) => (
              <Card key={claim.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-lg font-bold text-gold">
                        {claim.amount_thb != null ? `฿${fmt(claim.amount_thb)}` : "TrueMoney"}
                      </span>
                      <Badge
                        className={
                          claim.status === "succeeded"
                            ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                            : claim.status === "failed"
                              ? "border-red-400/30 bg-red-500/10 text-red-300"
                              : "border-amber-400/30 bg-amber-500/10 text-amber-300"
                        }
                      >
                        {claim.status}
                      </Badge>
                      {claim.points != null && (
                        <span className="text-xs text-emerald-300">+{fmt(claim.points)} pts</span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-white/45">
                      @{claim.username ?? "—"} · {claim.provider_code ?? "TrueMoney"} · {fmtDateTime(claim.created_at, lang === "th" ? "th-TH" : "en-GB")}
                    </div>
                    {claim.provider_message && (
                      <div className="mt-1 max-w-2xl text-[11px] leading-relaxed text-white/45">
                        {claim.provider_message}
                      </div>
                    )}
                    {claim.resolution_note && (
                      <div className="mt-1 text-[11px] text-amber-200/80">
                        {lang === "th" ? "หมายเหตุ" : "Note"}: {claim.resolution_note}
                      </div>
                    )}
                  </div>
                  {(claim.status === "unknown" || claim.status === "processing") && (
                    <Button size="sm" variant="gold" onClick={() => openResolve(claim)} loading={busy === claim.id}>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {lang === "th" ? "ตรวจสอบ/ปิดรายการ" : "Resolve"}
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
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

      {/* CHANGED: reconcile unknown/processing TrueMoney outcomes. */}
      <Modal open={!!resolving} onClose={() => setResolving(null)}>
        <div className="p-6">
          <h3 className="font-display text-lg font-bold">
            {lang === "th" ? "ตรวจสอบ TrueMoney Angpao" : "Resolve TrueMoney claim"}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-white/45">
            {lang === "th"
              ? "ตรวจยอดเงินจริงใน TrueMoney Wallet ของร้านก่อน แล้วจึงเพิ่มพอยต์หรือปิดรายการ"
              : "Verify the actual amount in the merchant TrueMoney wallet before crediting or closing."}
          </p>
          <div className="mt-3 rounded-xl border border-white/8 bg-black/25 p-3 text-[11px] text-white/45">
            <div>@{resolving?.username ?? "—"} · {resolving?.provider_code ?? "TrueMoney"}</div>
            {resolving?.provider_message && <div className="mt-1">{resolving.provider_message}</div>}
          </div>

          <label className="mt-4 block text-xs font-medium text-white/65">
            {lang === "th" ? "ยอดเงินจริง (บาท)" : "Verified amount (THB)"}
          </label>
          <Input
            className="mt-2"
            type="number"
            min="0.01"
            step="0.01"
            value={resolveAmount}
            onChange={(e) => setResolveAmount(e.target.value)}
            placeholder="0.00"
          />

          <label className="mt-3 block text-xs font-medium text-white/65">
            {lang === "th" ? "หมายเหตุ / เหตุผล" : "Note / reason"}
          </label>
          <Input
            className="mt-2"
            value={resolveNote}
            onChange={(e) => setResolveNote(e.target.value)}
            placeholder={lang === "th" ? "ตรวจสอบยอดใน TrueMoney แล้ว" : "Verified in TrueMoney"}
          />

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setResolving(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={() => void rejectClaim()} loading={busy === resolving?.id}>
              <X className="h-4 w-4" /> {lang === "th" ? "ปิดโดยไม่เพิ่มพอยต์" : "Close without credit"}
            </Button>
            <Button variant="gold" onClick={() => void resolveClaim()} loading={busy === resolving?.id}>
              <Check className="h-4 w-4" /> {lang === "th" ? "เพิ่มพอยต์" : "Credit points"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
