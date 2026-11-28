"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { fmt } from "@/lib/utils";
import { Flame } from "lucide-react";

export type Hit = {
  id: number;
  created_at: string;
  card_name: string;
  image_large: string | null;
  image_small: string | null;
  tier_name_th: string;
  tier_name_en: string;
  tier_color: string;
  player_name: string | null;
  pack_name: string;
  buyback_points: number | null;
};

export function LiveTicker({ initialHits = null }: { initialHits?: Hit[] | null }) {
  const { lang, t } = useI18n();
  const [hits, setHits] = useState<Hit[]>(initialHits ?? []);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const load = async () => {
      const { data } = await supabase
        .from("tcg_v_recent_hits")
        .select("id,created_at,card_name,image_large,image_small,tier_name_th,tier_name_en,tier_color,player_name,pack_name,buyback_points")
        .order("created_at", { ascending: false })
        .limit(16);
      if (mounted.current && data) setHits(data as Hit[]);
    };
    void load();
    const timer = setInterval(() => void load(), 25000);
    let ch: ReturnType<typeof supabase.channel> | null = null;
    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session || !mounted.current) return;
      ch = supabase
        .channel("live-hits")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "tcg_pull_items" }, () => void load())
        .subscribe();
    });
    return () => {
      mounted.current = false;
      clearInterval(timer);
      if (ch) void supabase.removeChannel(ch);
    };
  }, []);

  if (!hits.length) {
    return (
      <div className="rounded-2xl border border-white/8 bg-white/[0.02] px-4 py-6 text-center text-sm text-white/40">
        {lang === "th" ? "ยังไม่มีการเปิดซองใหญ่ ๆ — มาเป็นคนแรกกันเลย" : "No big hits yet — be the first."}
      </div>
    );
  }

  return (
    <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      {hits.map((h) => (
        <div
          key={h.id}
          className="group relative w-[132px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0d0f15] p-1.5 transition hover:border-white/25"
          style={{ boxShadow: `0 12px 34px -22px ${h.tier_color}` }}
        >
          <div className="relative aspect-[5/7] overflow-hidden rounded-md bg-[#0a0b10]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={h.image_small || h.image_large || ""}
              alt={h.card_name}
              loading="lazy"
              className="h-full w-full object-contain"
            />
            <div className="pointer-events-none absolute inset-0 holo-shine opacity-30" />
            <div
              className="absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide"
              style={{ background: `${h.tier_color}22`, color: h.tier_color, border: `1px solid ${h.tier_color}55` }}
            >
              {lang === "th" ? h.tier_name_th : h.tier_name_en}
            </div>
          </div>
          <div className="px-0.5 pt-1.5">
            <div className="truncate text-[11px] font-semibold text-white/85">{h.card_name}</div>
            <div className="mt-0.5 flex items-center justify-between text-[9px] text-white/40">
              <span className="truncate">{h.player_name || "Collector"}</span>
              <span className="flex items-center gap-0.5 text-gold/70">
                <Flame className="h-2.5 w-2.5" /> {fmt(h.buyback_points ?? 0)}
              </span>
            </div>
          </div>
        </div>
      ))}
      <div className="sr-only">{t("home.ticker")}</div>
    </div>
  );
}
