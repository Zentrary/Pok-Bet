"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  Clock,
  Coins,
  Gift,
  History,
  Layers,
  Plus,
  ShieldCheck,
  Trophy,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton, Badge } from "@/components/ui";
import { fmt , fmtDateTime } from "@/lib/utils";

type Ledger = {
  id: number;
  delta_points: number;
  balance_after: number;
  kind: string;
  note: string | null;
  created_at: string;
};

type Dash = {
  balance: number;
  lifetime_topped_up: number;
  tx_count: number;
  tx_count_30d: number;
  in_30d: number;
  out_30d: number;
  in_all: number;
  out_all: number;
  kinds: Record<string, { all: number; d30: number; n: number }>;
  series: { d: string; in: number; out: number }[];
  vault: { cards: number; value: number; sold: number; shipping: number; chase: number };
  withdrawals: { pending: number; pending_amount: number; paid: number; paid_amount: number; rejected: number; cancelled: number };
  topups: { pending: number; approved: number; approved_thb: number };
  vault_rank: number;
  recent: Ledger[];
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
  withdrawal_hold: ["พักยอดรอถอน", "Withdrawal hold"],
  withdrawal_refund: ["คืนยอดถอน", "Withdrawal refund"],
};

function Tile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: string;
}) {
  return (
    <Card className="p-3.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40">
        <Icon className={`h-3.5 w-3.5 ${tone}`} /> {label}
      </div>
      <div className={`mt-1.5 font-display text-xl font-extrabold ${tone}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-white/35">{hint}</div>}
    </Card>
  );
}

export default function WalletPage() {
  const { t, lang } = useI18n();
  const { profile, balance, loading, refresh } = useAuth();
  const { push } = useToast();
  const [dash, setDash] = useState<Dash | null>(null);
  const [notif, setNotif] = useState(0);
  const [code, setCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const th = lang === "th";

  const load = useCallback(async () => {
    if (!profile) return;
    const [{ data }, { count }] = await Promise.all([
      supabase.rpc("tcg_wallet_dashboard"),
      supabase.from("tcg_notifications").select("*", { count: "exact", head: true }).is("read_at", null),
    ]);
    setDash((data as Dash) ?? null);
    setNotif(count ?? 0);
  }, [profile]);

  useDeferredEffect(() => load(), [load]);

  useEffect(() => {
    if (!profile) return;
    const ch = supabase
      .channel("wallet-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "tcg_notifications", filter: `user_id=eq.${profile.id}` }, () => void load())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tcg_ledger", filter: `user_id=eq.${profile.id}` }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [profile, load]);

  const redeem = async () => {
    if (!code.trim() || !profile) return;
    setRedeeming(true);
    const { data, error } = await supabase.rpc("tcg_redeem_coupon", { p_code: code.trim() });
    setRedeeming(false);
    if (error) {
      const map: Record<string, string> = {
        COUPON_INVALID: th ? "โค้ดไม่ถูกต้องหรือปิดใช้งาน" : "Invalid or inactive code",
        COUPON_EXPIRED: th ? "โค้ดหมดอายุแล้ว" : "Coupon expired",
        COUPON_NOT_STARTED: th ? "โค้ดยังไม่เริ่มใช้" : "Coupon not started",
        COUPON_EXHAUSTED: th ? "โค้ดถูกใช้ครบแล้ว" : "Coupon fully redeemed",
        COUPON_ALREADY_USED: th ? "คุณใช้โค้ดนี้แล้ว" : "You already used this code",
        COUPON_NOT_POINTS: th ? "โค้ดนี้ไม่ใช่ประเภทพอยต์" : "Not a points coupon",
      };
      const key = Object.keys(map).find((k) => error.message.includes(k));
      push(key ? map[key] : error.message, "error");
      return;
    }
    push(th ? `ใช้โค้ดสำเร็จ +${data?.points ?? 0} พอยต์` : `Redeemed +${data?.points ?? 0} pts`, "success");
    setCode("");
    await Promise.all([refresh(), load()]);
  };

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-white/20" />
        <p className="mt-3 text-sm text-white/50">{th ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-5 inline-block">
          <Button>{t("nav.login")}</Button>
        </Link>
      </div>
    );

  const series = dash?.series ?? [];
  const peak = Math.max(1, ...series.map((s) => Math.max(Number(s.in) || 0, Number(s.out) || 0)));
  const kinds = Object.entries(dash?.kinds ?? {})
    .map(([k, v]) => ({ k, all: Number(v.all) || 0, d30: Number(v.d30) || 0, n: Number(v.n) || 0 }))
    .filter((x) => x.all !== 0 || x.d30 !== 0)
    .sort((a, b) => Math.abs(b.all) - Math.abs(a.all));

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("wallet.title")}</h1>
          <p className="mt-1 text-sm text-white/45">
            {profile?.display_name || profile?.username} · @{profile?.username}
          </p>
        </div>
        {notif > 0 && <Badge className="border-violet/30 bg-violet/15 text-violet-200">{notif} {th ? "แจ้งเตือนใหม่" : "new"}</Badge>}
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
            {th ? "ใช้เปิดซองได้ทุกซอง" : "usable on every pack"} · {th ? "ไม่มีวันหมดอายุ" : "never expires"}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/account/topup">
              <Button variant="gold">
                <Plus className="h-4 w-4" /> {t("wallet.topup")}
              </Button>
            </Link>
            <Link href="/account/withdraw">
              <Button variant="outline">
                <Banknote className="h-4 w-4" /> {th ? "ถอนเงิน" : "Withdraw"}
              </Button>
            </Link>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
          <Link href="/account/vault">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("vault.title")}</div>
              <div className="text-xs text-white/40">{th ? "ดูการ์ดทั้งหมดของคุณ" : "All your pulled cards"}</div>
            </Card>
          </Link>
          <Link href="/account/history">
            <Card className="p-4 transition hover:border-white/20">
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <History className="h-4 w-4 text-white/40" /> {th ? "ประวัติพอยต์ทั้งหมด" : "Full point history"}
              </div>
              <div className="text-xs text-white/40">{th ? "ค้น ย้อนดู และกรองรายการ" : "Search, filter & page back"}</div>
            </Card>
          </Link>
          <Link href="/account/pokedex">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("pokedex.title")}</div>
              <div className="text-xs text-white/40">{th ? "สะสมชุดไหนไปกี่ %" : "Collection completion per set"}</div>
            </Card>
          </Link>
          <Link href="/account/shipping">
            <Card className="p-4 transition hover:border-white/20">
              <div className="text-sm font-semibold">{t("ship.title")}</div>
              <div className="text-xs text-white/40">{th ? "ขอรับการ์ดจริง + ติดตามพัสดุ" : "Request physical cards & tracking"}</div>
            </Card>
          </Link>
        </div>
      </div>

      <Card className="mt-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
            <Gift className="h-4 w-4 text-gold" /> {th ? "มีโค้ดส่วนลด/โค้ดพอยต์?" : "Have a coupon code?"}
          </div>
          <p className="mt-0.5 text-[11px] text-white/35">
            {th ? "กรอกโค้ดเพื่อรับพอยต์เข้าถึงทันที" : "Redeem a code for instant points."}
          </p>
        </div>
        <Input
          className="h-10 w-full sm:w-52"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="TCGBET100"
        />
        <Button variant="gold" onClick={redeem} loading={redeeming} disabled={!code.trim()}>
          {th ? "ใช้โค้ด" : "Redeem"}
        </Button>
      </Card>

      {/* ── dashboard ─────────────────────────────────────────────── */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold">{th ? "ภาพรวมกระเป๋าพอยต์" : "Wallet dashboard"}</h2>
        <span className="text-[11px] text-white/35">
          {dash ? `${fmt(dash.tx_count)} ${th ? "รายการทั้งหมด" : "transactions all-time"}` : ""}
        </span>
      </div>

      {dash === null ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
      ) : (
        <>
          {(dash.topups.pending > 0 || dash.withdrawals.pending > 0) && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {dash.topups.pending > 0 && (
                <Link href="/account/topup">
                  <Card className="flex items-center gap-3 border-amber-400/25 bg-amber-500/[0.07] p-3.5">
                    <Clock className="h-5 w-5 shrink-0 text-amber-300" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-semibold text-amber-200">
                        {th ? `สลิปเติมเงิน ${dash.topups.pending} รายการรอตรวจสอบ` : `${dash.topups.pending} top-up slip(s) awaiting review`}
                      </div>
                      <div className="text-white/40">{th ? "แตะเพื่อดูสถานะ" : "Tap to see the status"}</div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-white/25" />
                  </Card>
                </Link>
              )}
              {dash.withdrawals.pending > 0 && (
                <Link href="/account/withdraw">
                  <Card className="flex items-center gap-3 border-violet/30 bg-violet/[0.08] p-3.5">
                    <Banknote className="h-5 w-5 shrink-0 text-violet-200" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="font-semibold text-violet-100">
                        {th
                          ? `คำขอถอน ฿${fmt(dash.withdrawals.pending_amount)} กำลังดำเนินการ`
                          : `Withdrawal of ฿${fmt(dash.withdrawals.pending_amount)} in progress`}
                      </div>
                      <div className="text-white/40">{th ? "พอยต์ถูกพักไว้แล้ว" : "Points are on hold"}</div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-white/25" />
                  </Card>
                </Link>
              )}
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile icon={ArrowDownLeft} tone="text-emerald-400" label={th ? "ได้มา 30 วัน" : "Earned 30d"} value={`+${fmt(dash.in_30d)}`} hint={`${fmt(dash.tx_count_30d)} ${th ? "รายการ" : "entries"}`} />
            <Tile icon={ArrowUpRight} tone="text-red-300" label={th ? "ใช้ไป 30 วัน" : "Spent 30d"} value={`-${fmt(dash.out_30d)}`} hint={`${th ? "รวมตั้งแต่เริ่ม" : "all-time"} -${fmt(dash.out_all)}`} />
            <Tile icon={Wallet} tone="text-gold" label={th ? "เติมสะสม" : "Topped up"} value={`฿${fmt(dash.topups.approved_thb || dash.lifetime_topped_up)}`} hint={`${dash.topups.approved} ${th ? "สลิปผ่าน" : "approved slips"}`} />
            <Tile icon={Layers} label={th ? "มูลค่าคลัง" : "Vault value"} value={fmt(dash.vault.value)} hint={`${fmt(dash.vault.cards)} ${th ? "ใบในคลัง" : "cards held"} · ${fmt(dash.vault.chase)} secret+`} />
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-[1.4fr_1fr]">
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-white/65">{th ? "พอยต์เข้า-ออก 14 วันล่าสุด" : "Points in / out — last 14 days"}</div>
                <div className="flex items-center gap-2 text-[10px] text-white/40">
                  <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-emerald-400/80" />{th ? "เข้า" : "in"}</span>
                  <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-red-400/70" />{th ? "ออก" : "out"}</span>
                </div>
              </div>
              <div className="mt-4 flex h-32 items-end gap-1.5">
                {series.map((s) => {
                  const inn = Number(s.in) || 0;
                  const out = Number(s.out) || 0;
                  return (
                    <div key={s.d} className="group relative flex flex-1 flex-col items-center justify-end gap-0.5">
                      <div className="flex w-full flex-1 flex-col justify-end gap-0.5">
                        {inn > 0 && (
                          <div
                            className="w-full rounded-t bg-emerald-400/75 transition group-hover:bg-emerald-300"
                            style={{ height: `${Math.max(3, (inn / peak) * 100)}%` }}
                          />
                        )}
                        {out > 0 && (
                          <div
                            className="w-full rounded-b bg-red-400/60 transition group-hover:bg-red-300"
                            style={{ height: `${Math.max(3, (out / peak) * 100)}%` }}
                          />
                        )}
                        {inn === 0 && out === 0 && <div className="h-0.5 w-full rounded bg-white/10" />}
                      </div>
                      <span className="text-[8px] text-white/25">{s.d.slice(8, 10)}</span>
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#0b0d13] px-2 py-1 text-[10px] group-hover:block">
                        <span className="text-white/45">{s.d.slice(5).replace("-", "/")}</span>
                        <span className="ml-1.5 text-emerald-300">+{fmt(inn)}</span>
                        <span className="ml-1 text-red-300">-{fmt(out)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-xs font-semibold text-white/65">{th ? "แยกตามประเภท" : "By type"}</div>
              <div className="mt-3 space-y-2">
                {kinds.length === 0 && <div className="text-xs text-white/35">{t("wallet.nohistory")}</div>}
                {kinds.slice(0, 7).map((k) => {
                  const label = kindLabel[k.k] ?? [k.k, k.k];
                  const positive = k.all > 0;
                  return (
                    <div key={k.k} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 truncate text-white/55">{th ? label[0] : label[1]}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/6">
                        <div
                          className={positive ? "h-full rounded-full bg-emerald-400/70" : "h-full rounded-full bg-red-400/60"}
                          style={{ width: `${Math.min(100, (Math.abs(k.all) / Math.max(1, Math.abs(kinds[0].all))) * 100)}%` }}
                        />
                      </div>
                      <span className={`w-20 shrink-0 text-right font-semibold ${positive ? "text-emerald-300" : "text-red-300"}`}>
                        {positive ? "+" : ""}{fmt(k.all)}
                      </span>
                      <span className="w-10 shrink-0 text-right text-[10px] text-white/25">×{fmt(k.n)}</span>
                    </div>
                  );
                })}
              </div>
              <Link href="/leaderboard" className="mt-4 flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.03] p-2.5 text-xs transition hover:border-white/20">
                <Trophy className="h-4 w-4 text-gold" />
                <span className="text-white/60">{th ? "อันดับกระดานผู้นำของคุณ" : "Your leaderboard rank"}</span>
                <span className="ml-auto font-display font-bold text-gold">#{fmt(dash.vault_rank)}</span>
              </Link>
            </Card>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold">{th ? "รายการล่าสุด" : "Latest activity"}</h2>
            <Link href="/account/history">
              <Button variant="ghost" size="sm">
                <History className="h-4 w-4" /> {th ? "ดูประวัติทั้งหมด" : "View full history"}
              </Button>
            </Link>
          </div>
          {dash.recent.length === 0 ? (
            <Card className="mt-3 p-8 text-center text-sm text-white/40">{t("wallet.nohistory")}</Card>
          ) : (
            <div className="mt-3 space-y-2">
              {dash.recent.map((r) => {
                const label = kindLabel[r.kind] ?? [r.kind, r.kind];
                const positive = r.delta_points > 0;
                return (
                  <Card key={r.id} className="flex items-center gap-3 p-3">
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${positive ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/10 text-red-400"}`}>
                      {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{th ? label[0] : label[1]}</div>
                      <div className="truncate text-[11px] text-white/35">{r.note || "—"}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={`font-display text-sm font-bold ${positive ? "text-emerald-400" : "text-red-300"}`}>
                        {positive ? "+" : ""}{fmt(r.delta_points)}
                      </div>
                      <div className="text-[10px] text-white/25">{fmtDateTime(r.created_at, th ? "th-TH" : "en-GB")}</div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
