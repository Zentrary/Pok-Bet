"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Badge } from "@/components/ui";
import { fmt } from "@/lib/utils";
import {
  ArrowRight,
  Banknote,
  Clock3,
  Coins,
  Layers,
  PackageOpen,
  Percent,
  Settings2,
  Truck,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";

type Dash = {
  revenue_today: number;
  revenue_7d: number;
  revenue_30d: number;
  revenue_total: number;
  opens_today: number;
  opens_total: number;
  pending_slips: number;
  shipping_queue: number;
  members: number;
  points_float: number;
  points_spent_30d: number;
  points_paid_30d: number;
  cards_in_vault: number;
  daily: { day: string; topup: number; opens: number }[];
};

type WStats = { pending: number; pending_amount: number; paid_today: number; paid_amount_today: number; paid_amount_30d: number; paid_amount_total: number };

/** Admin dashboard (Round 50 redesign): hero KPIs, money flow, then operations. */
export default function AdminHome() {
  const { t, lang } = useI18n();
  const th = lang === "th";
  const [d, setD] = useState<Dash | null>(null);
  const [w, setW] = useState<WStats | null>(null);

  useEffect(() => {
    void supabase.rpc("tcg_admin_dashboard").then(({ data }) => setD(data as Dash));
    void supabase.rpc("tcg_admin_withdrawal_stats").then(({ data }) => setW(data as WStats));
  }, []);

  if (!d)
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );

  const rtp = d.points_spent_30d > 0 ? (d.points_paid_30d / d.points_spent_30d) * 100 : 0;
  const max = Math.max(1, ...d.daily.map((x) => Math.max(Number(x.topup), Number(x.opens) * 10)));
  const today = new Date().toLocaleDateString(th ? "th-TH" : "en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  const hero = [
    {
      icon: Banknote,
      label: t("admin.kpi.revenue"),
      value: `฿${fmt(d.revenue_today)}`,
      sub: `7 ${th ? "วัน" : "d"} ฿${fmt(d.revenue_7d)} · 30 ${th ? "วัน" : "d"} ฿${fmt(d.revenue_30d)}`,
      accent: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
      glow: "bg-emerald-400/15",
    },
    {
      icon: PackageOpen,
      label: t("admin.kpi.opens"),
      value: fmt(d.opens_today),
      sub: `${fmt(d.opens_total)} ${th ? "ซองทั้งหมด" : "all-time"}`,
      accent: "border-violet/30 bg-violet/15 text-violet-200",
      glow: "bg-violet/20",
    },
    {
      icon: Coins,
      label: t("admin.kpi.float"),
      value: fmt(d.points_float),
      sub: th ? "พอยต์ที่ลูกค้าถืออยู่" : "customer balances",
      accent: "border-gold/30 bg-gold/10 text-gold",
      glow: "bg-gold/15",
    },
    {
      icon: Users,
      label: t("admin.kpi.users"),
      value: fmt(d.members),
      sub: `${fmt(d.cards_in_vault)} ${th ? "การ์ดในคลัง" : "cards vaulted"}`,
      accent: "border-cyan/25 bg-cyan/10 text-cyan",
      glow: "bg-cyan/15",
    },
  ];

  const ops = [
    { icon: Clock3, label: t("admin.kpi.pending"), value: fmt(d.pending_slips), href: "/admin/topups", alert: d.pending_slips > 0 },
    { icon: Truck, label: t("admin.kpi.ship"), value: fmt(d.shipping_queue), href: "/admin/shipping", alert: d.shipping_queue > 0 },
    { icon: Wallet, label: t("admin.kpi.withdraw"), value: fmt(w?.pending ?? 0), href: "/admin/withdrawals", alert: (w?.pending ?? 0) > 0 },
    { icon: TrendingUp, label: th ? "รายได้รวม" : "Lifetime revenue", value: `฿${fmt(d.revenue_total)}`, href: "/admin/topups", alert: false },
    { icon: Banknote, label: th ? "ถอนโอนแล้ว 30 วัน" : "Withdrawn (30d)", value: `฿${fmt(w?.paid_amount_30d ?? 0)}`, href: "/admin/withdrawals", alert: false },
    { icon: Layers, label: th ? "การ์ดในคลังทั้งหมด" : "Cards in vaults", value: fmt(d.cards_in_vault), href: "/admin/users", alert: false },
  ];

  return (
    <div>
      {/* header + pending queues */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.dash")}</h1>
          <p className="mt-0.5 text-[11px] text-white/35">{today}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.pending_slips > 0 && (
            <Link href="/admin/topups">
              <Badge className="border-amber-400/30 bg-amber-500/10 text-amber-300">
                {d.pending_slips} {th ? "สลิปรอตรวจ" : "slips pending"}
              </Badge>
            </Link>
          )}
          {(w?.pending ?? 0) > 0 && (
            <Link href="/admin/withdrawals">
              <Badge className="border-violet/30 bg-violet/15 text-violet-200">
                {w!.pending} {th ? "คำขอถอนรอโอน" : "withdrawals pending"}
              </Badge>
            </Link>
          )}
          {d.shipping_queue > 0 && (
            <Link href="/admin/shipping">
              <Badge className="border-cyan/30 bg-cyan/10 text-cyan">
                {d.shipping_queue} {th ? "รอแพ็ก" : "to pack"}
              </Badge>
            </Link>
          )}
        </div>
      </div>

      {/* hero KPIs */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {hero.map((kpi) => (
          <Card key={kpi.label} className="relative overflow-hidden p-4">
            <div className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl ${kpi.glow}`} aria-hidden />
            <div className="relative flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">{kpi.label}</span>
              <span className={`flex h-8 w-8 items-center justify-center rounded-lg border ${kpi.accent}`}>
                <kpi.icon className="h-4 w-4" />
              </span>
            </div>
            <div className="relative mt-2 font-display text-[26px] font-black leading-none tabular-nums text-white">{kpi.value}</div>
            <div className="relative mt-1.5 text-[10.5px] tabular-nums text-white/40">{kpi.sub}</div>
          </Card>
        ))}
      </div>

      {/* trend + RTP */}
      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="font-display text-sm font-semibold">{th ? "แนวโน้ม 14 วัน" : "14-day trend"}</div>
            <div className="flex items-center gap-3 text-[10px] text-white/40">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-emerald-400" /> {th ? "เติมเงิน (บาท)" : "Top-up (THB)"}
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-violet" /> {th ? "ซองที่เปิด" : "Packs"}
              </span>
            </div>
          </div>
          <div className="flex h-40 items-end gap-1.5">
            {d.daily.map((row) => (
              <div key={row.day} className="group flex flex-1 flex-col items-center gap-1" title={`${row.day} · ฿${fmt(Number(row.topup))} · ${fmt(Number(row.opens))}`}>
                <div className="flex h-32 w-full items-end justify-center gap-0.5">
                  <div
                    className="w-1/2 rounded-t bg-gradient-to-t from-emerald-500/50 to-emerald-300 transition group-hover:brightness-125"
                    style={{ height: `${Math.max(2, (Number(row.topup) / max) * 100)}%` }}
                  />
                  <div
                    className="w-1/2 rounded-t bg-gradient-to-t from-violet/60 to-[#9d7bff] transition group-hover:brightness-125"
                    style={{ height: `${Math.max(2, (Number(row.opens) * 10 / max) * 100)}%` }}
                  />
                </div>
                <span className="text-[8px] tabular-nums text-white/30">{String(row.day).slice(5)}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col p-5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
              <Percent className="h-3.5 w-3.5" /> {t("admin.kpi.rtp")}
            </span>
            <span className={`font-display text-xl font-black tabular-nums ${rtp > 85 ? "text-red-400" : rtp > 65 ? "text-amber-300" : "text-emerald-300"}`}>
              {rtp.toFixed(1)}%
            </span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`h-full rounded-full transition-all duration-700 ${rtp > 85 ? "bg-red-400" : rtp > 65 ? "bg-amber-300" : "bg-emerald-400"}`}
              style={{ width: `${Math.min(100, rtp)}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-[10px] tabular-nums text-white/35">
            <span>{th ? "จ่ายคืน 30 วัน" : "paid · 30d"}</span>
            <span>
              {fmt(d.points_paid_30d)} / {fmt(d.points_spent_30d)}
            </span>
          </div>

          <div className="mt-5 space-y-2.5 border-t border-white/[0.06] pt-4 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-white/40">{th ? "ถอนรอโอน" : "Withdrawals pending"}</span>
              <span className="font-bold tabular-nums text-white/80">
                {fmt(w?.pending ?? 0)} · ฿{fmt(w?.pending_amount ?? 0)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-white/40">{th ? "โอนวันนี้" : "Paid today"}</span>
              <span className="font-bold tabular-nums text-white/80">฿{fmt(w?.paid_amount_today ?? 0)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-white/40">{th ? "ถอนรวมตลอดกาล" : "Withdrawn all-time"}</span>
              <span className="font-bold tabular-nums text-white/80">฿{fmt(w?.paid_amount_total ?? 0)}</span>
            </div>
          </div>

          <Link
            href="/admin/rates"
            className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/12 px-3 py-2 text-xs font-semibold text-white/70 transition hover:bg-white/[0.06] hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5" /> {th ? "ปรับเรตดรอป & RTP" : "Drop rates & RTP"}
          </Link>
        </Card>
      </div>

      {/* operations */}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ops.map((op) => (
          <Link key={op.label} href={op.href} className="group">
            <Card className="flex items-center gap-3 p-4 transition hover:border-white/25">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                  op.alert ? "border-amber-400/30 bg-amber-400/10 text-amber-300" : "border-white/10 bg-white/[0.04] text-white/50"
                }`}
              >
                <op.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40">{op.label}</span>
                <span className="block font-display text-lg font-extrabold leading-tight tabular-nums text-white/90">{op.value}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-white/25 transition group-hover:translate-x-0.5 group-hover:text-white/70" />
            </Card>
          </Link>
        ))}
      </div>

      {/* quick actions */}
      <div className="mt-3 flex flex-wrap gap-2">
        {[
          { href: "/admin/topups", th: "อนุมัติการเติมเงิน", en: "Approve top-ups" },
          { href: "/admin/withdrawals", th: "อนุมัติการถอนเงิน", en: "Approve withdrawals" },
          { href: "/admin/games", th: "ตั้งค่าเกม", en: "Game settings" },
          { href: "/admin/sync", th: "ซิงก์ชุดการ์ดใหม่", en: "Sync new sets" },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/65 transition hover:border-white/25 hover:text-white"
          >
            {th ? item.th : item.en}
            <ArrowRight className="h-3 w-3 text-white/30" />
          </Link>
        ))}
      </div>
    </div>
  );
}
