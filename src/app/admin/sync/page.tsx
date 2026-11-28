"use client";
import { useCallback, useEffect, useState } from "react";
import { Database, DownloadCloud, Layers, RefreshCw, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Skeleton, Stat } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Job = { id: number; purpose: string; ref: string | null; status: string; err: string | null; created_at: string; processed_at: string | null };
type Counts = { series: number; sets: number; cards: number; imaged: number; packs: number; pool: number };

export default function AdminSync() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ count: series }, { count: sets }, { count: cards }, { count: imaged }, { count: packs }, { count: pool }, { data: queue }] =
      await Promise.all([
        supabase.from("tcg_series").select("*", { count: "exact", head: true }),
        supabase.from("tcg_sets").select("*", { count: "exact", head: true }),
        supabase.from("tcg_cards").select("*", { count: "exact", head: true }),
        supabase.from("tcg_cards").select("*", { count: "exact", head: true }).not("image_small", "is", null),
        supabase.from("tcg_packs").select("*", { count: "exact", head: true }),
        supabase.from("tcg_pack_pool").select("*", { count: "exact", head: true }),
        supabase.from("tcg_net_queue").select("id,purpose,ref,status,err,created_at,processed_at").order("id", { ascending: false }).limit(25),
      ]);
    setCounts({ series: series ?? 0, sets: sets ?? 0, cards: cards ?? 0, imaged: imaged ?? 0, packs: packs ?? 0, pool: pool ?? 0 });
    setJobs((queue as Job[]) ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (label: string, fn: string, args?: Record<string, unknown>) => {
    setBusy(fn);
    const { data, error } = await supabase.rpc(fn, args ?? {});
    setBusy(null);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(`${label}: ${lang === "th" ? "เริ่มทำงานแล้ว" : "started"} ${JSON.stringify(data ?? {}).slice(0, 120)}`, "success");
    void load();
  };

  const steps = [
    { key: "tcg_sync_pull", label: lang === "th" ? "ดึงผลลัพธ์จากคิว" : "Pull responses", icon: DownloadCloud },
    { key: "tcg_sync_series_and_sets", label: lang === "th" ? "ดึงรายชื่อซีรีส์/ชุด" : "Fetch series & sets", icon: Layers },
    { key: "tcg_sync_ingest_sets", label: lang === "th" ? "บันทึกชุด + โลโก้" : "Ingest sets & logos", icon: Database },
    { key: "tcg_sync_ingest_details", label: lang === "th" ? "บันทึกการ์ด + รูป" : "Ingest cards & art", icon: Database },
    { key: "tcg_sync_ingest_rarity", label: lang === "th" ? "อัปเดต rarity" : "Enrich rarity", icon: Wand2 },
    { key: "tcg_sync_finalize_cards", label: lang === "th" ? "จัด tier + ราคาขายคืน" : "Finalize tiers & buyback", icon: Wand2 },
    { key: "tcg_sync_build_packs", label: lang === "th" ? "สร้างซองจากชุดใหม่" : "Build packs", icon: Layers },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.sync")}</h1>
          <p className="mt-1 text-xs text-white/45">
            {lang === "th" ? "แค็ตตาล็อกจริงจาก TCGdex — รันตามลำดับแล้วรอไม่กี่วินาทีต่อขั้น" : "Real TCGdex catalog. Run steps in order, wait a few seconds each."}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> {lang === "th" ? "รีเฟรช" : "Refresh"}</Button>
      </div>

      {!counts ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label={lang === "th" ? "ซีรีส์" : "Series"} value={fmt(counts.series)} />
          <Stat label={lang === "th" ? "ชุด" : "Sets"} value={fmt(counts.sets)} />
          <Stat label={lang === "th" ? "การ์ด" : "Cards"} value={fmt(counts.cards)} />
          <Stat label={lang === "th" ? "มีรูป" : "With art"} value={`${Math.round((counts.imaged / Math.max(1, counts.cards)) * 100)}%`} hint={fmt(counts.imaged)} accent="text-emerald-400" />
          <Stat label={lang === "th" ? "ซอง" : "Packs"} value={fmt(counts.packs)} />
          <Stat label={lang === "th" ? "พูล" : "Pool rows"} value={fmt(counts.pool)} />
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <Card className="p-5">
          <div className="font-display text-sm font-semibold">{lang === "th" ? "ขั้นตอนซิงก์" : "Sync pipeline"}</div>
          <div className="mt-3 space-y-2">
            {steps.map((s, idx) => (
              <div key={s.key} className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/20 px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[10px] text-white/50">{idx + 1}</span>
                  <s.icon className="h-3.5 w-3.5 text-white/40" />
                  {s.label}
                </div>
                <Button size="sm" variant="ghost" onClick={() => void run(s.label, s.key)} loading={busy === s.key}>
                  Run
                </Button>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-white/30">
            {lang === "th"
              ? "ระบบใช้ pg_net ยิง request แบบ async — กดขั้นถัดไปหลังผ่านไป ~5 วินาที ถ้าคิวค้างให้กด “ดึงผลลัพธ์จากคิว” ซ้ำ"
              : "pg_net is async — wait ~5s between steps. If a job stalls, press “Pull responses” again."}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div className="font-display text-sm font-semibold">{lang === "th" ? "คิวคำขอ (ล่าสุด)" : "Request queue"}</div>
            <Badge>{jobs.length}</Badge>
          </div>
          <div className="mt-3 max-h-96 space-y-1.5 overflow-y-auto">
            {jobs.length === 0 && <div className="py-4 text-center text-xs text-white/35">{lang === "th" ? "ยังไม่มีงาน" : "No jobs yet"}</div>}
            {jobs.map((j) => (
              <div key={j.id} className="rounded-lg border border-white/6 bg-black/20 px-2.5 py-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-white/60">{j.purpose}</span>
                  <Badge className={j.status === "done" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300 text-[9px]" : j.status === "error" ? "border-red-400/30 bg-red-500/10 text-red-300 text-[9px]" : "text-[9px]"}>
                    {j.status}
                  </Badge>
                </div>
                <div className="truncate text-[10px] text-white/30">{j.ref ?? "-"} · {new Date(j.created_at).toLocaleTimeString(lang === "th" ? "th-TH" : "en-GB")}</div>
                {j.err && <div className="truncate text-[10px] text-red-300/70">{j.err}</div>}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
