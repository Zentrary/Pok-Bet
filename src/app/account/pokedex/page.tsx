"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Skeleton } from "@/components/ui";

type Row = { set_id: string; owned_distinct: number; total_owned: number; set_total: number; set_name?: string; series?: string };

export default function PokedexPage() {
  const { lang, t } = useI18n();
  const { profile } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    if (!profile) return;
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_set_progress")
        .select("set_id,owned_distinct,total_owned,set_total")
        .eq("user_id", profile.id)
        .order("owned_distinct", { ascending: false })
        .limit(200);
      const progress = (data as Row[]) ?? [];
      if (!progress.length) {
        setRows([]);
        return;
      }
      const { data: sets } = await supabase
        .from("tcg_sets")
        .select("id,name,series_id")
        .in("id", progress.map((r) => r.set_id));
      const map = new Map((sets ?? []).map((s) => [s.id, s]));
      setRows(progress.map((r) => ({ ...r, set_name: map.get(r.set_id)?.name, series: map.get(r.set_id)?.series_id ?? undefined })));
    };
    void load();
  }, [profile]);

  if (!profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-sm text-white/50">{lang === "th" ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-4 inline-block"><Button>{t("nav.login")}</Button></Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-2xl font-extrabold">{t("pokedex.title")}</h1>
      <p className="mt-1 text-sm text-white/45">
        {lang === "th" ? "ความคืบหน้าการสะสมการ์ดในแต่ละชุด (นับใบที่ไม่ซ้ำ)" : "Unique cards collected per set."}
      </p>

      {rows === null ? (
        <div className="mt-6 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : rows.length === 0 ? (
        <Card className="mt-8 p-12 text-center text-sm text-white/40">
          {lang === "th" ? "ยังไม่มีการ์ดในคลัง เปิดซองเพื่อเริ่มสะสม" : "No cards yet — open a pack to start."}
          <div className="mt-4"><Link href="/packs"><Button variant="gold">{t("home.cta")}</Button></Link></div>
        </Card>
      ) : (
        <div className="mt-6 space-y-2">
          {rows.map((r) => {
            const pct = Math.min(100, Math.round((r.owned_distinct / Math.max(1, r.set_total)) * 100));
            return (
              <Card key={r.set_id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{r.set_name || r.set_id}</div>
                    <div className="text-[11px] text-white/40">
                      {r.owned_distinct}/{r.set_total} {lang === "th" ? "ใบไม่ซ้ำ" : "unique"} · {r.total_owned} {lang === "th" ? "ใบทั้งหมด" : "total"}
                    </div>
                  </div>
                  <div className="font-display text-lg font-bold text-violet-300">{pct}%</div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8">
                  <div className="h-full rounded-full bg-gradient-to-r from-violet to-cyan" style={{ width: `${pct}%` }} />
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
