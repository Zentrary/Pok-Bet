"use client";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Coins, Lock, PackageOpen, Search, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Modal, Skeleton, Badge } from "@/components/ui";
import { PackCover } from "@/components/pack-cover";
import { CardImage } from "@/components/card-image";
import { OpeningStudio } from "@/components/opening-studio";
import { fmt, cn } from "@/lib/utils";

type PackDetail = {
  id: string;
  slug: string;
  name: string;
  name_en: string | null;
  price_points: number;
  cards_per_pack: number;
  status: string;
  cover_mode: string;
  cover_url: string | null;
  set_logo: string | null;
  set_symbol: string | null;
  hero_image: string | null;
  hero_name: string | null;
  series_name: string | null;
  set_name: string | null;
  release_date: string | null;
  pool_size: number;
  set_id: string;
  printed_total: number | null;
  guarantees: { min_rare_plus?: number; pity_opens?: number } | null;
};

type Tier = { tier: string; weight: number; name_th: string; name_en: string; color: string; sort_order: number };
type PoolCard = { id: string; name: string; image_small: string | null; rarity_tier: string | null; buyback_points: number | null };

export default function PackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { t, lang } = useI18n();
  const { profile, balance, refresh } = useAuth();
  const { push } = useToast();
  const [pack, setPack] = useState<PackDetail | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [chase, setChase] = useState<PoolCard[]>([]);
  const [opening, setOpening] = useState<number | null>(null);
  const [poolOpen, setPoolOpen] = useState(false);
  const [pool, setPool] = useState<PoolCard[]>([]);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolQ, setPoolQ] = useState("");
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from("tcg_v_packs").select("*").eq("slug", slug).maybeSingle();
      if (!data) {
        setNotFound(true);
        return;
      }
      setPack(data as PackDetail);
      const [{ data: tierRows }, { data: cards }] = await Promise.all([
        supabase
          .from("tcg_pack_tiers")
          .select("tier,weight,min_guaranteed")
          .eq("pack_id", data.id),
        supabase
          .from("tcg_cards")
          .select("id,name,image_small,rarity_tier,buyback_points")
          .eq("set_id", data.set_id)
          .eq("is_chase", true)
          .not("image_small", "is", null)
          .limit(8),
      ]);
      const { data: tierMeta } = await supabase
        .from("tcg_rarity_tiers")
        .select("code,name_th,name_en,color,sort_order");
      const metaMap = new Map((tierMeta ?? []).map((m) => [m.code, m]));
      setTiers(
        (tierRows ?? [])
          .map((r) => {
            const m = metaMap.get(r.tier);
            return {
              tier: r.tier,
              weight: Number(r.weight),
              name_th: m?.name_th ?? r.tier,
              name_en: m?.name_en ?? r.tier,
              color: m?.color ?? "#8B93A7",
              sort_order: m?.sort_order ?? 0,
            };
          })
          .sort((a, b) => a.sort_order - b.sort_order),
      );
      setChase((cards as PoolCard[]) ?? []);
    };
    void load();
  }, [slug]);

  const loadPool = async () => {
    if (!pack) return;
    setPoolOpen(true);
    if (pool.length) return;
    setPoolLoading(true);
    const { data } = await supabase
      .from("tcg_cards")
      .select("id,name,image_small,rarity_tier,buyback_points")
      .eq("set_id", pack.set_id)
      .not("image_small", "is", null)
      .order("local_id")
      .limit(120);
    setPool((data as PoolCard[]) ?? []);
    setPoolLoading(false);
  };

  const filteredPool = useMemo(
    () => (poolQ ? pool.filter((c) => c.name.toLowerCase().includes(poolQ.toLowerCase())) : pool),
    [pool, poolQ],
  );

  const start = (qty: number) => {
    if (!profile) {
      push(lang === "th" ? "กรุณาเข้าสู่ระบบก่อนเปิดซอง" : "Please sign in first", "error");
      return;
    }
    if (!pack) return;
    if (pack.status !== "active") {
      push(t("pack.paused"), "error");
      return;
    }
    if (balance < pack.price_points * qty) {
      push(t("pack.insufficient"), "error");
      return;
    }
    setOpening(qty);
  };

  if (notFound)
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <div className="font-display text-5xl font-extrabold text-white/10">404</div>
        <p className="mt-3 text-sm text-white/50">{lang === "th" ? "ไม่พบซองนี้" : "Pack not found"}</p>
        <Link href="/packs" className="mt-6 inline-block">
          <Button variant="ghost">{t("packs.title")}</Button>
        </Link>
      </div>
    );

  if (!pack)
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <Skeleton className="h-96 w-full rounded-3xl" />
      </div>
    );

  const totalWeight = tiers.reduce((s, x) => s + x.weight, 0) || 1;
  const soldOut = pack.status === "sold_out";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Link href="/packs" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("packs.title")}
      </Link>

      <div className="grid gap-8 lg:grid-cols-[340px_1fr]">
        <div>
          <div className="relative">
            <div className="absolute -inset-6 rounded-full bg-violet/15 blur-3xl" />
            <div className="relative" style={{ perspective: "1200px" }}>
              <div className="card-3d" style={{ transform: "rotateY(-10deg) rotateX(4deg)" }}>
                <PackCover
                  pack={{
                    slug: pack.slug,
                    name: pack.name,
                    name_en: pack.name_en,
                    cover_mode: pack.cover_mode,
                    cover_url: pack.cover_url,
                    config: {
                      logo: pack.set_logo,
                      symbol: pack.set_symbol,
                      hero_image: pack.hero_image,
                      hero_name: pack.hero_name,
                      cards_per_pack: pack.cards_per_pack,
                    },
                  }}
                />
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-center">
            <Card className="p-3">
              <div className="text-[10px] uppercase tracking-wide text-white/40">{t("pack.cards")}</div>
              <div className="font-display text-lg font-bold">{pack.cards_per_pack}</div>
            </Card>
            <Card className="p-3">
              <div className="text-[10px] uppercase tracking-wide text-white/40">{t("pack.pool")}</div>
              <div className="font-display text-lg font-bold">{fmt(pack.pool_size)}</div>
            </Card>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border-violet/30 bg-violet/15 text-violet-200">{pack.series_name || "—"}</Badge>
            {pack.release_date && <Badge>{pack.release_date.slice(0, 4)}</Badge>}
            <Badge
              className={cn(
                pack.status === "active" && "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
                pack.status === "paused" && "border-amber-400/30 bg-amber-500/10 text-amber-300",
                soldOut && "border-red-400/30 bg-red-500/10 text-red-300",
              )}
            >
              {pack.status === "active" ? (lang === "th" ? "เปิดขาย" : "On sale") : pack.status === "paused" ? t("pack.paused") : soldOut ? t("pack.soldout") : t("pack.draft")}
            </Badge>
          </div>

          <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight sm:text-4xl">
            {lang === "th" ? pack.name : pack.name_en || pack.name}
          </h1>
          <p className="mt-1 text-sm text-white/45">
            {pack.set_name} · {pack.printed_total ?? pack.pool_size} {lang === "th" ? "การ์ดในชุด" : "cards in set"}
          </p>

          <div className="mt-6 flex flex-wrap items-end gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-white/40">{lang === "th" ? "ราคาต่อซอง" : "Price per pack"}</div>
              <div className="flex items-center gap-1.5 font-display text-3xl font-extrabold text-gold">
                <Coins className="h-6 w-6" /> {fmt(pack.price_points)}
              </div>
            </div>
            <div className="text-xs text-white/40">
              {lang === "th" ? "คงเหลือในกระเป๋า" : "Your balance"}: <span className="font-semibold text-white/80">{fmt(balance)}</span>
            </div>
          </div>

          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            {[1, 5, 10].map((q) => (
              <Button
                key={q}
                variant={q === 1 ? "primary" : "ghost"}
                onClick={() => start(q)}
                disabled={pack.status !== "active"}
                className="justify-between"
              >
                <span className="flex items-center gap-2">
                  <PackageOpen className="h-4 w-4" /> {q} {lang === "th" ? "ซอง" : q > 1 ? "packs" : "pack"}
                </span>
                <span className="text-xs opacity-70">{fmt(pack.price_points * q)}</span>
              </Button>
            ))}
          </div>
          {!profile && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-white/40">
              <Lock className="h-3.5 w-3.5" />
              {lang === "th" ? "เข้าสู่ระบบเพื่อเปิดซอง" : "Sign in to open packs"}{" "}
              <Link href="/login" className="text-violet-300 underline">
                {t("nav.login")}
              </Link>
            </p>
          )}

          
          <Card className="mt-7 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-display text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-gold" /> {t("pack.odds")}
              </div>
              <span className="text-[11px] text-white/35">
                {lang === "th" ? `การันตี Rare+ ${pack.guarantees?.min_rare_plus ?? 0} ใบ · Pity ${pack.guarantees?.pity_opens ?? 15} ซอง` : `Guaranteed Rare+ ${pack.guarantees?.min_rare_plus ?? 0} · Pity ${pack.guarantees?.pity_opens ?? 15}`}
              </span>
            </div>
            <div className="mt-4 space-y-2.5">
              {tiers.map((tr) => {
                const pct = (tr.weight / totalWeight) * 100;
                return (
                  <div key={tr.tier}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-white/70">
                        <span className="h-2 w-2 rounded-full" style={{ background: tr.color }} />
                        {lang === "th" ? tr.name_th : tr.name_en}
                      </span>
                      <span className="font-mono text-white/50">{pct.toFixed(2)}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: tr.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-white/35">
              {lang === "th"
                ? "เปอร์เซ็นต์คือโอกาสต่อ 1 ช่องการ์ด (แต่ละซองมี " + pack.cards_per_pack + " ช่อง) คำนวณบนเซิร์ฟเวอร์และบันทึก seed ทุกครั้งเพื่อตรวจสอบย้อนหลัง"
                : `Percentages are per card slot (${pack.cards_per_pack} slots per pack), computed server-side with a stored seed for auditing.`}
            </p>
            <button onClick={loadPool} className="mt-3 text-xs text-violet-300 underline">
              {lang === "th" ? "ดูการ์ดทั้งหมดในพูล" : "View full card pool"}
            </button>
          </Card>

          
          {chase.length > 0 && (
            <div className="mt-7">
              <div className="mb-3 font-display text-sm font-semibold">{t("pack.chase")}</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {chase.map((c) => (
                  <div key={c.id} className="relative overflow-hidden rounded-xl border border-white/10 bg-black/30">
                    <CardImage src={c.image_small} alt={c.name} className="rounded-xl" />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1 pt-4">
                      <div className="truncate text-[10px] font-medium text-white/85">{c.name}</div>
                      <div className="text-[9px] text-gold/80">{fmt(c.buyback_points ?? 0)} pts</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal open={poolOpen} onClose={() => setPoolOpen(false)} wide>
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-bold">
              {t("pack.pool")} · {pack.set_name}
            </h3>
            <div className="relative w-44">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <Input value={poolQ} onChange={(e) => setPoolQ(e.target.value)} placeholder={t("common.search")} className="h-9 pl-8 text-xs" />
            </div>
          </div>
          {poolLoading ? (
            <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <Skeleton key={i} className="aspect-[5/7] rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="mt-4 grid max-h-[60dvh] grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
              {filteredPool.map((c) => (
                <div key={c.id} className="rounded-lg border border-white/8 bg-black/20 p-1">
                  <CardImage src={c.image_small} alt={c.name} className="rounded" />
                  <div className="truncate pt-1 text-[9px] text-white/60">{c.name}</div>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] text-white/35">
            {lang === "th" ? "แสดงตัวอย่าง 120 ใบแรกของชุด — พูลเต็มมี " + fmt(pack.pool_size) + " ใบ" : `Showing the first 120 cards — full pool is ${fmt(pack.pool_size)} cards.`}
          </p>
        </div>
      </Modal>

      {opening && (
        <OpeningStudio
          pack={{
            id: pack.id,
            slug: pack.slug,
            name: pack.name,
            name_en: pack.name_en,
            price_points: pack.price_points,
            cover_mode: pack.cover_mode,
            cover_url: pack.cover_url,
            set_logo: pack.set_logo,
            set_symbol: pack.set_symbol,
            hero_image: pack.hero_image,
            hero_name: pack.hero_name,
            cards_per_pack: pack.cards_per_pack,
          }}
          tiers={tiers.map((x) => ({ tier: x.tier, weight: x.weight }))}
          quantity={opening}
          onClose={() => {
            setOpening(null);
            void refresh();
          }}
          onFinished={() => {
            void refresh();
          }}
        />
      )}
    </div>
  );
}
