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
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState("1");
  const [openedToday, setOpenedToday] = useState(0);
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  const [poolOpen, setPoolOpen] = useState(false);
  const [pool, setPool] = useState<PoolCard[]>([]);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolQ, setPoolQ] = useState("");
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!pack?.id || !profile) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    void Promise.all([
      supabase.from("tcg_packs").select("per_user_daily_limit").eq("id", pack.id).maybeSingle(),
      supabase
        .from("tcg_pack_opens")
        .select("quantity")
        .eq("pack_id", pack.id)
        .eq("user_id", profile.id)
        .gte("created_at", start.toISOString()),
    ]).then(([{ data: meta }, { data: rows }]) => {
      setDailyLimit((meta?.per_user_daily_limit as number | null) ?? null);
      setOpenedToday(((rows as { quantity: number }[]) ?? []).reduce((sum, r) => sum + Number(r.quantity ?? 0), 0));
    });
  }, [pack?.id, profile, opening]);

  const remainingToday = dailyLimit === null ? null : Math.max(0, dailyLimit - openedToday);
  const maxQty = remainingToday === null ? 99 : Math.max(1, Math.min(99, remainingToday));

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
    if (remainingToday !== null && qty > remainingToday) {
      push(
        lang === "th"
          ? `วันนี้เปิดซองนี้ได้อีก ${remainingToday} ซอง (ลิมิต ${dailyLimit} ซอง/วัน)`
          : `Only ${remainingToday} more of this pack today (limit ${dailyLimit}/day)`,
        "error",
      );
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

      <div className="grid gap-6 lg:grid-cols-[300px_1fr] lg:gap-8">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative mx-auto w-full max-w-[240px] sm:max-w-[280px] lg:max-w-[300px]">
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
          <div className="mx-auto mt-4 grid w-full max-w-[240px] grid-cols-2 gap-2 text-center sm:max-w-[280px] lg:max-w-[300px]">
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

          <h1 className="mt-3 min-w-0 break-words font-display text-2xl font-extrabold leading-snug sm:text-3xl lg:text-4xl">
            {lang === "th" ? pack.name : pack.name_en || pack.name}
          </h1>
          <p className="mt-1 break-words text-sm text-white/45">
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

          <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                <button
                  type="button"
                  aria-label={lang === "th" ? "ลดจำนวน" : "Decrease"}
                  onClick={() => {
                    const v = Math.max(1, qty - 1);
                    setQty(v);
                    setQtyText(String(v));
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-lg font-bold text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  −
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={99}
                  value={qtyText}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, "").slice(0, 2);
                    setQtyText(raw);
                    const n = Number(raw);
                    if (n >= 1) setQty(Math.min(maxQty, n));
                  }}
                  onBlur={() => {
                    const n = Math.min(maxQty, Math.max(1, Number(qtyText) || 1));
                    setQty(n);
                    setQtyText(String(n));
                  }}
                  className="w-14 bg-transparent text-center font-display text-lg font-extrabold text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  aria-label={lang === "th" ? "จำนวนซอง" : "Number of packs"}
                />
                <button
                  type="button"
                  aria-label={lang === "th" ? "เพิ่มจำนวน" : "Increase"}
                  onClick={() => {
                    const v = Math.min(maxQty, qty + 1);
                    setQty(v);
                    setQtyText(String(v));
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-lg font-bold text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  +
                </button>
              </div>

              <div className="min-w-0 text-right">
                <div className="truncate text-[10px] uppercase tracking-wide text-white/35">
                  {lang === "th" ? "รวมทั้งหมด" : "Total"}
                </div>
                <div className="font-display text-lg font-extrabold leading-tight text-gold tabular-nums">
                  {fmt(pack.price_points * qty)}
                  <span className="ml-1 text-[11px] font-semibold text-white/40">{t("common.points")}</span>
                </div>
              </div>
            </div>

            <Button
              onClick={() => start(qty)}
              disabled={pack.status !== "active" || remainingToday === 0}
              size="lg"
              className="mt-3 w-full justify-between gap-3 whitespace-nowrap"
            >
              <span className="flex min-w-0 items-center gap-2">
                <PackageOpen className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {lang === "th" ? "เปิด" : "Open"} {qty} {lang === "th" ? "ซอง" : qty > 1 ? "packs" : "pack"}
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold tabular-nums opacity-80">
                {fmt(pack.price_points * qty)} {t("common.points")}
              </span>
            </Button>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-white/30">{lang === "th" ? "ลัด" : "Quick"}</span>
              {[1, 3, 5, 10].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQty(q);
                    setQtyText(String(q));
                  }}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                    qty === q
                      ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                      : "border-white/10 bg-white/5 text-white/45 hover:text-white/80",
                  )}
                >
                  {q}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-white/35">
                {remainingToday !== null && dailyLimit !== null
                  ? lang === "th"
                    ? `เหลือ ${remainingToday}/${dailyLimit} ซองวันนี้`
                    : `${remainingToday}/${dailyLimit} left today`
                  : ""}
              </span>
            </div>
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
        <div className="p-5 pr-14">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="min-w-0 break-words font-display text-lg font-bold">
              {t("pack.pool")} · {pack.set_name}
            </h3>
            <div className="relative w-full shrink-0 sm:w-52">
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
            <div className="mt-4 grid max-h-[55dvh] grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
              {filteredPool.map((c) => (
                <div key={c.id} className="rounded-lg border border-white/8 bg-black/20 p-1">
                  <CardImage src={c.image_small} alt={c.name} className="rounded" />
                  <div className="truncate pt-1 text-[9px] text-white/60">{c.name}</div>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] tabular-nums text-white/35">
            {poolLoading
              ? lang === "th"
                ? "กำลังโหลด…"
                : "Loading…"
              : lang === "th"
                ? `แสดง ${fmt(filteredPool.length)} จาก ${fmt(pack.pool_size)} ใบ${poolQ ? ` (ค้นหา “${poolQ}”)` : ""}${pool.length < pack.pool_size ? ` · โหลดแล้ว ${fmt(pool.length)} ใบ` : ""}`
                : `Showing ${fmt(filteredPool.length)} of ${fmt(pack.pool_size)} cards${poolQ ? ` (search “${poolQ}”)` : ""}${pool.length < pack.pool_size ? ` · ${fmt(pool.length)} loaded` : ""}`}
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
