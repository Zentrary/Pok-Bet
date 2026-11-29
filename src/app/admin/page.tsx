"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Stat, Badge } from "@/components/ui";
import { fmt } from "@/lib/utils";
import { ArrowRight } from "lucide-react";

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

export default function AdminHome() {
  const { t, lang } = useI18n();
  const [d, setD] = useState<Dash | null>(null);
  const [w, setW] = useState<WStats | null>(null);

  useEffect(() => {
    void supabase.rpc("tcg_admin_dashboard").then(({ data }) => setD(data as Dash));
    void supabase.rpc("tcg_admin_withdrawal_stats").then(({ data }) => setW(data as WStats));
  }, []);

  if (!d)
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
      </div>
    );

  const rtp = d.points_spent_30d > 0 ? (d.points_paid_30d / d.points_spent_30d) * 100 : 0;
  const max = Math.max(1, ...d.daily.map((x) => Math.max(Number(x.topup), Number(x.opens) * 10)));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">{t("admin.dash")}</h1>
        <div className="flex gap-2">
          {d.pending_slips > 0 && (
            <Link href="/admin/topups">
              <Badge className="border-amber-400/30 bg-amber-500/10 text-amber-300">{d.pending_slips} {lang === "th" ? "สลิปรอตรวจ" : "slips pending"}</Badge>
            </Link>
          )}
          {(w?.pending ?? 0) > 0 && (
            <Link href="/admin/withdrawals">
              <Badge className="border-violet/30 bg-violet/15 text-violet-200">{w!.pending} {lang === "th" ? "คำขอถอนรอโอน" : "withdrawals pending"}</Badge>
            </Link>
          )}
          {d.shipping_queue > 0 && (
            <Link href="/admin/shipping">
              <Badge className="border-cyan/30 bg-cyan/10 text-cyan">{d.shipping_queue} {lang === "th" ? "รอแพ็ก" : "to pack"}</Badge>
            </Link>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("admin.kpi.revenue")} value={`฿${fmt(d.revenue_today)}`} hint={`7d ฿${fmt(d.revenue_7d)} · 30d ฿${fmt(d.revenue_30d)}`} accent="text-emerald-400" />
        <Stat label={t("admin.kpi.opens")} value={fmt(d.opens_today)} hint={`${fmt(d.opens_total)} ${lang === "th" ? "ซองทั้งหมด" : "all-time"}`} />
        <Stat label={t("admin.kpi.pending")} value={fmt(d.pending_slips)} hint={lang === "th" ? "รออนุมัติ" : "awaiting review"} accent={d.pending_slips ? "text-amber-400" : ""} />
        <Stat label={t("admin.kpi.ship")} value={fmt(d.shipping_queue)} hint={lang === "th" ? "รอแพ็ก/กำลังแพ็ก" : "requested/packing"} />
        <Stat label={t("admin.kpi.rtp")} value={`${rtp.toFixed(1)}%`} hint={`${lang === "th" ? "จ่ายคืน" : "paid"} ${fmt(d.points_paid_30d)} / ${lang === "th" ? "ใช้" : "spent"} ${fmt(d.points_spent_30d)}`} accent={rtp > 85 ? "text-red-400" : rtp > 65 ? "text-amber-400" : "text-emerald-400"} />
        <Stat label={t("admin.kpi.users")} value={fmt(d.members)} hint={`${fmt(d.cards_in_vault)} ${lang === "th" ? "การ์ดในคลัง" : "cards vaulted"}`} />
        <Stat label={t("admin.kpi.float")} value={fmt(d.points_float)} hint={lang === "th" ? "พอยต์ที่ลูกค้าถืออยู่" : "customer balances"} />
        <Stat label={lang === "th" ? "รายได้รวม" : "Lifetime revenue"} value={`฿${fmt(d.revenue_total)}`} accent="text-gold" />
        <Stat
          label={t("admin.kpi.withdraw")}
          value={fmt(w?.pending ?? 0)}
          hint={`฿${fmt(w?.pending_amount ?? 0)} · ${lang === "th" ? "โอนวันนี้" : "paid today"} ฿${fmt(w?.paid_amount_today ?? 0)}`}
          accent={(w?.pending ?? 0) > 0 ? "text-violet-300" : ""}
        />
        <Stat
          label={lang === "th" ? "เงินถอนโอนแล้ว (30 วัน)" : "Withdrawn (30d)"}
          value={`฿${fmt(w?.paid_amount_30d ?? 0)}`}
          hint={`${lang === "th" ? "รวมตลอดกาล" : "all-time"} ฿${fmt(w?.paid_amount_total ?? 0)}`}
        />
      </div>

      <Card className="mt-4 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="font-display text-sm font-semibold">{lang === "th" ? "แนวโน้ม 14 วัน" : "14-day trend"}</div>
          <div className="flex items-center gap-3 text-[10px] text-white/40">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-400" /> {lang === "th" ? "เติมเงิน (บาท)" : "Top-up (THB)"}</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-violet" /> {lang === "th" ? "ซองที่เปิด" : "Packs"}</span>
          </div>
        </div>
        <div className="flex h-40 items-end gap-1.5">
          {d.daily.map((row) => (
            <div key={row.day} className="group flex flex-1 flex-col items-center gap-1">
              <div className="flex h-32 w-full items-end justify-center gap-0.5">
                <div className="w-1/2 rounded-t bg-emerald-400/70 transition group-hover:bg-emerald-400" style={{ height: `${(Number(row.topup) / max) * 100}%` }} />
                <div className="w-1/2 rounded-t bg-violet/70 transition group-hover:bg-violet" style={{ height: `${(Number(row.opens) / max) * 100}%` }} />
              </div>
              <span className="text-[8px] text-white/30">{String(row.day).slice(5)}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[
          { href: "/admin/topups", th: "อนุมัติการเติมเงิน", en: "Approve top-ups" },
          { href: "/admin/withdrawals", th: "อนุมัติการถอนเงิน", en: "Approve withdrawals" },
          { href: "/admin/rates", th: "ปรับเรตดรอป & ดู RTP", en: "Tune drop rates & RTP" },
          { href: "/admin/sync", th: "ซิงก์ชุดการ์ดใหม่", en: "Sync new sets" },
        ].map((item) => (
          <Link key={item.href} href={item.href} className="group">
            <Card className="flex items-center justify-between p-4 text-sm transition hover:border-white/25">
              {lang === "th" ? item.th : item.en}
              <ArrowRight className="h-4 w-4 text-white/30 transition group-hover:translate-x-0.5 group-hover:text-white/70" />
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
