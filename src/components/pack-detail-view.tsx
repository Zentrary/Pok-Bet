"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Coins, FlaskConical, Lock, Percent, Search, ShoppingCart } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/components/page-title";
import { Button, Card, Input, Modal, Skeleton, Badge } from "@/components/ui";
import { PackCover } from "@/components/pack-cover";
import { CardImage } from "@/components/card-image";
import { OpeningStudio } from "@/components/opening-studio";
import { fmt, cn } from "@/lib/utils";
import { fetchPackPool } from "@/lib/pack-pool";
import type { PackPoolCard } from "@/lib/pack-demo";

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

export default function PackDetailView({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const { profile, balance, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const [pack, setPack] = useState<PackDetail | null>(null);
  // CHANGED: the tab reads "TCGBet | <pack name>" in the selected language.
  usePageTitle(pack?.name);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [tierStatus, setTierStatus] = useState<"loading" | "ready" | "error">("loading");
  const [tierAttempt, setTierAttempt] = useState(0);
  const [chase, setChase] = useState<PoolCard[]>([]);
  const [opening, setOpening] = useState<{ quantity: number; mode: "real" | "demo" } | null>(null);
  const [mode, setMode] = useState<"real" | "demo">("real");
  const demo = mode === "demo";
  const [qty, setQty] = useState(1);
  const [qtyText, setQtyText] = useState("1");
  const [poolOpen, setPoolOpen] = useState(false);
  const [pool, setPool] = useState<PackPoolCard[]>([]);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolLoaded, setPoolLoaded] = useState(false);
  const [poolError, setPoolError] = useState(false);
  const [selectedCard, setSelectedCard] = useState<PackPoolCard | null>(null);
  const poolFocus = useRef<HTMLButtonElement | null>(null);
  const [poolQ, setPoolQ] = useState("");
  const [notFound, setNotFound] = useState(false);

  // Real purchases are confirmed here and validated again by the server.

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data } = await supabase.from("tcg_v_packs").select("*").eq("slug", slug).maybeSingle();
      if (!active) return;
      if (!data) {
        setNotFound(true);
        return;
      }
      setPack(data as PackDetail);
      const { data: cards } = await supabase
        .from("tcg_cards")
        .select("id,name,image_small,rarity_tier,buyback_points")
        .eq("set_id", data.set_id)
        .eq("is_chase", true)
        .not("image_small", "is", null)
        .limit(8);
      if (active) setChase((cards as PoolCard[]) ?? []);
    };
    void load();
    return () => { active = false; };
  }, [slug]);

  const packId = pack?.id;
  useEffect(() => {
    if (!packId) return;
    let active = true;
    const loadTiers = async () => {
      try {
        const [tierResponse, metaResponse] = await Promise.all([
          supabase.from("tcg_pack_tiers").select("tier,weight,min_guaranteed").eq("pack_id", packId),
          supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color,sort_order"),
        ]);
        if (!active) return;
        if (tierResponse.error) throw tierResponse.error;
        const metaMap = new Map((metaResponse.data ?? []).map((m) => [m.code, m]));
        const loaded = (tierResponse.data ?? [])
          .map((row) => {
            const meta = metaMap.get(row.tier);
            return {
              tier: row.tier,
              weight: Number(row.weight),
              name_th: meta?.name_th ?? row.tier,
              name_en: meta?.name_en ?? row.tier,
              color: meta?.color ?? "#8B93A7",
              sort_order: meta?.sort_order ?? 0,
            };
          })
          .filter((tier) => Number.isFinite(tier.weight) && tier.weight >= 0)
          .sort((a, b) => a.sort_order - b.sort_order);
        // Never silently substitute uniform odds when the rates did not load.
        const weightSum = loaded.reduce((sum, tier) => sum + tier.weight, 0);
        if (!Number.isFinite(weightSum) || weightSum <= 0) throw new Error("No demo rates");
        setTiers(loaded);
        setTierStatus("ready");
      } catch {
        if (!active) return;
        setTiers([]);
        setTierStatus("error");
      }
    };
    void loadTiers();
    return () => { active = false; };
  }, [packId, tierAttempt]);

  const retryTiers = () => {
    setTierStatus("loading");
    setTierAttempt((attempt) => attempt + 1);
  };

  const loadPool = async () => {
    if (!pack) return;
    setPoolOpen(true);
    if (poolLoaded || poolLoading) return;
    setPoolLoading(true);
    setPoolError(false);
    try {
      setPool(await fetchPackPool(pack.id));
      setPoolLoaded(true);
    } catch {
      setPoolError(true);
    } finally {
      setPoolLoading(false);
    }
  };

  const closePool = () => {
    if (selectedCard) {
      setSelectedCard(null);
      // The grid stays mounted while zoomed, preserving search and scroll position.
      requestAnimationFrame(() => poolFocus.current?.focus({ preventScroll: true }));
    } else {
      setPoolOpen(false);
    }
  };

  const filteredPool = useMemo(
    () => (poolQ ? pool.filter((c) => c.name.toLowerCase().includes(poolQ.toLowerCase())) : pool),
    [pool, poolQ],
  );

  const start = async (qty: number) => {
    if (!pack) return;
    if (demo) {
      if (tierStatus !== "ready") return;
      setOpening({ quantity: qty, mode: "demo" });
      return;
    }
    if (!profile) {
      push(lang === "th" ? "กรุณาเข้าสู่ระบบก่อนเปิดซอง" : "Please sign in first", "error");
      return;
    }
    if (pack.status !== "active") {
      push(t("pack.paused"), "error");
      return;
    }
    const total = pack.price_points * qty;
    if (balance < total) {
      push(t("pack.insufficient"), "error");
      return;
    }
    // explicit purchase confirmation — a mis-tap must never spend points
    const ok = await confirm({
      title: lang === "th" ? "ยืนยันการซื้อซองนี้?" : "Confirm this purchase?",
      body:
        lang === "th"
          ? `หลังยืนยันจะเข้าสู่หน้าเปิดซองทันที และไม่สามารถย้อนกลับมายกเลิกการซื้อได้`
          : `After confirming you enter the opening screen — the purchase can no longer be cancelled.`,
      details: [
        { label: lang === "th" ? "ซอง" : "Pack", to: lang === "th" ? pack.name : pack.name_en || pack.name },
        { label: lang === "th" ? "จำนวน" : "Quantity", to: `${qty} ${lang === "th" ? "ซอง" : qty > 1 ? "packs" : "pack"}` },
        { label: lang === "th" ? "ราคารวม" : "Total", to: `${fmt(total)} ${lang === "th" ? "พอยต์" : "pts"}` },
        { label: lang === "th" ? "คงเหลือหลังซื้อ" : "Balance after", from: `${fmt(balance)}`, to: `${fmt(balance - total)}` },
      ],
      confirmText: lang === "th" ? "ยืนยันการซื้อ" : "Confirm purchase",
      cancelText: lang === "th" ? "ยกเลิก" : "Cancel",
      tone: "gold",
    });
    if (!ok) return;
    setOpening({ quantity: qty, mode: "real" });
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
                    config: {
                      logo: pack.set_logo,
                      symbol: pack.set_symbol,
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

        <div className="min-w-0">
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

          <h1 className="mt-3 min-w-0 break-words font-display text-2xl font-extrabold leading-snug [overflow-wrap:anywhere] sm:text-3xl lg:text-4xl">
            {lang === "th" ? pack.name : pack.name_en || pack.name}
          </h1>
          <p className="mt-1 break-words text-sm text-white/45">
            {pack.set_name} · {pack.printed_total ?? pack.pool_size} {lang === "th" ? "การ์ดในชุด" : "cards in set"}
          </p>

          <div className="mt-6" role="group" aria-label={lang === "th" ? "โหมดเปิดซอง" : "Pack opening mode"}>
            <div className="grid w-full max-w-sm grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
              <button
                type="button"
                aria-pressed={!demo}
                onClick={() => setMode("real")}
                className={cn("flex min-h-10 items-center justify-center gap-2 rounded-lg text-xs font-bold transition", !demo ? "bg-white text-ink" : "text-white/55 hover:text-white")}
              >
                <ShoppingCart className="h-4 w-4" /> {lang === "th" ? "เปิดจริง" : "Real opening"}
              </button>
              <button
                type="button"
                aria-pressed={demo}
                onClick={() => setMode("demo")}
                className={cn("flex min-h-10 items-center justify-center gap-2 rounded-lg text-xs font-bold transition", demo ? "bg-gold text-[#1a1405]" : "text-white/55 hover:text-white")}
              >
                <FlaskConical className="h-4 w-4" /> {lang === "th" ? "ทดลองฟรี" : "Free demo"}
              </button>
            </div>
          </div>

          {demo ? (
            <div className="mt-4 rounded-xl border border-gold/25 bg-gold/[0.07] px-4 py-3 text-xs leading-relaxed text-amber-100/85">
              {lang === "th"
                ? "โหมดทดลองฟรี ไม่ต้องสมัครสมาชิก ไม่ใช้พอยต์ และการ์ดที่เห็นจะไม่เข้าคลังหรือได้รับเป็นรางวัล"
                : "Free demo — no account or points needed. Cards shown are for practice only and are not awarded or added to your vault."}
            </div>
          ) : (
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
          )}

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
                  max={50}
                  value={qtyText}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, "").slice(0, 2);
                    setQtyText(raw);
                    const n = Number(raw);
                    if (n >= 1) setQty(Math.min(50, n));
                  }}
                  onBlur={() => {
                    const n = Math.min(50, Math.max(1, Number(qtyText) || 1));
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
                    const v = Math.min(50, qty + 1);
                    setQty(v);
                    setQtyText(String(v));
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-lg font-bold text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  +
                </button>
              </div>

              <div className="min-w-0 text-right">
                {demo ? (
                  <span className="text-xs font-semibold text-gold">{lang === "th" ? "ทดลองฟรี" : "Free demo"}</span>
                ) : (
                  <>
                    <div className="truncate text-[10px] uppercase tracking-wide text-white/35">{lang === "th" ? "รวมทั้งหมด" : "Total"}</div>
                    <div className="font-display text-lg font-extrabold leading-tight text-gold tabular-nums">
                      {fmt(pack.price_points * qty)}
                      <span className="ml-1 text-[11px] font-semibold text-white/40">{t("common.points")}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <Button
              onClick={() => void start(qty)}
              disabled={demo ? tierStatus !== "ready" : pack.status !== "active"}
              size="lg"
              className="mt-3 w-full justify-between gap-3 whitespace-nowrap"
            >
              <span className="flex min-w-0 items-center gap-2">
                {demo ? <FlaskConical className="h-4 w-4 shrink-0" /> : <ShoppingCart className="h-4 w-4 shrink-0" />}
                <span className="truncate">
                  {demo ? (lang === "th" ? "ทดลองเปิด" : "Try opening") : (lang === "th" ? "ซื้อ" : "Buy")} {qty} {lang === "th" ? "ซอง" : qty > 1 ? "packs" : "pack"}
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold tabular-nums opacity-80">
                {demo ? (lang === "th" ? "ฟรี" : "Free") : `${fmt(pack.price_points * qty)} ${t("common.points")}`}
              </span>
            </Button>

            {demo && tierStatus === "loading" && (
              <p role="status" className="mt-2 text-xs text-white/60">{lang === "th" ? "กำลังโหลดข้อมูลสำหรับทดลองเปิด…" : "Loading demo rates…"}</p>
            )}
            {demo && tierStatus === "error" && (
              <p role="alert" className="mt-2 text-xs text-red-200">
                {lang === "th" ? "โหลดอัตราสำหรับทดลองไม่สำเร็จ" : "Could not load demo rates."}{" "}
                <button type="button" onClick={retryTiers} className="font-semibold underline">{lang === "th" ? "ลองอีกครั้ง" : "Retry"}</button>
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-white/30">{lang === "th" ? "ลัด" : "Quick"}</span>
              {[1, 5, 10, 20, 30, 50].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQty(q);
                    setQtyText(String(q));
                  }}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition",
                    qty === q
                      ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                      : "border-white/10 bg-white/5 text-white/45 hover:text-white/80",
                  )}
                >
                  {q}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-white/35">
                {demo
                  ? (lang === "th" ? "ทดลองได้โดยไม่ใช้พอยต์" : "Practice without points")
                  : (lang === "th" ? "ยืนยันก่อนหักพอยต์" : "Points are charged after confirmation")}
              </span>
            </div>
          </div>
          {!profile && !demo && (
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
                <Percent className="h-4 w-4 text-gold" /> {t("pack.odds")}
              </div>
              <span className="text-[11px] text-white/35">
                {demo
                  ? (lang === "th" ? "อัตราแสดงสำหรับการเปิดจริง" : "Rates shown are for real openings")
                  : (lang === "th" ? `การันตี Rare+ ${pack.guarantees?.min_rare_plus ?? 0} ใบ · Pity ${pack.guarantees?.pity_opens ?? 15} ซอง` : `Guaranteed Rare+ ${pack.guarantees?.min_rare_plus ?? 0} · Pity ${pack.guarantees?.pity_opens ?? 15}`)}
              </span>
            </div>
            {tierStatus === "loading" && !demo && <p role="status" className="mt-3 text-xs text-white/45">{lang === "th" ? "กำลังโหลดอัตรา…" : "Loading rates…"}</p>}
            {tierStatus === "error" && !demo && (
              <p role="alert" className="mt-3 text-xs text-red-200">
                {lang === "th" ? "โหลดอัตราไม่สำเร็จ" : "Could not load rates."}{" "}
                <button type="button" onClick={retryTiers} className="font-semibold underline">{lang === "th" ? "ลองอีกครั้ง" : "Retry"}</button>
              </p>
            )}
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
              {demo
                ? (lang === "th"
                    ? "การทดลองสุ่มบนอุปกรณ์จากการ์ดในพูล ไม่บันทึกหรือใช้ Pity จริง ผลอาจต่างจากการเปิดจริง"
                    : "The demo samples this pool on your device. It does not use or change real pity history, and results may differ from a real opening.")
                : (lang === "th"
                    ? "เปอร์เซ็นต์คือโอกาสต่อ 1 ช่องการ์ด (แต่ละซองมี " + pack.cards_per_pack + " ช่อง) คำนวณบนเซิร์ฟเวอร์และบันทึก seed ทุกครั้งเพื่อตรวจสอบย้อนหลัง"
                    : `Percentages are per card slot (${pack.cards_per_pack} slots per pack), computed server-side with a stored seed for auditing.`)}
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
                      {!demo && <div className="text-[9px] text-gold/80">{fmt(c.buyback_points ?? 0)} pts</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={poolOpen}
        onClose={closePool}
        wide={!selectedCard}
        label={selectedCard ? (lang === "th" ? `การ์ด ${selectedCard.name}` : `Card ${selectedCard.name}`) : (lang === "th" ? "การ์ดในพูล" : "Card pool")}
      >
        <div className="p-5">
          <div hidden={Boolean(selectedCard)}>
            <div className="flex flex-col gap-3 pr-10 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="min-w-0 break-words font-display text-lg font-bold">
                {t("pack.pool")} · {pack.set_name}
              </h3>
              <div className="relative w-full shrink-0 sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
                <Input value={poolQ} onChange={(e) => setPoolQ(e.target.value)} placeholder={t("common.search")} aria-label={t("common.search")} className="h-10 pl-8 text-base sm:h-9 sm:text-xs" />
              </div>
            </div>
            {poolLoading ? (
              <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
                {Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="aspect-[5/7] rounded-lg" />)}
              </div>
            ) : poolError ? (
              <div role="alert" className="mt-5 rounded-xl border border-red-400/25 bg-red-500/10 p-4 text-sm text-red-100">
                {lang === "th" ? "โหลดการ์ดไม่สำเร็จ กรุณาลองอีกครั้ง" : "Could not load the cards. Please try again."}
                <button type="button" onClick={() => void loadPool()} className="ml-2 font-semibold underline">{lang === "th" ? "ลองอีกครั้ง" : "Retry"}</button>
              </div>
            ) : (
              <div data-pool-grid className="mt-4 grid max-h-[55dvh] grid-cols-4 gap-2 overflow-y-auto overscroll-contain touch-pan-y pr-1 sm:grid-cols-6">
                {filteredPool.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={(event) => { poolFocus.current = event.currentTarget; setSelectedCard(c); }}
                    aria-label={lang === "th" ? `ดูการ์ด ${c.name}` : `View ${c.name}`}
                    className="min-w-0 cursor-zoom-in rounded-lg border border-white/8 bg-black/20 p-1 text-left transition hover:border-violet-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    <CardImage src={c.image_small || c.image_large} alt={c.name} loading={i < 16 ? "eager" : "lazy"} className="rounded" />
                    <div className="truncate pt-1 text-[10px] text-white/60">{c.name}</div>
                  </button>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] tabular-nums text-white/45" aria-live="polite">
              {poolLoading ? (lang === "th" ? "กำลังโหลด…" : "Loading…") : poolError ? "" : lang === "th"
                ? `แสดง ${fmt(filteredPool.length)} จาก ${fmt(pool.length)} ใบ${poolQ ? ` (ค้นหา “${poolQ}”)` : ""}`
                : `Showing ${fmt(filteredPool.length)} of ${fmt(pool.length)} cards${poolQ ? ` (search “${poolQ}”)` : ""}`}
            </p>
          </div>
          {selectedCard && (
            <div className="flex flex-col items-center pt-2 text-center">
              <button autoFocus type="button" onClick={closePool} className="mb-3 inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-2 text-xs font-semibold text-violet-200 hover:bg-white/5">
                <ArrowLeft className="h-4 w-4" /> {lang === "th" ? "กลับไปที่พูล" : "Back to pool"}
              </button>
              <div style={{ width: "min(78vw, 330px, 42.86dvh)" }}>
                <CardImage src={selectedCard.image_large || selectedCard.image_small} fallbackSrc={selectedCard.image_small} alt={selectedCard.name} loading="eager" className="rounded-xl" />
              </div>
              <h3 className="mt-3 break-words font-display text-base font-bold">{selectedCard.name}</h3>
            </div>
          )}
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
            set_logo: pack.set_logo,
            set_symbol: pack.set_symbol,
            cards_per_pack: pack.cards_per_pack,
            min_rare_plus: pack.guarantees?.min_rare_plus ?? 0,
          }}
          tiers={tiers}
          mode={opening.mode}
          quantity={opening.quantity}
          onClose={() => {
            setOpening(null);
            if (opening.mode === "real") void refresh();
          }}
          onFinished={() => {
            if (opening.mode === "real") void refresh();
          }}
        />
      )}
    </div>
  );
}
