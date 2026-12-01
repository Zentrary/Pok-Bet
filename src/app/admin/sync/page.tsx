"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useState } from "react";
import { CheckCircle2, Database, DownloadCloud, Layers, Loader2, RefreshCw, TriangleAlert, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Skeleton, Stat } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Job = { id: number; purpose: string; ref: string | null; status: string; err: string | null; created_at: string; processed_at: string | null };
type Counts = { series: number; sets: number; cards: number; imaged: number; packs: number; pool: number };

const QUEUE_LIMIT = 25;

function statusTone(status: string) {
  if (status === "done") return "border-emerald-400/30 bg-emerald-500/10 text-emerald-300";
  if (status === "error") return "border-red-400/30 bg-red-500/10 text-red-300";
  if (status === "pending") return "border-amber-300/30 bg-amber-400/10 text-amber-200";
  return "text-white/70";
}

export default function AdminSync() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [{ count: series }, { count: sets }, { count: cards }, { count: imaged }, { count: packs }, { count: pool }, { data: queue }] =
      await Promise.all([
        supabase.from("tcg_series").select("*", { count: "exact", head: true }),
        supabase.from("tcg_sets").select("*", { count: "exact", head: true }),
        supabase.from("tcg_cards").select("*", { count: "exact", head: true }),
        supabase.from("tcg_cards").select("*", { count: "exact", head: true }).not("image_small", "is", null),
        supabase.from("tcg_packs").select("*", { count: "exact", head: true }),
        supabase.from("tcg_pack_pool").select("*", { count: "exact", head: true }),
        supabase.from("tcg_net_queue").select("id,purpose,ref,status,err,created_at,processed_at").order("id", { ascending: false }).limit(QUEUE_LIMIT),
      ]);
    setCounts({ series: series ?? 0, sets: sets ?? 0, cards: cards ?? 0, imaged: imaged ?? 0, packs: packs ?? 0, pool: pool ?? 0 });
    setJobs((queue as Job[]) ?? []);
    setLoading(false);
  }, []);

  useDeferredEffect(() => load(), [load]);

  /** every pipeline step goes through one staff-guarded RPC (the individual sync
   *  functions are no longer callable by a player account at all) */
  const run = async (label: string, fn: string) => {
    setBusy(fn);
    const { data, error } = await supabase.rpc("tcg_admin_sync", { p_step: fn });
    setBusy(null);
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    const result = (data as { result?: unknown } | null)?.result;
    push(`${label}: ${lang === "th" ? "เสร็จแล้ว" : "done"} ${JSON.stringify(result ?? {}).slice(0, 120)}`, "success");
    void load();
  };

  const steps = [
    { key: "pull", label: lang === "th" ? "ดึงผลลัพธ์จากคิว" : "Pull responses", icon: DownloadCloud },
    { key: "series_and_sets", label: lang === "th" ? "ดึงรายชื่อซีรีส์/ชุด" : "Fetch series & sets", icon: Layers },
    { key: "ingest_sets", label: lang === "th" ? "บันทึกชุด + โลโก้" : "Ingest sets & logos", icon: Database },
    { key: "ingest_details", label: lang === "th" ? "บันทึกการ์ด + รูป" : "Ingest cards & art", icon: Database },
    { key: "ingest_rarity", label: lang === "th" ? "อัปเดต rarity" : "Enrich rarity", icon: Wand2 },
    { key: "finalize_cards", label: lang === "th" ? "จัด tier + ราคาขายคืน" : "Finalize tiers & buyback", icon: Wand2 },
    { key: "build_packs", label: lang === "th" ? "สร้างซองจากชุดใหม่" : "Build packs", icon: Layers },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold">{t("admin.sync")}</h1>
        <Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> {lang === "th" ? "รีเฟรช" : "Refresh"}</Button>
      </div>

      {!counts ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label={lang === "th" ? "ซีรีส์" : "Series"} value={fmt(counts.series)} />
          <Stat label={lang === "th" ? "ชุด" : "Sets"} value={fmt(counts.sets)} />
          <Stat label={lang === "th" ? "การ์ด" : "Cards"} value={fmt(counts.cards)} />
          <Stat label={lang === "th" ? "มีรูป" : "With art"} value={`${Math.round((counts.imaged / Math.max(1, counts.cards)) * 100)}%`} hint={fmt(counts.imaged)} accent="text-emerald-400" />
          <Stat label={lang === "th" ? "ซอง" : "Packs"} value={fmt(counts.packs)} />
          <Stat label={lang === "th" ? "พูล" : "Pool rows"} value={fmt(counts.pool)} />
        </div>
      )}

      {/* Equal-height columns: the pipeline card scrolls internally when it has more steps than
          the queue list, so neither panel can push the other one taller. */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <Card className="flex h-[420px] min-h-0 flex-col p-5 lg:h-[600px]">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="font-display text-sm font-semibold">{lang === "th" ? "ขั้นตอนซิงก์" : "Sync pipeline"}</div>
            <Badge>{steps.length}</Badge>
          </div>
          <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
            {steps.map((s, idx) => (
              <div key={s.key} className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/20 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] text-white/50">{idx + 1}</span>
                  <s.icon className="h-3.5 w-3.5 shrink-0 text-white/40" />
                  <span className="truncate">{s.label}</span>
                </div>
                <Button size="sm" variant="ghost" className="h-8 shrink-0 px-3 text-[11px]" onClick={() => void run(s.label, s.key)} loading={busy === s.key}>
                  Run
                </Button>
              </div>
            ))}
          </div>
          <p className="mt-3 shrink-0 border-t border-white/6 pt-2 text-[11px] leading-relaxed text-white/30">
            {lang === "th"
              ? "ระบบใช้ pg_net ยิง request แบบ async — กดขั้นถัดไปหลังผ่านไป ~5 วินาที ถ้าคิวค้างให้กด “ดึงผลลัพธ์จากคิว” ซ้ำ"
              : "pg_net is async — wait ~5s between steps. If a job stalls, press “Pull responses” again."}
          </p>
        </Card>

        <Card className="flex h-[420px] min-h-0 flex-col p-5 lg:h-[600px]">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="font-display text-sm font-semibold">{lang === "th" ? "คิวคำขอ (ล่าสุด)" : "Request queue"}</div>
            <Badge>{jobs.length}</Badge>
          </div>
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
            {loading ? (
              <div className="space-y-1.5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
            ) : jobs.length === 0 ? (
              <div className="flex h-full min-h-32 items-center justify-center text-xs text-white/35">
                {lang === "th" ? "ยังไม่มีงาน" : "No jobs yet"}
              </div>
            ) : (
              <ul className="space-y-1">
                {jobs.map((j) => (
                  <li key={j.id} className="flex items-center gap-2 rounded-lg border border-white/6 bg-black/20 px-2.5 py-2">
                    {j.status === "done" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                    ) : j.status === "error" ? (
                      <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-red-400/80" />
                    ) : (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-300/70" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px] text-white/65">{j.purpose}</div>
                      <div className="truncate text-[10px] text-white/30">
                        {j.ref ?? "-"} · {new Date(j.created_at).toLocaleTimeString(lang === "th" ? "th-TH" : "en-GB")}
                      </div>
                      {j.err && <div className="truncate text-[10px] text-red-300/70">{j.err}</div>}
                    </div>
                    <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[9px] font-medium ${statusTone(j.status)}`}>{j.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
