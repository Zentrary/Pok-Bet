"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Banknote, Check, Clock, Copy, ImagePlus, QrCode, RefreshCw, Upload, X } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Badge, Skeleton } from "@/components/ui";
import { fmt, promptPayPayload, sha256Hex, timeLeft , fmtDateTime } from "@/lib/utils";

type Topup = {
  id: string;
  ref_code: string;
  amount_thb: number;
  points: number;
  bonus_points: number;
  status: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  slip_path: string | null;
  reject_reason: string | null;
  expires_at: string | null;
  created_at: string;
};

const presets = [100, 300, 500, 1000, 2000, 5000];

export default function TopupPage() {
  const { t, lang } = useI18n();
  const { profile, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const [amount, setAmount] = useState<number>(300);
  const [custom, setCustom] = useState("");
  const [active, setActive] = useState<Topup | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Topup[] | null>(null);
  /** clock for the payment countdown — without a ticking value it froze at "19:58" */
  const [clock, setClock] = useState<number>(() => Date.now());
  const [payName, setPayName] = useState("TCGBet");
  const [payId, setPayId] = useState("");
  /** the top-up band is a store setting; a hard-coded 20 blocked amounts the admin allows */
  const [band, setBand] = useState({ min: 20, max: 50000 });
  const fileRef = useRef<HTMLInputElement>(null);

  const loadList = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from("tcg_topups")
      .select("id,ref_code,amount_thb,points,bonus_points,status,slip_path,reject_reason,expires_at,created_at")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(20);
    setList((data as Topup[]) ?? []);
  }, [profile]);

  useDeferredEffect(() => loadList(), [loadList]);

  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .in("key", ["promptpay_name", "promptpay_id", "min_topup_thb", "max_topup_thb"])
      .then(({ data }) => {
        (data ?? []).forEach((row) => {
          const v = String(row.value ?? "").replace(/^"|"$/g, "");
          if (row.key === "promptpay_name" && v) setPayName(v);
          if (row.key === "promptpay_id") setPayId(v);
          if (row.key === "min_topup_thb" && Number(v) > 0) setBand((b) => ({ ...b, min: Number(v) }));
          if (row.key === "max_topup_thb" && Number(v) > 0) setBand((b) => ({ ...b, max: Number(v) }));
        });
      });
  }, [loadList]);

  useEffect(() => {
    if (!profile) return;
    const ch = supabase
      .channel("my-topups")
      .on("postgres_changes", { event: "*", schema: "public", table: "tcg_topups", filter: `user_id=eq.${profile.id}` }, () => {
        void loadList();
        void refresh();
      })
      .subscribe();
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      void supabase.removeChannel(ch);
      clearInterval(timer);
    };
  }, [profile, loadList, refresh]);

  const cancelTopup = async (row: Topup) => {
    const ok = await confirm({
      title: lang === "th" ? "ยกเลิกคำขอเติมเงินนี้?" : "Cancel this top-up request?",
      body:
        lang === "th"
          ? "ใช้เมื่อยังไม่ได้โอนเงินเท่านั้น — รายการจะหายจากคิวตรวจของแอดมินทันที"
          : "Only cancel if you have NOT transferred the money — the request leaves the staff queue immediately.",
      details: [{ label: row.ref_code, from: `฿${fmt(row.amount_thb)}`, to: lang === "th" ? "ยกเลิก" : "cancelled" }],
      confirmText: lang === "th" ? "ยกเลิกคำขอ" : "Cancel request",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc("tcg_cancel_topup", { p_id: row.id });
    setBusy(false);
    if (error) {
      push(
        error.message.includes("SLIP_ATTACHED")
          ? lang === "th"
            ? "แนบสลิปแล้ว = โอนเงินแล้ว ยกเลิกเองไม่ได้ กรุณาติดต่อแอดมิน"
            : "A slip is attached, so the money was sent — contact staff instead."
          : error.message.includes("BAD_STATUS")
            ? lang === "th"
              ? "รายการนี้ถูกดำเนินการไปแล้ว"
              : "This request was already processed."
            : error.message,
        "error",
      );
      return;
    }
    push(lang === "th" ? "ยกเลิกคำขอเติมเงินแล้ว" : "Top-up request cancelled", "success");
    if (active?.id === row.id) {
      setActive(null);
      setQr(null);
    }
    void loadList();
  };

  const createTopup = async () => {
    const value = custom ? Number(custom) : amount;
    if (!value || !Number.isFinite(value) || value <= 0) {
      push(lang === "th" ? "กรอกจำนวนเงิน" : "Enter an amount", "error");
      return;
    }
    if (value < band.min) {
      push(lang === "th" ? `ยอดขั้นต่ำ ${fmt(band.min)} บาท` : `Minimum ${fmt(band.min)} THB`, "error");
      return;
    }
    if (value > band.max) {
      push(lang === "th" ? `ยอดสูงสุด ${fmt(band.max)} บาท` : `Maximum ${fmt(band.max)} THB`, "error");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_create_topup", { p_amount: value, p_bonus: 0 });
    setBusy(false);
    if (error) {
      push(error.message.includes("TOPUP_RATE_LIMIT") ? (lang === "th" ? "สร้างรายการถี่เกินไป ลองใหม่ภายหลัง" : "Too many requests") : error.message, "error");
      return;
    }
    const payload = promptPayPayload(data.promptpay_id, value);
    const url = await QRCode.toDataURL(payload, { margin: 1, width: 480, color: { dark: "#0b0d13", light: "#ffffff" } });
    setQr(url);
    setActive({
      id: data.topup_id,
      ref_code: data.ref_code,
      amount_thb: value,
      points: data.points,
      bonus_points: data.bonus_points,
      status: "pending",
      slip_path: null,
      reject_reason: null,
      expires_at: data.expires_at,
      created_at: new Date().toISOString(),
    });
    void loadList();
  };

  const uploadSlip = async (file: File) => {
    if (!profile || !active) return;
    if (file.size > 5 * 1024 * 1024) {
      push(lang === "th" ? "ไฟล์ใหญ่เกิน 5MB" : "File exceeds 5MB", "error");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      push(lang === "th" ? "รองรับ JPG / PNG / WEBP" : "JPG, PNG or WEBP only", "error");
      return;
    }
    setBusy(true);
    const hash = await sha256Hex(file);
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${profile.id}/${active.id}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("slips").upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) {
      setBusy(false);
      push(upErr.message, "error");
      return;
    }
    const { error } = await supabase.rpc("tcg_attach_slip", {
      p_topup_id: active.id,
      p_path: path,
      p_hash: hash,
      p_slip_amount: active.amount_thb,
    });
    setBusy(false);
    if (error) {
      push(error.message.includes("SLIP_ALREADY_USED") ? (lang === "th" ? "สลิปนี้ถูกใช้แล้ว" : "This slip was already used") : error.message, "error");
      return;
    }
    push(t("topup.uploaded"), "success");
    setActive({ ...active, slip_path: path });
    void loadList();
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    push(lang === "th" ? "คัดลอกแล้ว" : "Copied", "success");
  };

  const resumeTopup = async (row: Topup) => {
    setActive(row);
    if (payId) {
      const payload = promptPayPayload(payId, row.amount_thb);
      const url = await QRCode.toDataURL(payload, { margin: 1, width: 480, color: { dark: "#0b0d13", light: "#ffffff" } });
      setQr(url);
    } else {
      setQr(null);
    }
  };

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block">
          <Button>{t("nav.login")}</Button>
        </Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold">{t("topup.title")}</h1>
        <Link
          href="/account/withdraw"
          className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/65 transition hover:border-gold/40 hover:text-gold"
        >
          <Banknote className="h-4 w-4" />
          {lang === "th" ? "อยากถอนเงินเป็นเงินสด?" : "Turn points into cash?"}
        </Link>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-widest text-white/40">{t("topup.amount")}</div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {presets.map((p) => (
              <button
                key={p}
                onClick={() => {
                  setAmount(p);
                  setCustom("");
                }}
                className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                  amount === p && !custom ? "border-gold/50 bg-gold/15 text-gold" : "border-white/10 bg-white/5 text-white/70 hover:border-white/25"
                }`}
              >
                ฿{fmt(p)}
              </button>
            ))}
          </div>
          <div className="mt-3">
            <Input
              type="number"
              min={band.min}
              max={band.max}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder={lang === "th" ? "หรือกรอกจำนวนเอง (บาท)" : "Or enter a custom amount"}
            />
          </div>
          <div className="mt-2 text-xs text-white/40">
            {lang === "th" ? "จะได้รับ" : "You receive"} <span className="font-semibold text-gold">{fmt(custom ? Number(custom) || 0 : amount)}</span> {t("common.points")}
          </div>
          <Button className="mt-4 w-full" onClick={createTopup} loading={busy}>
            <QrCode className="h-4 w-4" /> {t("topup.create")}
          </Button>

          <div className="mt-6 border-t border-white/8 pt-4">
            <div className="text-[11px] uppercase tracking-widest text-white/40">{lang === "th" ? "รายการล่าสุด" : "Recent top-ups"}</div>
            <div className="mt-2 space-y-2">
              {list === null ? (
                <Skeleton className="h-14 w-full" />
              ) : list.length === 0 ? (
                <div className="py-4 text-center text-xs text-white/35">{lang === "th" ? "ยังไม่มีรายการ" : "No top-ups yet"}</div>
              ) : (
                list.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/20 px-3 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-white/80">฿{fmt(row.amount_thb)}</div>
                      <div className="text-[10px] text-white/35">{row.ref_code} · {fmtDateTime(row.created_at, lang === "th" ? "th-TH" : "en-GB")}</div>
                    </div>
                    {row.status === "pending" && !row.slip_path ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          onClick={() => void resumeTopup(row)}
                          className="shrink-0 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
                        >
                          <ImagePlus className="mr-1 inline h-3 w-3" />
                          {lang === "th" ? "แนบสลิป" : "Attach slip"}
                        </button>
                        <button
                          onClick={() => void cancelTopup(row)}
                          className="shrink-0 rounded-lg border border-red-400/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-300 transition hover:bg-red-500/20"
                        >
                          <X className="mr-1 inline h-3 w-3" />
                          {lang === "th" ? "ยกเลิก" : "Cancel"}
                        </button>
                      </div>
                    ) : (
                      <Badge
                        className={
                          row.status === "approved"
                            ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                            : row.status === "pending"
                              ? "border-amber-400/30 bg-amber-500/10 text-amber-300"
                              : row.status === "cancelled"
                                ? "border-white/15 bg-white/5 text-white/45"
                                : "border-red-400/30 bg-red-500/10 text-red-300"
                        }
                      >
                        {row.status === "approved"
                          ? (lang === "th" ? "อนุมัติแล้ว" : "Approved")
                          : row.status === "pending"
                            ? (lang === "th" ? "รอตรวจสอบ" : "Pending")
                            : row.status === "rejected"
                              ? (lang === "th" ? "ถูกปฏิเสธ" : "Rejected")
                              : row.status === "cancelled"
                                ? (lang === "th" ? "ยกเลิกแล้ว" : "Cancelled")
                                : (lang === "th" ? "หมดอายุ" : "Expired")}
                      </Badge>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </Card>

        <Card className="relative overflow-hidden p-5">
          {!active ? (
            <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5">
                <QrCode className="h-7 w-7 text-white/30" />
              </div>
              <p className="mt-3 max-w-xs text-sm text-white/40">
                {lang === "th" ? "กรอกจำนวนเงินแล้วกดสร้าง QR — ระบบจะสร้าง PromptPay พร้อมยอดที่ต้องโอนเป๊ะ ๆ" : "Pick an amount to generate an exact-amount PromptPay QR."}
              </p>
            </div>
          ) : (
            <div className="text-center">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-white/50">{active.ref_code}</span>
                {active.expires_at && (
                  <span className="flex items-center gap-1 text-amber-300/80">
                    <Clock className="h-3 w-3" /> {timeLeft(active.expires_at, clock)}
                  </span>
                )}
              </div>
              {qr && (
                <div className="mx-auto mt-3 w-full max-w-[240px] rounded-2xl bg-white p-3">
                  
                  <img src={qr} alt="PromptPay QR" className="h-auto w-full" />
                </div>
              )}
              <div className="mt-3 text-sm font-semibold text-white/80">
                {lang === "th" ? "ยอดที่ต้องโอน" : "Amount"} ฿{fmt(active.amount_thb)}
              </div>
              <div className="mt-0.5 text-xs text-white/40">
                {lang === "th" ? `จะได้รับ ${fmt(active.points)} พอยต์` : `${fmt(active.points)} points`}
              </div>

              <div className="mt-4 rounded-xl border border-white/8 bg-black/25 p-3 text-left text-[11px] text-white/50">
                <div className="flex items-center justify-between">
                  <span>{lang === "th" ? "พร้อมเพย์" : "PromptPay"}</span>
                  <button onClick={() => void copy(String(active.ref_code))} className="flex items-center gap-1 text-violet-300">
                    <Copy className="h-3 w-3" /> {active.ref_code}
                  </button>
                </div>
                <div className="mt-1">{lang === "th" ? "ชื่อบัญชี" : "Account name"}: {payName}</div>
                {payId && <div className="mt-1">{lang === "th" ? "พร้อมเพย์" : "PromptPay"}: {payId}</div>}
                <div className="mt-1">{lang === "th" ? "หมายเหตุ" : "Reference"}: {profile.username}</div>
              </div>

              {active.slip_path ? (
                <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
                  <Check className="h-4 w-4" /> {t("topup.uploaded")}
                </div>
              ) : (
                <div className="mt-4">
                  <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 text-left text-[11px] leading-relaxed text-amber-200">
                    <ImagePlus className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{lang === "th" ? "ต้องอัปโหลดรูปสลิปหลังโอนเงินทุกครั้ง — แอดมินจะอนุมัติพอยต์ได้ก็ต่อเมื่อมีสลิปแนบเท่านั้น" : "Upload your transfer slip after paying — staff can only approve top-ups that have a slip attached."}</span>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadSlip(f);
                    }}
                  />
                  <Button className="w-full" variant="gold" onClick={() => fileRef.current?.click()} loading={busy}>
                    <Upload className="h-4 w-4" /> {lang === "th" ? "อัปโหลดรูปสลิป" : "Upload slip"}
                  </Button>
                  <Button className="mt-2 w-full" variant="danger" onClick={() => void cancelTopup(active)} loading={busy}>
                    <X className="h-4 w-4" /> {lang === "th" ? "ยกเลิกคำขอเติมเงินนี้" : "Cancel this top-up request"}
                  </Button>
                  <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-white/35">
                    <ImagePlus className="h-3 w-3" /> JPG / PNG / WEBP ≤ 5MB · {lang === "th" ? "ยกเลิกได้ตราบใดที่ยังไม่ได้แนบสลิป" : "cancel anytime before attaching a slip"}
                  </p>
                </div>
              )}
              <button
                onClick={() => {
                  setActive(null);
                  setQr(null);
                  void loadList();
                }}
                className="mt-3 flex items-center justify-center gap-1 text-[11px] text-white/40 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" /> {lang === "th" ? "สร้างรายการใหม่" : "New top-up"}
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
