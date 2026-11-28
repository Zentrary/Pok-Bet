"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Badge } from "@/components/ui";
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

export default function LiveView({ initialRows = null }: { initialRows?: Hit[] | null }) {
  const { lang } = useI18n();
  const [rows, setRows] = useState<Hit[] | null>(initialRows);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_recent_hits")
        .select("id,created_at,card_name,image_small,tier_name_th,tier_name_en,tier_color,player_name,pack_name")
        .order("created_at", { ascending: false })
        .limit(60);
      if (data) setRows(data as Hit[]);
    };
    void load();
    const timer = setInterval(() => void load(), 20000);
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </span>
        <h1 className="font-display text-2xl font-extrabold">{lang === "th" ? "เปิดล่าสุดทั้งระบบ" : "Live pulls"}</h1>
      </div>
      <p className="mt-1 text-sm text-white/45">
        {lang === "th" ? "การ์ดที่ผู้เล่นเปิดได้แบบเรียลไทม์" : "Real-time pulls from all players."}
      </p>

      {rows === null ? (
        <div className="mt-6 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-6 p-12 text-center text-sm text-white/40">
          {lang === "th" ? "ยังไม่มีการเปิดซอง — มาเป็นคนแรก!" : "No pulls yet — be the first!"}
          <div className="mt-4"><Link href="/packs" className="text-violet-300 underline">{lang === "th" ? "เลือกซอง" : "Browse packs"}</Link></div>
        </Card>
      ) : (
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          {rows.map((h) => (
            <Card key={h.id} className="flex items-center gap-3 p-3">
              <div className="h-16 w-12 shrink-0 overflow-hidden rounded border" style={{ borderColor: `${h.tier_color ?? "#666"}66` }}>
                {h.image_small && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={h.image_small} alt={h.card_name} className="h-full w-full object-contain" loading="lazy" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{h.card_name}</div>
                <div className="truncate text-[11px] text-white/40">
                  @{h.player_name ?? "player"} · {h.pack_name ?? "—"}
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <Badge className="border-transparent px-1.5 py-0 text-[9px]" >
                    <span style={{ color: h.tier_color ?? "#aaa" }}>{lang === "th" ? h.tier_name_th : h.tier_name_en}</span>
                  </Badge>
                  <span className="text-[10px] text-white/25">{new Date(h.created_at).toLocaleTimeString(lang === "th" ? "th-TH" : "en-GB")}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
