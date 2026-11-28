"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Coins, Layers, Package, Sparkles, ShieldCheck, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Skeleton } from "@/components/ui";
import { PackCard, type PackRow } from "@/components/pack-card";
import { PackCover } from "@/components/pack-cover";
import { toCover } from "@/components/pack-card";
import { LiveTicker, type Hit as LiveHit } from "@/components/ticker";
import { fmt } from "@/lib/utils";

export default function HomeView({
  initialPacks = null,
  initialStats = null,
  initialHits = null,
}: {
  initialPacks?: PackRow[] | null;
  initialStats?: { packs: number; cards: number; sets: number } | null;
  initialHits?: LiveHit[] | null;
}) {
  const { t, lang } = useI18n();
  const [packs, setPacks] = useState<PackRow[] | null>(initialPacks);
  const [stats, setStats] = useState({
    packs: initialStats?.packs ?? 0,
    cards: initialStats?.cards ?? 0,
    sets: initialStats?.sets ?? 0,
  });

  useEffect(() => {
    const load = async () => {
      // Server already rendered real content — only refresh in the background.
      const { data } = await supabase
        .from("tcg_v_packs")
        .select("id,slug,name,name_en,price_points,cards_per_pack,status,cover_mode,cover_url,set_logo,set_symbol,hero_image,hero_name,series_name,release_date,is_featured,sort_order")
        .eq("status", "active")
        .order("is_featured", { ascending: false })
        .order("release_date", { ascending: false, nullsFirst: false })
        .limit(60);
      if (data && data.length) setPacks(data as PackRow[]);
      const { data: s } = await supabase.rpc("tcg_public_stats");
      if (s) setStats({ packs: Number(s.packs ?? 0), cards: Number(s.cards ?? 0), sets: Number(s.sets ?? 0) });
    };
    void load();
  }, []);

  const featured = useMemo(() => {
    if (!packs) return [];
    const bySeries = new Map<string, PackRow>();
    for (const p of packs) {
      const key = p.series_name || p.slug;
      if (!bySeries.has(key)) bySeries.set(key, p);
    }
    return Array.from(bySeries.values()).slice(0, 8);
  }, [packs]);

  const spotlight = featured[0] ?? packs?.[0] ?? null;

  return (
    <div>
      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_400px_at_20%_0%,#7c5cff33,transparent_65%)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-12 pb-14 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:pt-20">
          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-white/70">
              <Sparkles className="h-3.5 w-3.5 text-gold" /> {t("home.badge")}
            </div>
            <h1 className="mt-5 font-display text-[2.6rem] leading-[1.02] font-extrabold tracking-tight sm:text-6xl">
              {t("home.title1")}
              <br />
              <span className="prism-text">{t("home.title2")}</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60">{t("home.sub")}</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/packs">
                <Button size="lg" className="gap-2">
                  {t("home.cta")} <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="#live">
                <Button size="lg" variant="ghost">
                  {t("home.cta2")}
                </Button>
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] text-white/40">
              <span className="flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400/70" /> {lang === "th" ? "สุ่มบนเซิร์ฟเวอร์ ตรวจสอบได้" : "Server-side, auditable rolls"}</span>
              <span className="flex items-center gap-1.5"><Zap className="h-3.5 w-3.5 text-gold/70" /> {lang === "th" ? "ขายคืนเป็นพอยต์ทันที" : "Instant point buyback"}</span>
              <span className="flex items-center gap-1.5"><Package className="h-3.5 w-3.5 text-cyan/80" /> {lang === "th" ? "จัดส่งการ์ดจริงได้" : "Physical shipping"}</span>
            </div>
          </div>

          <div className="relative z-10 mx-auto w-full max-w-[280px] sm:max-w-xs">
            <div className="absolute -inset-8 rounded-full bg-violet/20 blur-3xl" />
            <div className="relative animate-up" style={{ perspective: "1200px" }}>
              <div className="card-3d" style={{ transform: "rotateY(-14deg) rotateX(6deg)" }}>
                {spotlight ? (
                  <PackCover pack={toCover(spotlight)} />
                ) : (
                  <Skeleton className="aspect-[3/4.15] w-full rounded-2xl" />
                )}
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-[11px]">
              <span className="truncate text-white/60">{spotlight ? (lang === "th" ? spotlight.name : spotlight.name_en || spotlight.name) : "—"}</span>
              <span className="flex items-center gap-1 font-semibold text-gold"><Coins className="h-3 w-3" /> {spotlight ? fmt(spotlight.price_points) : "—"}</span>
            </div>
          </div>
        </div>
      </section>

      {/* STATS */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { icon: Package, label: t("home.stats.packs"), value: fmt(stats.packs) },
            { icon: Layers, label: t("home.stats.sets"), value: fmt(stats.sets) },
            { icon: Sparkles, label: t("home.stats.cards"), value: fmt(stats.cards) },
            { icon: Coins, label: lang === "th" ? "1 บาท = 1 พอยต์" : "1 THB = 1 point", value: "1:1" },
          ].map((s) => (
            <Card key={s.label} className="flex items-center gap-3 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-violet">
                <s.icon className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-lg font-bold">{s.value}</div>
                <div className="text-[11px] text-white/40">{s.label}</div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* LIVE */}
      <section id="live" className="mx-auto mt-14 max-w-7xl px-4 sm:px-6">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 className="font-display text-xl font-bold sm:text-2xl">{t("home.ticker")}</h2>
            <p className="mt-1 text-xs text-white/45">
              {lang === "th" ? "การ์ดระดับ Rare ขึ้นไปที่เพิ่งถูกเปิดได้จริง อัปเดตทันที" : "Real pulls, Rare+ and above, streaming live."}
            </p>
          </div>
          <Link href="/packs" className="hidden text-xs text-white/50 hover:text-white sm:block">
            {t("home.allpacks")} →
          </Link>
        </div>
        <LiveTicker initialHits={initialHits} />
      </section>

      {/* FEATURED */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
        <div className="mb-5 flex items-end justify-between">
          <div>
            <h2 className="font-display text-xl font-bold sm:text-2xl">{t("home.featured")}</h2>
            <p className="mt-1 text-xs text-white/45">
              {lang === "th" ? "คัดจากทุกยุค — Base Set 1999 ถึงชุดล่าสุด" : "One pack per era, from Base Set 1999 to the newest release."}
            </p>
          </div>
          <Link href="/packs" className="text-xs text-white/50 hover:text-white">
            {t("home.allpacks")} →
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {!packs
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4.9] w-full rounded-2xl" />)
            : featured.map((p) => <PackCard key={p.id} pack={p} />)}
        </div>
      </section>

      {/* HOW */}
      <section className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
        <h2 className="text-center font-display text-xl font-bold sm:text-2xl">{t("home.how")}</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            { n: "01", title: t("home.how1"), desc: t("home.how1d") },
            { n: "02", title: t("home.how2"), desc: t("home.how2d") },
            { n: "03", title: t("home.how3"), desc: t("home.how3d") },
          ].map((s) => (
            <Card key={s.n} className="relative overflow-hidden p-6">
              <div className="font-display text-4xl font-extrabold text-white/8">{s.n}</div>
              <div className="mt-2 font-display text-base font-semibold">{s.title}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-white/45">{s.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#171a26] via-[#0e1016] to-[#12141b] p-8 text-center sm:p-12">
          <div className="pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full bg-violet/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-10 h-64 w-64 rounded-full bg-cyan/15 blur-3xl" />
          <h2 className="relative font-display text-2xl font-extrabold sm:text-3xl">
            {lang === "th" ? "พร้อมเปิดซองแรกหรือยัง?" : "Ready for your first rip?"}
          </h2>
          <p className="relative mx-auto mt-2 max-w-lg text-sm text-white/50">
            {lang === "th"
              ? `สมัครฟรี เติมพอยต์ผ่าน PromptPay แล้วเลือกซองจาก ${fmt(stats.packs)} ซองที่เปิดขายอยู่ตอนนี้`
              : `Sign up free, top up with PromptPay, and pick from ${fmt(stats.packs)} live packs.`}
          </p>
          <div className="relative mt-6 flex justify-center gap-3">
            <Link href="/register">
              <Button size="lg" variant="gold">
                {t("nav.register")}
              </Button>
            </Link>
            <Link href="/packs">
              <Button size="lg" variant="outline">
                {t("home.cta")}
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
