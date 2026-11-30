"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Radio, Timer, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Badge } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { fmt } from "@/lib/utils";

export type Hit = {
  id: number;
  created_at: string;
  card_name: string;
  image_small: string | null;
  tier_name_th: string | null;
  tier_name_en: string | null;
  tier_color: string | null;
  player_name: string | null;
  pack_name: string | null;
};

const REFRESH_MS = 15000;
const COLUMNS = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

function timeAgo(iso: string, th: boolean) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return th ? "เมื่อครู่" : "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return th ? `${m} นาทีที่แล้ว` : `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return th ? `${h} ชม.ที่แล้ว` : `${h}h ago`;
  return th ? `${Math.floor(h / 24)} วันที่แล้ว` : `${Math.floor(h / 24)}d ago`;
}

function TierChip({ hit, th }: { hit: Hit; th: boolean }) {
  const color = hit.tier_color ?? "#8B93A7";
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-[2px] text-[9px] font-black uppercase tracking-wider backdrop-blur"
      style={{ borderColor: `${color}66`, background: `${color}22`, color }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{(th ? hit.tier_name_th : hit.tier_name_en) ?? "—"}</span>
    </span>
  );
}

export default function LiveView({ initialRows = null }: { initialRows?: Hit[] | null }) {
  const { lang } = useI18n();
  const th = lang === "th";
  const [rows, setRows] = useState<Hit[] | null>(initialRows);
  const [now, setNow] = useState(0);

  // A ticking `now` (the render-time call to Date.now() was a purity violation) that also keeps
  // the 24h counter honest while the page sits open.
  useDeferredEffect(() => {
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_recent_hits")
        .select("id,created_at,card_name,image_small,tier_name_th,tier_name_en,tier_color,player_name,pack_name")
        .order("created_at", { ascending: false })
        .limit(90);
      if (data) setRows(data as Hit[]);
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    let ch: ReturnType<typeof supabase.channel> | null = null;
    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      ch = supabase
        .channel("live-pulls")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "tcg_pull_items" }, () => void load())
        .subscribe();
    });
    return () => {
      clearInterval(timer);
      if (ch) void supabase.removeChannel(ch);
    };
  }, []);

  const list = useMemo(() => rows ?? [], [rows]);
  const [latest, ...rest] = list;
  // window computed from the ticking clock above — never from Date.now() during render
  const stats = useMemo(() => {
    const cutoff = (now || 0) - 86400_000;
    const last24h = now === 0 ? 0 : list.filter((r) => new Date(r.created_at).getTime() >= cutoff).length;
    const players = new Set(list.map((r) => r.player_name ?? "?")).size;
    return { last24h, players };
  }, [list, now]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400" />
          </span>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{th ? "เปิดล่าสุดทั้งระบบ" : "Live pulls"}</h1>
          <Badge className="border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
            <Radio className="mr-1 h-3 w-3" /> LIVE
          </Badge>
        </div>
        <div className="flex items-center gap-2 text-xs text-white/45">
          <Badge>{fmt(list.length)} {th ? "ฮิตล่าสุด" : "recent hits"}</Badge>
          <Badge>
            <Timer className="mr-1 h-3 w-3" /> {fmt(stats.last24h)} {th ? "ใน 24 ชม." : "in 24h"}
          </Badge>
          <Badge>
            <Users className="mr-1 h-3 w-3" /> {fmt(stats.players)} {th ? "ผู้เล่น" : "players"}
          </Badge>
        </div>
      </div>

      {rows === null ? (
        <div className={`mt-6 grid gap-3 ${COLUMNS}`}>
          {Array.from({ length: 15 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[5/7] w-full rounded-xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <Card className="mt-6 p-12 text-center text-sm text-white/40">
          {th ? "ยังไม่มีการเปิดซอง — มาเป็นคนแรก!" : "No pulls yet — be the first!"}
          <div className="mt-4">
            <Link href="/packs" className="text-violet-300 underline">
              {th ? "เลือกซอง" : "Browse packs"}
            </Link>
          </div>
        </Card>
      ) : (
        <>
          {/* spotlight: the newest pull, big */}
          <div
            className="relative mt-5 overflow-hidden rounded-2xl border p-4 sm:p-5"
            style={{
              borderColor: `${latest.tier_color ?? "#7c5cff"}55`,
              background: `linear-gradient(115deg, ${latest.tier_color ?? "#7c5cff"}1f, rgba(10,12,20,0.6) 45%, rgba(10,12,20,0.2))`,
            }}
          >
            <div className="flex items-center gap-4 sm:gap-6">
              <div
                className="relative w-24 shrink-0 overflow-hidden rounded-xl border sm:w-32 md:w-36"
                style={{ borderColor: `${latest.tier_color ?? "#7c5cff"}88`, boxShadow: `0 18px 50px -22px ${latest.tier_color ?? "#7c5cff"}` }}
              >
                <CardImage src={latest.image_small} alt={latest.card_name} className="rounded-xl" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300">
                    {th ? "ล่าสุด" : "Latest"}
                  </span>
                  <TierChip hit={latest} th={th} />
                  <span className="text-[10px] text-white/35">{timeAgo(latest.created_at, th)}</span>
                </div>
                <div className="mt-1.5 truncate font-display text-xl font-extrabold sm:text-2xl">{latest.card_name}</div>
                <div className="mt-1 truncate text-xs text-white/50">
                  @{latest.player_name ?? "player"} · {latest.pack_name ?? "—"}
                </div>
              </div>
            </div>
          </div>

          {/* dense grid */}
          <div className={`mt-4 grid gap-2.5 ${COLUMNS}`}>
            {rest.map((h, i) => (
              <div
                key={h.id}
                className="group relative overflow-hidden rounded-xl border bg-black/25 transition-transform duration-200 hover:z-10 hover:scale-[1.04] focus-within:z-10 focus-within:scale-[1.04]"
                style={{
                  borderColor: `${h.tier_color ?? "#666"}44`,
                  animation: `float-up 380ms cubic-bezier(.2,.8,.2,1) ${Math.min(i * 14, 420)}ms both`,
                }}
              >
                <CardImage src={h.image_small} alt={h.card_name} className="rounded-none" />
                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-1 p-1.5">
                  <TierChip hit={h} th={th} />
                  <span className="shrink-0 rounded-full bg-black/65 px-1.5 py-[2px] text-[9px] font-semibold tabular-nums text-white/60 backdrop-blur">
                    {timeAgo(h.created_at, th)}
                  </span>
                </div>
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 px-2 pb-1.5 pt-6"
                  style={{ background: "linear-gradient(0deg,rgba(0,0,0,0.92) 20%,rgba(0,0,0,0.5) 60%,transparent)" }}
                >
                  <div className="truncate text-[11px] font-semibold text-white">{h.card_name}</div>
                  <div className="truncate text-[9px] text-white/45">
                    @{h.player_name ?? "player"} · {h.pack_name ?? "—"}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-center text-[11px] text-white/30">
            {th ? "อัปเดตอัตโนมัติทุก 15 วินาที + ทันทีเมื่อมีการเปิดใหม่" : "Auto-refreshes every 15s + instantly on new pulls"}
          </p>
        </>
      )}
    </div>
  );
}
