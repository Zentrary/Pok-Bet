"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Coins, Gift, Plus, ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton, Badge } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Ledger = {
  id: number;
  delta_points: number;
  balance_after: number;
  kind: string;
  note: string | null;
  created_at: string;
};

const kindLabel: Record<string, [string, string]> = {
  topup: ["เติมพอยต์", "Top-up"],
  bonus: ["โบนัส", "Bonus"],
  pack_open: ["เปิดซอง", "Pack open"],
  buyback: ["ขายคืน", "Buyback"],
  shipping_fee: ["ค่าจัดส่ง", "Shipping"],
  coupon: ["คูปอง", "Coupon"],
  admin_adjust: ["แอดมินปรับยอด", "Admin adjust"],
  refund: ["คืนเงิน", "Refund"],
};

export default function WalletPage() {
  const { t, lang } = useI18n();
  const { profile, balance, loading, refresh } = useAuth();
  const { push } = useToast();
  const [rows, setRows] = useState<Ledger[] | null>(null);
  const [notif, setNotif] = useState(0);
  const [code, setCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);

  useEffect(() => {
    if (!profile) return;
    const load = async () => {
      const [{ data: ledger }, { count }] = await Promise.all([
        supabase
          .from("tcg_ledger")
          .select("id,delta_points,balance_after,kind,note,created_at")
          .eq("user_id", profile.id)
          .order("created_at", { ascending: false })
          .limit(40),
        supabase.from("tcg_notifications").select("*", { count: "exact", head: true }).is("read_at", null),
      ]);
      setRows((ledger as Ledger[]) ?? []);
      setNotif(count ?? 0);
    };
    void load();
    const ch = supabase
      .channel("wallet-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "tcg_notifications", filter: `user_id=eq.${profile.id}` }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [profile]);

  const redeem = async () => {
    if (!code.trim() || !profile) return;
    setRedeeming(true);
    const { data, error } = await supabase.rpc("tcg_redeem_coupon", { p_code: code.trim() });
    setRedeeming(false);
    if (error) {
      const map: Record<string, string> = {
        COUPON_INVALID: lang === "th" ? "โค้ดไม่ถูกต้องหรือปิดใช้งาน" : "Invalid or inactive code",
        COUPON_EXPIRED: lang === "th" ? "โค้ดหมดอายุแล้ว" : "Coupon expired",
        COUPON_NOT_STARTED: lang === "th" ? "โค้ดยังไม่เริ่มใช้" : "Coupon not started",
        COUPON_EXHAUSTED: lang === "th" ? "โค้ดถูกใช้ครบแล้ว" : "Coupon fully redeemed",
        COUPON_ALREADY_USED: lang === "th" ? "คุณใช้โค้ดนี้แล้ว" : "You already used this code",
        COUPON_NOT_POINTS: lang === "th" ? "โค้ดนี้ไม่ใช่ประเภทพอยต์" : "Not a points coupon",
      };
      const key = Object.keys(map).find((k) => error.message.includes(k));
      push(key ? map[key] : error.message, "error");
      return;
    }
    push(lang === "th" ? `ใช้โค้ดสำเร็จ +${data?.points ?? 0} พอยต์` : `Redeemed +${data?.points ?? 0} pts`, "success");
    setCode("");
    await refresh();
    const { data: fresh } = await supabase
      .from("tcg_ledger")
      .select("id,delta_points,balance_after,kind,note,created_at")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(40);
    setRows((fresh as Ledger[]) ?? []);
  };

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-white/20" />
        <p className="mt-3 text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-5 inline-block">
          <Button>{t("nav.login")}</Button>
        </Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("wallet.title")}</h1>
          <p className="mt-1 text-sm text-white/45">
            {profile?.display_name || profile?.username} · @{profile?.username}
          </p>
        </div>
        {notif > 0 && <Badge className="border-violet/30 bg-violet/15 text-violet-200">{notif} {lang === "th" ? "แจ้งเตือนใหม่" : "new"}</Badge>}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-[1.3fr_1fr]">
        <Card className="relative overflow-hidden p-6">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gold/20 blur-3xl" />
          <div className="text-[11px] uppercase tracking-widest text-white/40">{t("wallet.balance")}</div>
          <div className="mt-2 flex items-center gap-2 font-display text-4xl font-extrabold">
            <Coins className="h-8 w-8 text-gold" />
            {loading ? <Skeleton className="h-10 w-32" /> : fmt(balance)}
          </div>
          <div className="mt-1 text-xs text-white/40">
            {lang === "th" ? "ใช้เปิดซองได้ทุกซอง" : "usable on every pack"} · {lang === "th" ? "ไม่มีวันหมดอายุ" : "never expires"}
          </div>
          <Link href="/account/topup" className="mt-5 inline-block">
            <Button variant="gold">
              <Plus className="h-4 w-4" /> {t("wallet.topup")}
            </Button>
          </Link>
        </Card>

        <div className="grid gap-3">
          <Link href="/account/vault">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("vault.title")}</div>
              <div className="text-xs text-white/40">{lang === "th" ? "ดูการ์ดทั้งหมดของคุณ" : "All your pulled cards"}</div>
            </Card>
          </Link>
          <Link href="/account/pokedex">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("pokedex.title")}</div>
              <div className="text-xs text-white/40">{lang === "th" ? "สะสมชุดไหนไปกี่ %" : "Collection completion per set"}</div>
            </Card>
          </Link>
          <Link href="/account/shipping">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("ship.title")}</div>
              <div className="text-xs text-white/40">{lang === "th" ? "ขอรับการ์ดจริง + ติดตามพัสดุ" : "Request physical cards & tracking"}</div>
            </Card>
          </Link>
          <Link href="/account/profile">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{lang === "th" ? "โปรไฟล์ของฉัน" : "My profile"}</div>
              <div className="text-xs text-white/40">{lang === "th" ? "แก้ไขรูปโปรไฟล์ ชื่อ ชื่อเล่น อายุ" : "Avatar, name, nickname & age"}</div>
            </Card>
          </Link>
        </div>
      </div>

      <Card className="mt-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
            <Gift className="h-4 w-4 text-gold" /> {lang === "th" ? "มีโค้ดส่วนลด/โค้ดพอยต์?" : "Have a coupon code?"}
          </div>
          <p className="mt-0.5 text-[11px] text-white/35">
            {lang === "th" ? "กรอกโค้ดเพื่อรับพอยต์เข้าถึงทันที" : "Redeem a code for instant points."}
          </p>
        </div>
        <Input
          className="h-10 w-full sm:w-52"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="TCGBET100"
        />
        <Button variant="gold" onClick={redeem} loading={redeeming} disabled={!code.trim()}>
          {lang === "th" ? "ใช้โค้ด" : "Redeem"}
        </Button>
      </Card>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-bold">{t("wallet.history")}</h2>
        {rows === null ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <Card className="p-8 text-center text-sm text-white/40">{t("wallet.nohistory")}</Card>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => {
              const label = kindLabel[r.kind] ?? [r.kind, r.kind];
              const positive = r.delta_points > 0;
              return (
                <Card key={r.id} className="flex items-center gap-3 p-3.5">
                  <div className={`flex h-9 w-9 items-center justify-center rounded-full ${positive ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/10 text-red-400"}`}>
                    {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{lang === "th" ? label[0] : label[1]}</div>
                    <div className="truncate text-[11px] text-white/40">{r.note || "—"}</div>
                  </div>
                  <div className="text-right">
                    <div className={`font-display text-sm font-bold ${positive ? "text-emerald-400" : "text-red-300"}`}>
                      {positive ? "+" : ""}
                      {fmt(r.delta_points)}
                    </div>
                    <div className="text-[10px] text-white/30">{new Date(r.created_at).toLocaleString(lang === "th" ? "th-TH" : "en-GB")}</div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
