"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  FileImage,
  Info,
  Landmark,
  Loader2,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Select, Skeleton, Badge, Modal } from "@/components/ui";
import { fmt, uid, fmtDateTime } from "@/lib/utils";

type Cfg = {
  enabled: boolean;
  min_thb: number;
  max_thb: number;
  fee_thb: number;
  baht_per_point: number;
  note: string;
};

type Row = {
  id: string;
  ref_code: string;
  points_spent: number;
  amount_thb: number;
  fee_thb: number;
  receive_thb: number;
  bank_name: string;
  account_no: string;
  account_name: string;
  status: "pending" | "paid" | "rejected" | "cancelled";
  slip_path: string | null;
  admin_note: string | null;
  reject_reason: string | null;
  created_at: string;
  paid_at: string | null;
  reviewed_at: string | null;
};

const BANKS = [
  "กสิกรไทย (KBank)",
  "ไทยพาณิชย์ (SCB)",
  "กรุงไทย (KTB)",
  "กรุงศรีอยุธยา (BAY)",
  "กรุงเทพ (BBL)",
  "ทีทีบี (ttb)",
  "ออมสิน (GSB)",
  "ธ.ก.ส. (BAAC)",
  "ยูโอบี (UOB)",
  "ซีไอเอ็มบี ไทย (CIMB)",
  "แลนด์ แอนด์ เฮ้าส์ (LH Bank)",
  "ธนาคารอิสลามแห่งประเทศไทย (ibank)",
  "TrueMoney Wallet",
  "พร้อมเพย์ (PromptPay)",
];

const statusStyle: Record<string, string> = {
  pending: "border-amber-400/30 bg-amber-500/10 text-amber-300",
  paid: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  rejected: "border-red-400/30 bg-red-500/10 text-red-300",
  cancelled: "border-white/15 bg-white/5 text-white/50",
};

export default function WithdrawPage() {
  const { lang } = useI18n();
  const { profile, balance, loading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const th = lang === "th";

  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [thb, setThb] = useState("");
  const [bank, setBank] = useState(BANKS[0]);
  const [otherBank, setOtherBank] = useState("");
  const [accNo, setAccNo] = useState("");
  const [accName, setAccName] = useState("");
  const [busy, setBusy] = useState(false);
  const [slipFor, setSlipFor] = useState<Row | null>(null);
  const [slipUrl, setSlipUrl] = useState<string | null>(null);

  const rate = Number(cfg?.baht_per_point ?? 1) || 1;
  const min = Number(cfg?.min_thb ?? 100);
  const max = Number(cfg?.max_thb ?? 50000);
  const fee = Number(cfg?.fee_thb ?? 0);

  const amount = Math.max(0, Math.floor(Number(thb) || 0));
  /** points are the source of truth in the wallet; THB is derived at the store rate */
  const points = Math.ceil(amount / rate);
  const receive = Math.max(0, amount - fee);
  const cappedByBalance = Math.floor(balance * rate);
  const effectiveMax = Math.min(max, cappedByBalance);

  const pending = useMemo(() => (rows ?? []).find((r) => r.status === "pending") ?? null, [rows]);

  const load = useCallback(async () => {
    if (!profile) return;
    const [{ data: c }, { data: list }] = await Promise.all([
      supabase.rpc("tcg_withdrawal_config"),
      supabase
        .from("tcg_withdrawals")
        .select("id,ref_code,points_spent,amount_thb,fee_thb,receive_thb,bank_name,account_no,account_name,status,slip_path,admin_note,reject_reason,created_at,paid_at,reviewed_at")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    setCfg((c as Cfg) ?? null);
    setRows((list as Row[]) ?? []);
  }, [profile]);

  useDeferredEffect(() => load(), [load]);

  // prefill the account holder name once the profile loads (never overwrites typing)
  const prefilledName = useRef(false);
  useDeferredEffect(() => {
    if (prefilledName.current) return;
    if (profile?.first_name || profile?.last_name) {
      prefilledName.current = true;
      setAccName([profile.first_name, profile.last_name].filter(Boolean).join(" "));
    }
  }, [profile]);

  const stats = useMemo(() => {
    const list = rows ?? [];
    return {
      paid: list.filter((r) => r.status === "paid").length,
      paidAmount: list.filter((r) => r.status === "paid").reduce((s, r) => s + Number(r.amount_thb || 0), 0),
      rejected: list.filter((r) => r.status === "rejected").length,
      pendingAmount: list.filter((r) => r.status === "pending").reduce((s, r) => s + Number(r.amount_thb || 0), 0),
    };
  }, [rows]);

  const errText = (msg: string) => {
    const map: Record<string, string> = {
      WITHDRAWAL_DISABLED: th ? "ระบบถอนเงินปิดอยู่ชั่วคราว" : "Withdrawals are temporarily disabled",
      WITHDRAWAL_IN_PROGRESS: th ? "คุณมีคำขอถอนที่รอดำเนินการอยู่ รอให้เสร็จก่อนสร้างรายการใหม่" : "You already have a pending withdrawal",
      INSUFFICIENT_POINTS: th ? "พอยต์ในกระเป๋าไม่พอ" : "Not enough points in your wallet",
      BELOW_MIN: th ? `ถอนขั้นต่ำ ฿${fmt(min)}` : `Minimum withdrawal is ฿${fmt(min)}`,
      OVER_MAX: th ? `ถอนได้สูงสุด ฿${fmt(max)} ต่อครั้ง` : `Maximum is ฿${fmt(max)} per request`,
      BAD_AMOUNT: th ? "กรอกจำนวนเงินให้ถูกต้อง" : "Enter a valid amount",
      BANK_REQUIRED: th ? "กรุณาเลือกธนาคาร" : "Please choose a bank",
      BAD_ACCOUNT_NO: th ? "เลขบัญชีต้องเป็นตัวเลข 8-15 หลัก" : "Account number must be 8-15 digits",
      BAD_ACCOUNT_NAME: th ? "กรุณากรอกชื่อ-นามสกุลจริงของเจ้าของบัญชี" : "Enter the real account holder name",
      BAD_STATUS: th ? "รายการนี้ถูกดำเนินการไปแล้ว" : "This request was already processed",
      ALREADY_PAID: th ? "แอดมินโอนเงินแล้ว ไม่สามารถยกเลิกได้" : "Already paid — cannot cancel",
      NOT_FOUND: th ? "ไม่พบรายการนี้" : "Request not found",
      AUTH_REQUIRED: th ? "กรุณาเข้าสู่ระบบใหม่" : "Please sign in again",
    };
    const key = Object.keys(map).find((k) => msg.includes(k));
    return key ? map[key] : msg;
  };

  const submit = async () => {
    if (!profile || !amount || busy) return;
    const chosenBank = bank === "__other" ? otherBank.trim() : bank;
    if (amount < min || amount > effectiveMax || !chosenBank || accNo.replace(/\D/g, "").length < 8 || accName.trim().length < 3) {
      push(th ? "ตรวจสอบจำนวนเงิน ธนาคาร เลขบัญชี และชื่อบัญชีให้ครบ" : "Check the amount, bank, account number and account name", "error");
      return;
    }
    const ok = await confirm({
      title: th ? "ยืนยันคำขอถอนเงิน?" : "Confirm this withdrawal?",
      body:
        th
          ? `พอยต์ ${fmt(points)} จะถูกพักไว้ทันทีที่ส่งคำขอ และคืนอัตโนมัติถ้าแอดมินปฏิเสธ`
          : `${fmt(points)} points are held immediately and refunded automatically if the request is rejected.`,
      details: [
        { label: th ? "จำนวนเงิน" : "Amount", from: `${fmt(points)} pts`, to: `฿${fmt(amount)}` },
        { label: th ? "ค่าธรรมเนียม" : "Fee", from: "—", to: `฿${fmt(fee)}` },
        { label: th ? "รับสุทธิ" : "You receive", from: "—", to: `฿${fmt(receive)}` },
        { label: th ? "บัญชีปลายทาง" : "Destination", from: chosenBank, to: `xxx${accNo.replace(/\D/g, "").slice(-4)}` },
      ],
      confirmText: th ? "ส่งคำขอถอนเงิน" : "Submit request",
      tone: "gold",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_request_withdrawal", {
      p_points: points,
      p_bank: chosenBank,
      p_account_no: accNo.replace(/\D/g, ""),
      p_account_name: accName.trim(),
      p_idem: uid(),
    });
    setBusy(false);
    if (error) {
      push(errText(error.message), "error");
      return;
    }
    push(th ? "ส่งคำขอถอนเงินแล้ว พอยต์ถูกพักไว้เรียบร้อย" : "Withdrawal requested — points are on hold", "success");
    setThb("");
    await Promise.all([load(), refresh()]);
  };

  const cancel = async (row: Row) => {
    const ok = await confirm({
      title: th ? "ยกเลิกคำขอถอนเงิน?" : "Cancel this withdrawal?",
      body: th ? `พอยต์ ${fmt(row.points_spent)} จะกลับเข้ากระเป๋าทันที` : `${fmt(row.points_spent)} points return to your wallet immediately.`,
      details: [{ label: row.ref_code, from: `฿${fmt(row.amount_thb)}`, to: th ? "ยกเลิก" : "cancelled" }],
      confirmText: th ? "ยกเลิกคำขอ" : "Cancel request",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_cancel_withdrawal", { p_id: row.id });
    setBusy(false);
    if (error) {
      push(errText(error.message), "error");
      return;
    }
    push(th ? "ยกเลิกคำขอแล้ว พอยต์กลับเข้ากระเป๋า" : "Cancelled — points refunded", "success");
    await Promise.all([load(), refresh()]);
  };

  const openSlip = async (row: Row) => {
    setSlipFor(row);
    setSlipUrl(null);
    if (!row.slip_path) return;
    const { data } = await supabase.storage.from("slips").createSignedUrl(row.slip_path, 600);
    setSlipUrl(data?.signedUrl ?? null);
  };

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-white/20" />
        <p className="mt-3 text-sm text-white/50">{th ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-5 inline-block"><Button>{th ? "เข้าสู่ระบบ" : "Sign in"}</Button></Link>
      </div>
    );

  const steps = [
    { icon: Send, th: "ส่งคำขอ", en: "Requested" },
    { icon: CalendarClock, th: "แอดมินตรวจสอบ", en: "Review" },
    { icon: Landmark, th: "โอนเงิน", en: "Transfer" },
    { icon: CheckCircle2, th: "เงินเข้าบัญชี", en: "Received" },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 pb-24 sm:px-6">
      <Link href="/account" className="text-[11px] text-white/35 hover:text-white/70">← {th ? "กระเป๋าพอยต์" : "Wallet"}</Link>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold">
            <Banknote className="h-6 w-6 text-gold" /> {th ? "ถอนเงิน" : "Withdraw"}
          </h1>
          <p className="mt-1 text-xs text-white/40">
            {th
              ? "แปลงพอยต์ในกระเป๋าเป็นเงินสดเข้าบัญชีธนาคารของคุณ"
              : "Convert wallet points into cash sent to your bank account."}
          </p>
        </div>
        <Badge className="border-gold/25 bg-gold/10 text-gold"><Coins className="h-3 w-3" /> {fmt(balance)} {th ? "พอยต์" : "pts"}</Badge>
      </div>

      {cfg === null || rows === null ? (
        <div className="mt-5 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : (
        <>
          {/* summary strip */}
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{th ? "ถอนสำเร็จ" : "Paid out"}</div>
              <div className="mt-1 font-display text-lg font-extrabold text-emerald-400">฿{fmt(stats.paidAmount)}</div>
              <div className="text-[10px] text-white/30">{stats.paid} {th ? "ครั้ง" : "times"}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{th ? "กำลังดำเนินการ" : "In progress"}</div>
              <div className="mt-1 font-display text-lg font-extrabold text-amber-300">฿{fmt(stats.pendingAmount)}</div>
              <div className="text-[10px] text-white/30">{th ? "พอยต์ถูกพักไว้" : "points on hold"}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{th ? "ถอนได้ต่อครั้ง" : "Per request"}</div>
              <div className="mt-1 font-display text-lg font-extrabold">฿{fmt(min)}–{fmt(max)}</div>
              <div className="text-[10px] text-white/30">{th ? `ค่าธรรมเนียม ฿${fmt(fee)}` : `fee ฿${fmt(fee)}`}</div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{th ? "อัตราแลก" : "Rate"}</div>
              <div className="mt-1 font-display text-lg font-extrabold">1 {th ? "พอยต์" : "pt"} = ฿{fmt(rate)}</div>
              <div className="text-[10px] text-white/30">{th ? "ถูกปฏิเสธ" : "rejected"} {stats.rejected}</div>
            </Card>
          </div>

          {cfg.note && (
            <Card className="mt-3 flex items-start gap-2 border-white/8 bg-white/[0.03] p-3.5 text-[11px] text-white/50">
              <Info className="mt-px h-4 w-4 shrink-0 text-white/35" />
              <span>{cfg.note}</span>
            </Card>
          )}

          {!cfg.enabled ? (
            <Card className="mt-4 p-10 text-center">
              <Clock className="mx-auto h-8 w-8 text-amber-300/70" />
              <p className="mt-3 text-sm text-white/60">{th ? "ระบบถอนเงินปิดอยู่ชั่วคราว" : "Withdrawals are temporarily closed"}</p>
              <p className="mt-1 text-xs text-white/35">{th ? "กลับเข้ามาใหม่ภายหลัง หรือติดต่อแอดมิน" : "Please come back later or contact an admin."}</p>
            </Card>
          ) : pending ? (
            /* ── active request ───────────────────────────────────── */
            <Card className="mt-4 overflow-hidden p-0">
              <div className="border-b border-white/8 bg-amber-500/[0.06] px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
                  <span className="font-display text-base font-bold text-amber-200">
                    {th ? "คำขอถอนเงินกำลังดำเนินการ" : "Withdrawal in progress"}
                  </span>
                  <Badge className={statusStyle.pending}>{pending.status}</Badge>
                  <span className="ml-auto font-mono text-[11px] text-white/40">{pending.ref_code}</span>
                </div>
                <p className="mt-1 text-xs text-white/45">
                  {th
                    ? `฿${fmt(pending.receive_thb)} → ${pending.bank_name} · xxx${String(pending.account_no).slice(-4)} · ${pending.account_name}`
                    : `฿${fmt(pending.receive_thb)} to ${pending.bank_name} · xxx${String(pending.account_no).slice(-4)} · ${pending.account_name}`}
                </p>
              </div>

              <div className="px-5 py-5">
                <div className="grid gap-2 sm:grid-cols-4">
                  {steps.map((s, i) => {
                    const done = i === 0;
                    return (
                      <div key={s.en} className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${done ? "border-emerald-400/25 bg-emerald-500/[0.07]" : "border-white/8 bg-white/[0.02] text-white/40"}`}>
                        <s.icon className={`h-4 w-4 ${done ? "text-emerald-300" : "text-white/25"}`} />
                        <div>
                          <div className="font-semibold">{th ? s.th : s.en}</div>
                          <div className="text-[10px] text-white/35">{i === 0 ? fmtDateTime(pending.created_at, th ? "th-TH" : "en-GB") : th ? "รอ" : "waiting"}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 grid gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-xl border border-white/8 p-3">
                    <div className="text-white/40">{th ? "พอยต์ที่พักไว้" : "Points held"}</div>
                    <div className="mt-0.5 font-display text-base font-bold text-red-300">-{fmt(pending.points_spent)}</div>
                  </div>
                  <div className="rounded-xl border border-white/8 p-3">
                    <div className="text-white/40">{th ? "ยอดถอน" : "Amount"}</div>
                    <div className="mt-0.5 font-display text-base font-bold">฿{fmt(pending.amount_thb)}</div>
                  </div>
                  <div className="rounded-xl border border-white/8 p-3">
                    <div className="text-white/40">{th ? "รับสุทธิ" : "You receive"}</div>
                    <div className="mt-0.5 font-display text-base font-bold text-gold">฿{fmt(pending.receive_thb)}</div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => void cancel(pending)} disabled={busy}>
                    <XCircle className="h-4 w-4" /> {th ? "ยกเลิกคำขอ (พอยต์คืนทันที)" : "Cancel request (points refunded)"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void load()}>
                    <CalendarClock className="h-4 w-4" /> {th ? "รีเฟรชสถานะ" : "Refresh status"}
                  </Button>
                </div>
                <p className="mt-3 text-[11px] text-white/35">
                  {th
                    ? "ยกเลิกได้ตราบใดที่แอดมินยังไม่ได้โอนเงิน เมื่อยกเลิกแล้วพอยต์กลับเข้ากระเป๋าทันที"
                    : "You can cancel until an admin transfers the money. Cancelling returns the points instantly."}
                </p>
              </div>
            </Card>
          ) : (
            /* ── request form ─────────────────────────────────────── */
            <Card className="mt-4 p-5">
              <h2 className="font-display text-base font-bold">{th ? "สร้างคำขอถอนเงิน" : "New withdrawal request"}</h2>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-semibold text-white/50">{th ? "จำนวนเงินที่อยากได้ (บาท)" : "Amount you want (THB)"}</label>
                  <Input
                    className="mt-1.5 h-12 font-display text-lg"
                    inputMode="numeric"
                    value={thb}
                    onChange={(e) => setThb(e.target.value.replace(/[^\d]/g, ""))}
                    placeholder={`≥ ${fmt(min)}`}
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[min, 500, 1000, 5000].filter((v, i, a) => a.indexOf(v) === i && v <= effectiveMax).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setThb(String(v))}
                        className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/60 transition hover:border-gold/40 hover:text-gold"
                      >
                        ฿{fmt(v)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setThb(String(Math.max(0, effectiveMax)))}
                      className="rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1 text-[11px] font-semibold text-gold transition hover:bg-gold/20"
                    >
                      {th ? "ถอนสูงสุด" : "Max possible"}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-white/8 bg-black/25 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/45">{th ? "ใช้พอยต์" : "Points used"}</span>
                    <span className="font-display font-bold text-red-300">-{fmt(points)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs">
                    <span className="text-white/45">{th ? "ค่าธรรมเนียม" : "Fee"}</span>
                    <span className="font-semibold">฿{fmt(amount > 0 ? fee : 0)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-2 text-sm">
                    <span className="text-white/55">{th ? "รับสุทธิ" : "You receive"}</span>
                    <span className="font-display text-lg font-extrabold text-gold">฿{fmt(amount > 0 ? receive : 0)}</span>
                  </div>
                  <div className="mt-1.5 text-[10px] text-white/30">
                    {th ? `คงเหลือหลังถอน ${fmt(Math.max(0, balance - points))} พอยต์` : `Balance after: ${fmt(Math.max(0, balance - points))} pts`}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-semibold text-white/50">{th ? "ธนาคาร / วอลเล็ต" : "Bank / wallet"}</label>
                  <Select className="mt-1.5" value={bank} onChange={(e) => setBank(e.target.value)}>
                    {BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
                    <option value="__other">{th ? "อื่น ๆ (ระบุเอง)" : "Other (specify)"}</option>
                  </Select>
                  {bank === "__other" && (
                    <Input className="mt-2" value={otherBank} onChange={(e) => setOtherBank(e.target.value)} placeholder={th ? "ชื่อธนาคาร" : "Bank name"} />
                  )}
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-white/50">{th ? "เลขบัญชี" : "Account number"}</label>
                  <Input
                    className="mt-1.5"
                    inputMode="numeric"
                    value={accNo}
                    onChange={(e) => setAccNo(e.target.value.replace(/[^\d-]/g, ""))}
                    placeholder="xxx-x-xxxxx-x"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-white/50">
                    {th ? "ชื่อ-นามสกุลจริงของเจ้าของบัญชี (ต้องตรงกับบัญชีธนาคาร)" : "Real account holder name (must match the bank account)"}
                  </label>
                  <Input className="mt-1.5" value={accName} onChange={(e) => setAccName(e.target.value)} placeholder={th ? "นาย สมชาย ใจดี" : "Full name"} />
                </div>
              </div>

              {effectiveMax < min && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] p-3 text-[11px] text-white/50">
                  <Info className="h-4 w-4 shrink-0 text-white/35" />
                  <span>
                    {th
                      ? `พอยต์ในกระเป๋ายังไม่ถึงขั้นต่ำ (฿${fmt(min)} = ${fmt(min)} พอยต์) · ตอนนี้มี ${fmt(balance)} พอยต์`
                      : `Your balance is below the ฿${fmt(min)} minimum — you have ${fmt(balance)} points.`}
                  </span>
                  <Link href="/account/topup" className="font-semibold text-violet-300 hover:underline">
                    {th ? "เติมพอยต์" : "Top up"}
                  </Link>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button variant="gold" onClick={() => void submit()} loading={busy} disabled={!amount || amount < min || amount > effectiveMax}>
                  <Send className="h-4 w-4" /> {th ? "ส่งคำขอถอนเงิน" : "Submit request"}
                </Button>
                <span className="text-[11px] text-white/35">
                  {amount > effectiveMax
                    ? th ? `เกินยอดที่ถอนได้ (สูงสุด ฿${fmt(effectiveMax)})` : `Above your limit (max ฿${fmt(effectiveMax)})`
                    : amount < min && amount > 0
                      ? th ? `ขั้นต่ำ ฿${fmt(min)}` : `Minimum ฿${fmt(min)}`
                      : th ? "พอยต์ถูกพักทันทีที่ส่งคำขอ" : "Points are held as soon as you submit"}
                </span>
              </div>
            </Card>
          )}

          {/* ── history ─────────────────────────────────────────────── */}
          <h2 className="mt-8 font-display text-lg font-bold">{th ? "ประวัติการถอนเงิน" : "Withdrawal history"}</h2>
          {(rows ?? []).length === 0 ? (
            <Card className="mt-3 p-10 text-center text-sm text-white/40">
              {th ? "ยังไม่เคยถอนเงิน" : "No withdrawals yet."}
            </Card>
          ) : (
            <div className="mt-3 space-y-2">
              {(rows ?? []).map((r) => (
                <Card key={r.id} className="p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      r.status === "paid" ? "bg-emerald-500/15 text-emerald-400"
                        : r.status === "pending" ? "bg-amber-500/15 text-amber-300"
                        : r.status === "rejected" ? "bg-red-500/10 text-red-400"
                        : "bg-white/8 text-white/40"}`}>
                      {r.status === "paid" ? <BadgeCheck className="h-4 w-4" />
                        : r.status === "pending" ? <Clock className="h-4 w-4" />
                        : r.status === "rejected" ? <XCircle className="h-4 w-4" />
                        : <XCircle className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold text-gold">฿{fmt(r.receive_thb || r.amount_thb)}</span>
                        <Badge className={statusStyle[r.status]}>
                          {r.status === "paid" ? (th ? "โอนแล้ว" : "Paid")
                            : r.status === "pending" ? (th ? "รอดำเนินการ" : "Pending")
                            : r.status === "rejected" ? (th ? "ถูกปฏิเสธ" : "Rejected")
                            : (th ? "ยกเลิก" : "Cancelled")}
                        </Badge>
                        <span className="font-mono text-[10px] text-white/30">{r.ref_code}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-white/45">
                        {r.bank_name} · xxx{String(r.account_no).slice(-4)} · {r.account_name}
                      </div>
                      <div className="mt-0.5 text-[10px] text-white/30">
                        {th ? "ส่งคำขอ" : "Requested"} {fmtDateTime(r.created_at, th ? "th-TH" : "en-GB")}
                        {r.paid_at && <> · {th ? "โอนเมื่อ" : "paid"} {fmtDateTime(r.paid_at, th ? "th-TH" : "en-GB")}</>}
                        {" · "}{fmt(r.points_spent)} {th ? "พอยต์" : "pts"}
                        {Number(r.fee_thb) > 0 && <> · {th ? "ค่าธรรมเนียม" : "fee"} ฿{fmt(r.fee_thb)}</>}
                      </div>
                      {r.reject_reason && (
                        <div className="mt-1.5 rounded-lg border border-red-400/20 bg-red-500/[0.07] px-2.5 py-1.5 text-[11px] text-red-200/85">
                          {th ? "เหตุผล" : "Reason"}: {r.reject_reason} · {th ? "พอยต์คืนเข้ากระเป๋าแล้ว" : "points refunded"}
                        </div>
                      )}
                      {r.admin_note && r.status === "paid" && (
                        <div className="mt-1.5 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-white/50">
                          {th ? "ข้อความจากแอดมิน" : "Note from admin"}: {r.admin_note}
                        </div>
                      )}
                    </div>
                    {r.slip_path && (
                      <Button variant="ghost" size="sm" onClick={() => void openSlip(r)}>
                        <FileImage className="h-3.5 w-3.5" /> {th ? "ดูสลิปโอนเงิน" : "Transfer slip"}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      <Modal open={!!slipFor} onClose={() => setSlipFor(null)} wide>
        <div className="p-5">
          <h3 className="font-display text-lg font-bold">{th ? "สลิปการโอนเงินจากแอดมิน" : "Admin transfer slip"} · {slipFor?.ref_code}</h3>
          <div className="mt-3 flex min-h-64 items-center justify-center rounded-xl border border-white/10 bg-black/40">
            {slipUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={slipUrl} alt="transfer slip" className="max-h-[60dvh] w-auto rounded-lg" />
            ) : (
              <Skeleton className="h-64 w-48" />
            )}
          </div>
          <p className="mt-3 text-[11px] text-white/35">
            {th
              ? "ตรวจสอบชื่อ-เลขบัญชีและยอดเงินให้ตรง หากไม่ถูกต้องให้ติดต่อแอดมินทันที"
              : "Check the name, account number and amount. Contact an admin immediately if something is wrong."}
          </p>
        </div>
      </Modal>
    </div>
  );
}
