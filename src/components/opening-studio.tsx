"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Coins, FlaskConical, Layers, Loader2, Maximize2, Volume2, VolumeX, X } from "lucide-react";
import { supabase, type OpenResult } from "@/lib/supabase";
import { simulateDemoPulls, type DemoOpeningCard, type OpeningCard, type PackDemoTier, type PackPoolCard, type PaidOpeningCard } from "@/lib/pack-demo";
import { fetchPackPool } from "@/lib/pack-pool";
import { useAuth, useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { cn, fmt, uid } from "@/lib/utils";
import { sfx, isSoundEnabled, setSoundEnabled, unlockAudio } from "@/lib/sound";
import { Button, ViewportPortal, useBodyScrollLock } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { RevealDeck } from "@/components/reveal-deck";
import { PackCover } from "@/components/pack-cover";
import { preloadImages } from "@/lib/preload";
import { CardBack, DEFAULT_CARD_BACK, useCardBackImage } from "@/components/card-back";


type Phase = "pack" | "opening" | "reveal" | "summary";
type StudioResult =
  | { mode: "real"; data: OpenResult; pulls: PaidOpeningCard[] }
  | { mode: "demo"; pulls: DemoOpeningCard[] };

/** foil shards that fly off when the pack tears (dx/dy/rot consumed by the .rip-shard keyframes) */
const RIP_SHARDS: { left: string; top: string; w: string; h: string; dx: string; dy: string; rot: string; bg: string; delay: string }[] = [
  { left: "50%", top: "44%", w: "26px", h: "13px", dx: "-24vmax", dy: "-26vmax", rot: "-220deg", bg: "linear-gradient(120deg,#a78bfa,#f5c24b)", delay: "0ms" },
  { left: "52%", top: "48%", w: "18px", h: "10px", dx: "22vmax", dy: "-28vmax", rot: "190deg", bg: "linear-gradient(160deg,#f5c24b,#fff3c4)", delay: "40ms" },
  { left: "48%", top: "52%", w: "22px", h: "12px", dx: "-30vmax", dy: "18vmax", rot: "-150deg", bg: "linear-gradient(140deg,#22d3ee,#7c5cff)", delay: "70ms" },
  { left: "54%", top: "46%", w: "14px", h: "9px", dx: "28vmax", dy: "20vmax", rot: "240deg", bg: "linear-gradient(120deg,#f472b6,#a78bfa)", delay: "90ms" },
  { left: "50%", top: "50%", w: "30px", h: "15px", dx: "-8vmax", dy: "-34vmax", rot: "-90deg", bg: "linear-gradient(90deg,#ffffff,#a78bfa)", delay: "110ms" },
  { left: "47%", top: "47%", w: "16px", h: "8px", dx: "34vmax", dy: "-6vmax", rot: "300deg", bg: "linear-gradient(180deg,#f5c24b,#f472b6)", delay: "130ms" },
  { left: "53%", top: "54%", w: "20px", h: "11px", dx: "-20vmax", dy: "30vmax", rot: "-260deg", bg: "linear-gradient(150deg,#7c5cff,#22d3ee)", delay: "150ms" },
  { left: "46%", top: "42%", w: "12px", h: "7px", dx: "-34vmax", dy: "-12vmax", rot: "120deg", bg: "linear-gradient(90deg,#fff3c4,#f5c24b)", delay: "170ms" },
  { left: "56%", top: "50%", w: "17px", h: "9px", dx: "10vmax", dy: "34vmax", rot: "200deg", bg: "linear-gradient(135deg,#22d3ee,#ffffff)", delay: "190ms" },
  { left: "50%", top: "56%", w: "24px", h: "12px", dx: "-16vmax", dy: "-30vmax", rot: "-300deg", bg: "linear-gradient(110deg,#a78bfa,#22d3ee)", delay: "210ms" },
  { left: "44%", top: "50%", w: "13px", h: "8px", dx: "-30vmax", dy: "4vmax", rot: "-60deg", bg: "linear-gradient(90deg,#f472b6,#fff3c4)", delay: "225ms" },
  { left: "58%", top: "44%", w: "15px", h: "8px", dx: "26vmax", dy: "-16vmax", rot: "140deg", bg: "linear-gradient(120deg,#f5c24b,#7c5cff)", delay: "240ms" },
];

export function OpeningStudio({
  pack,
  quantity,
  mode,
  tiers,
  onClose,
  onFinished,
}: {
  pack: {
    id: string;
    slug?: string;
    name: string;
    name_en: string | null;
    price_points: number;
    set_logo?: string | null;
    set_symbol?: string | null;
    cards_per_pack?: number;
    min_rare_plus?: number;
  };
  quantity: number;
  mode: "real" | "demo";
  tiers: PackDemoTier[];
  onClose: () => void;
  onFinished: (balance: number) => void;
}) {
  const { t, lang } = useI18n();
  const demo = mode === "demo";
  const { refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();
  const [phase, setPhase] = useState<Phase>("pack");
  const [drag, setDrag] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [result, setResult] = useState<StudioResult | null>(null);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [sold, setSold] = useState(false);
  // Resale fee (admin setting) so the "sell back" button shows the real payout.
  const [fee, setFee] = useState<{ percent: number; enabled: boolean }>({ percent: 0, enabled: false });
  const [jackpot, setJackpot] = useState<OpeningCard | null>(null);
  const [sound, setSound] = useState(true);
  const [ripping, setRipping] = useState(false);
  const [art, setArt] = useState({ done: 0, total: 0 });
  const [openError, setOpenError] = useState<string | null>(null);
  const [soldOut, setSoldOut] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [zoom, setZoom] = useState<OpeningCard | null>(null);
  // CHANGED: the full-screen studio stays locked even before and after card zoom.
  useBodyScrollLock(true);
  const cardBack = useCardBackImage();
  const started = useRef(false);
  const dragRef = useRef(0);
  const demoPool = useRef<PackPoolCard[] | null>(null);
  const tearTimer = useRef<number | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(tearTimer.current);
    };
  }, []);

  /** quantity is chosen on the purchase screen — the studio always opens exactly that many (server accepts 1–50) */
  const qtyClamped = Math.max(1, Math.min(50, quantity));

  useDeferredEffect(() => setSound(isSoundEnabled()), []);

  const runOpen = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setOpenError(null);
    setPhase("opening");
    setBusy(true);
    let ok = false;
    try {
      let res: StudioResult;
      if (mode === "demo") {
        // Read the public pool only. No open, settlement, buyback or wallet RPC
        // is called, and these display cards have no vault IDs or prices.
        const pool = demoPool.current ?? await fetchPackPool(pack.id);
        if (!mounted.current) return;
        const pulls = simulateDemoPulls(pool, tiers, qtyClamped, pack.cards_per_pack ?? 10, pack.min_rare_plus ?? 0);
        if (!pulls.length) {
          setOpenError(lang === "th" ? "ไม่มีการ์ดให้ทดลองเปิดในซองนี้" : "There are no cards available to preview in this pack.");
          sfx.error();
          return;
        }
        demoPool.current = pool;
        res = { mode: "demo", pulls };
      } else {
        let data: unknown = null;
        let error: { message: string } | null = null;
        try {
          const response = await supabase.rpc("tcg_open_pack", {
            p_pack_id: pack.id,
            p_quantity: qtyClamped,
            p_idem: uid(),
          });
          data = response.data;
          error = response.error;
        } catch (e) {
          error = { message: e instanceof Error ? e.message : "NETWORK_ERROR" };
        }
        if (error) {
          if (!mounted.current) return;
          const msg = error.message.includes("INSUFFICIENT_POINTS")
            ? t("pack.insufficient")
            : error.message.includes("DAILY_LIMIT")
              ? lang === "th" ? "ถึงลิมิตการเปิดต่อวันแล้ว" : "Daily limit reached"
              : error.message.includes("INVALID_QUANTITY")
                ? lang === "th" ? "จำนวนซองไม่ถูกต้อง — เปิดได้ 1–50 ซองต่อครั้ง" : "Invalid quantity — open 1–50 packs at a time"
                : error.message.includes("PACK_NOT_AVAILABLE")
                  ? t("pack.paused")
                  : error.message.replace(/_/g, " ").toLowerCase();
          setOpenError(msg);
          sfx.error();
          return;
        }
        const paid = data as OpenResult;
        res = { mode: "real", data: paid, pulls: paid.pulls.map((card) => ({ ...card, mode: "real", reveal_id: card.vault_item_id })) };
        // A paid request may complete after navigation; still refresh its balance.
        onFinished(paid.balance);
        if (!mounted.current) return;
      }
      setResult(res);
      setArt({ done: 0, total: res.pulls.length });
      setCursor(0);
      setAuto(false);
      setFlipped({});
      // warm only the small scans (low.webp) so the gate is short — every card in the
      // DB now has a real image; the hi-res scan streams in while each card flips
      await preloadImages(
        [cardBack || DEFAULT_CARD_BACK, ...res.pulls.map((c) => c.image_small || c.image_large || "")],
        { timeout: 6000, onProgress: (done, total) => { if (mounted.current) setArt({ done, total }); } },
      );
      if (!mounted.current) return;
      ok = true;
      setBusy(false);
      setRipping(false);
      setPhase("reveal");
      sfx.open();
    } catch {
      // anything unexpected during open/preload must NEVER leave the tear button stuck
      if (mounted.current) {
        setOpenError(lang === "th" ? "เกิดข้อผิดพลาด — กดฉีกซองอีกครั้งได้เลย" : "Something went wrong — tear again");
        sfx.error();
      }
    } finally {
      if (!ok && mounted.current) {
        started.current = false;
        setBusy(false);
        setRipping(false);
        setDrag(0);
        dragRef.current = 0;
        setPhase("pack");
      }
    }
  }, [mode, pack.id, pack.cards_per_pack, pack.min_rare_plus, qtyClamped, tiers, t, lang, onFinished, cardBack]);

  const tear = useCallback(() => {
    if (busy || ripping) return;
    setRipping(true);
    try {
      sfx.tear();
    } catch {
      /* audio is best-effort */
    }
    try {
      navigator.vibrate?.(30);
    } catch {
      /* ignore */
    }
    tearTimer.current = window.setTimeout(() => void runOpen(), 480);
  }, [busy, ripping, runOpen]);

  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: px * 14, y: -py * 14 });
  };

  // --- drag-to-open slider (under the pack): drag the thumb left → right to tear ---
  const sliderRef = useRef<HTMLDivElement>(null);
  const [sliderActive, setSliderActive] = useState(false);

  const setSlider = (v: number) => {
    dragRef.current = v;
    setDrag(v);
  };

  const sliderProgress = (clientX: number) => {
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect) return;
    const thumb = 56; // w-14
    const span = Math.max(1, rect.width - thumb);
    setSlider(Math.min(1, Math.max(0, (clientX - rect.left - thumb / 2) / span)));
  };

  const sliderDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack" || busy || ripping) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSliderActive(true);
    sliderProgress(e.clientX);
  };

  const sliderMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sliderActive) return;
    sliderProgress(e.clientX);
  };

  const sliderUp = () => {
    if (!sliderActive) return;
    setSliderActive(false);
    if (dragRef.current >= 0.98) {
      setSlider(1);
      tear();
      return;
    }
    setSlider(0);
  };

  const sliderKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (phase !== "pack" || busy || ripping) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      tear();
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const v = Math.min(1, dragRef.current + 0.15);
      setSlider(v);
      if (v >= 1) tear();
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSlider(Math.max(0, dragRef.current - 0.15));
    }
  };

  const pulls = useMemo<OpeningCard[]>(() => result?.pulls ?? [], [result]);
  const revealedCount = useMemo(() => pulls.filter((p) => flipped[p.reveal_id]).length, [pulls, flipped]);

  useEffect(() => {
    if (phase === "reveal" && pulls.length > 0 && revealedCount === pulls.length) {
      const timer = setTimeout(() => setPhase("summary"), 1500);
      return () => clearTimeout(timer);
    }
  }, [phase, revealedCount, pulls.length]);

  const flip = useCallback(
    (card: OpeningCard) => {
      if (flipped[card.reveal_id]) return;
      setFlipped((f) => ({ ...f, [card.reveal_id]: true }));
      sfx.flip();
      window.setTimeout(() => { if (mounted.current) sfx.reveal(card.tier); }, 140);
      if (card.tier === "secret" || card.tier === "illustration") {
        setJackpot(card);
        window.setTimeout(() => { if (mounted.current) setJackpot(null); }, 2600);
        try {
          navigator.vibrate?.(24);
        } catch {
          /* ignore */
        }
      }
    },
    [flipped],
  );

  const nextCard = useCallback(() => {
    if (cursor >= pulls.length - 1) {
      setPhase("summary");
      return;
    }
    const upcoming = pulls[cursor + 1];
    if (upcoming) void preloadImages([upcoming.image_large || upcoming.image_small || ""], { timeout: 5000 });
    setCursor(cursor + 1);
  }, [cursor, pulls]);

  /** how long the face stays on screen before the next card slides in */
  const dwellFor = (tier: string, sp: number) => {
    const bonus = tier === "secret" ? 1200 : tier === "illustration" ? 900 : tier === "ultra" ? 600 : tier === "rare" ? 260 : 0;
    return Math.max(300, Math.round((1500 + bonus) / sp));
  };

  // sequential auto-reveal: flip → hold so the art is readable → next card
  useEffect(() => {
    if (phase !== "reveal" || !auto) return;
    const card = pulls[cursor];
    if (!card) return;
    if (!flipped[card.reveal_id]) {
      const id = window.setTimeout(() => flip(card), 260);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => {
      if (cursor < pulls.length - 1) setCursor((c) => c + 1);
      else setAuto(false);
    }, dwellFor(card.tier, speed));
    return () => window.clearTimeout(id);
  }, [phase, auto, cursor, flipped, pulls, speed, flip]);

  const skipAll = useCallback(() => {
    setAuto(false);
    setFlipped(Object.fromEntries(pulls.map((c) => [c.reveal_id, true])));
    setPhase("summary");
  }, [pulls]);

  const totalValue = result?.mode === "real" ? result.pulls.reduce((s, p) => s + (p.buyback_points ?? 0), 0) : 0;
  const feePercent = fee.enabled ? Math.min(50, Math.max(0, fee.percent)) : 0;
  const feeAmount = Math.floor((totalValue * feePercent) / 100);
  const netValue = totalValue - feeAmount;

  useEffect(() => {
    if (mode !== "real") return;
    void Promise.resolve()
      .then(() => supabase.rpc("tcg_buyback_fee_percent"))
      .then(({ data }) => {
        const row = data as { percent?: number; enabled?: boolean } | null;
        if (row) setFee({ percent: Number(row.percent ?? 0), enabled: row.enabled !== false });
      });
  }, [mode]);

  const sellAll = async () => {
    if (busy || sold || result?.mode !== "real" || !result.pulls.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_buyback_cards", {
      p_vault_ids: result.pulls.map((p) => p.vault_item_id),
      p_idem: uid(),
    });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    sfx.coin();
    setSold(true);
    setSoldOut(true);
    push(lang === "th" ? `ขายคืนสำเร็จ +${fmt(data.points_added)} พอยต์` : `Sold back for +${fmt(data.points_added)} pts`, "success");
    onFinished(data.balance);
    await refresh();
    // cards are gone — leave the reveal screen instead of showing cards we no longer own
    window.setTimeout(() => onClose(), 1250);
  };

  const keep = async () => {
    if (result?.mode !== "real") return;
    await refresh();
    onClose();
  };

  const resetOpening = () => {
    started.current = false;
    setOpenError(null);
    setAuto(false);
    setCursor(0);
    setResult(null);
    setFlipped({});
    setSold(false);
    setDrag(0);
    dragRef.current = 0;
    setJackpot(null);
    setZoom(null);
    setPhase("pack");
  };

  return (
    <ViewportPortal>
    <div className="mobile-safe-overlay fixed inset-0 z-[95] flex items-center justify-center bg-[#04050a]/95 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={demo ? (lang === "th" ? "ทดลองเปิดซอง" : "Demo pack opening") : (lang === "th" ? "เปิดซอง" : "Pack opening")} data-opening-mode={mode} data-opening-phase={phase}>
      
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex min-w-0 items-center gap-2 text-xs text-white/50">
          {demo ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gold/30 bg-gold/10 px-2 py-1 font-bold text-gold">
              <FlaskConical className="h-3 w-3" /> {lang === "th" ? "ทดลอง" : "DEMO"}
            </span>
          ) : <Layers className="h-3.5 w-3.5 shrink-0 text-gold" />}
          <span className="truncate">{lang === "th" ? pack.name : pack.name_en || pack.name} · {qtyClamped} {lang === "th" ? "ซอง" : qtyClamped === 1 ? "pack" : "packs"}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!(demo && phase === "summary") && (
            <button
              onClick={() => {
                const v = !sound;
                setSound(v);
                setSoundEnabled(v);
                if (v) {
                  unlockAudio();
                  sfx.coin();
                }
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/70 hover:text-white"
              aria-label="sound"
            >
              {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          )}
          {(demo ? phase !== "summary" : Boolean(result)) ? (
            <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/70 hover:text-white" aria-label="close">
              <X className="h-4 w-4" />
            </button>
          ) : !demo ? (
            // A real purchase is confirmed before entering; it cannot be cancelled mid-open.
            <span className="h-9 w-9" aria-hidden />
          ) : null}
        </div>
      </div>
      
      {jackpot && phase === "reveal" && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="animate-burst absolute h-[70vmin] w-[70vmin] rounded-full bg-[radial-gradient(circle,#f5c24b66,transparent_62%)]" />
          <div className="animate-up relative rounded-3xl border border-gold/40 bg-black/70 px-8 py-6 text-center backdrop-blur">
            <div className="font-display text-3xl font-extrabold gold-text sm:text-4xl">{demo ? (lang === "th" ? "การ์ดพิเศษ · ทดลอง" : "Special card · Demo") : t("open.bigwin")}</div>
            <div className="mt-1 text-lg font-semibold text-white">{jackpot.name}</div>
            <div className="mt-1 text-sm text-white/60">
              {lang === "th" ? jackpot.tier_name_th : jackpot.tier_name_en}
              {jackpot.mode === "real" && <> · {fmt(jackpot.buyback_points)} {t("common.points")}</>}
            </div>
          </div>
        </div>
      )}

      
      {phase === "pack" && (
        <div className="relative flex w-full max-w-sm flex-col items-center px-6">
          <div className="absolute -inset-10 rounded-full bg-violet/20 blur-3xl" />
          <div
            className="relative w-full touch-none select-none"
            style={{ perspective: "1200px", maxWidth: "min(100%, max(70px, calc(71.43dvh - 9rem)))" }}
            onPointerMove={onPointer}
            onPointerLeave={() => setTilt({ x: 0, y: 0 })}
          >
            <div
              className="card-3d relative"
              style={{
                transform: ripping
                  ? "scale(1.22) rotate(-2deg)"
                  : `rotateY(${tilt.x}deg) rotateX(${tilt.y}deg) rotate(${drag * -1.6}deg) scale(${1 + drag * 0.025})`,
                opacity: ripping ? 0 : 1,
                transition: ripping
                  ? "transform 520ms cubic-bezier(.16,.9,.3,1), opacity 460ms ease-out"
                  : drag === 0
                    ? "transform 420ms cubic-bezier(.2,.8,.2,1)"
                    : undefined,
              }}
            >
              <div className="relative w-full overflow-hidden rounded-xl">
                <PackCover
                  pack={{
                    slug: pack.slug || pack.id,
                    name: pack.name,
                    name_en: pack.name_en,
                    config: {
                      logo: pack.set_logo ?? null,
                      symbol: pack.set_symbol ?? null,
                      cards_per_pack: pack.cards_per_pack ?? 10,
                    },
                  }}
                />

                <div
                  className="pointer-events-none absolute inset-0 transition-opacity duration-150"
                  style={{
                    opacity: drag * 0.95,
                    background: "radial-gradient(circle at 50% 6%, rgba(255,255,255,0.9), rgba(255,255,255,0.14) 32%, transparent 62%)",
                  }}
                />

                <div
                  className="pointer-events-none absolute inset-x-0 top-0 origin-top"
                  style={{
                    opacity: drag > 0.02 ? 1 : 0,
                    transform: `translateY(${-drag * 30}px) rotateX(${drag * -42}deg)`,
                    transformStyle: "preserve-3d",
                    transition: drag === 0 ? "transform 420ms ease, opacity 300ms ease" : undefined,
                  }}
                >
                  <div
                    className="h-9 bg-[linear-gradient(180deg,#efe9df,#c7bfb1_55%,#948c80)] shadow-[0_14px_28px_-10px_rgba(0,0,0,0.8)]"
                    style={{
                      clipPath:
                        "polygon(0 0,100% 0,100% 72%,93% 88%,86% 68%,79% 90%,72% 70%,65% 92%,58% 70%,51% 90%,44% 68%,37% 90%,30% 70%,23% 92%,16% 72%,9% 88%,0 70%)",
                    }}
                  />
                </div>

              </div>
            </div>
          </div>

          {/* drag-to-open slider */}
          <div className="mt-6 w-full select-none">
            <div
              ref={sliderRef}
              role="slider"
              tabIndex={0}
              aria-label={lang === "th" ? "ลากเพื่อเปิดซอง" : "Drag to open"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(drag * 100)}
              onKeyDown={sliderKey}
              onPointerDown={sliderDown}
              onPointerMove={sliderMove}
              onPointerUp={sliderUp}
              onPointerCancel={sliderUp}
              className={cn(
                "relative flex h-14 w-full touch-none items-center overflow-hidden rounded-full border border-white/12 bg-black/40 outline-none transition-shadow",
                sliderActive ? "cursor-grabbing ring-2 ring-violet-400/50" : "cursor-grab focus-visible:ring-2 focus-visible:ring-violet-400/40",
              )}
            >
              <div
                className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-violet/75 via-[#a78bfa]/75 to-cyan/75"
                style={{
                  width: `calc(${drag} * (100% - 3.5rem) + 3.5rem)`,
                  transition: sliderActive ? undefined : "width 300ms cubic-bezier(.2,.8,.2,1)",
                }}
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
                <ChevronLeft className={cn("h-3.5 w-3.5", drag > 0.05 && "opacity-0")} />
                {lang === "th" ? "ลากเพื่อฉีกซอง" : "Drag to tear"}
                <ChevronRight className="h-3.5 w-3.5 animate-pulse" />
              </div>
              <div
                className="pointer-events-none absolute top-1/2 z-10 flex h-12 w-14 items-center justify-center rounded-full bg-gradient-to-b from-white/95 to-white/70 shadow-[0_10px_24px_-8px_rgba(0,0,0,0.95),inset_0_-2px_4px_rgba(0,0,0,0.15)]"
                style={{
                  left: `calc(${drag} * (100% - 3.5rem) + 1.75rem)`,
                  transform: "translate(-50%, -50%)",
                  transition: sliderActive ? undefined : "left 300ms cubic-bezier(.2,.8,.2,1)",
                }}
              >
                <ChevronRight className="h-5 w-5 text-[#241a06]" />
              </div>
            </div>

            <p className="mt-3 text-center text-[11px] text-white/35">
              {demo
                ? (lang === "th" ? "ลากเพื่อทดลองฉีกซอง · การ์ดไม่เข้าคลัง" : "Drag to try opening · cards are not awarded")
                : (lang === "th" ? "ลากแถบไปทางขวาเพื่อฉีกซอง" : "Drag the slider right to tear the pack")}
            </p>
            {openError && (
              <div className="mt-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-center text-[12px] font-medium text-red-200">
                {openError}
              </div>
            )}
          </div>
        </div>
      )}

      {zoom && (
        <div
          className="mobile-safe-overlay absolute inset-0 z-[60] flex items-center justify-center bg-black/90 p-5 backdrop-blur-md"
          onClick={() => setZoom(null)}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setZoom(null); } }}
          role="dialog"
          aria-modal="true"
          aria-label={lang === "th" ? `การ์ด ${zoom.name}` : `Card ${zoom.name}`}
        >
          <button
            type="button"
            autoFocus
            onClick={() => setZoom(null)}
            aria-label={lang === "th" ? "ปิด" : "Close"}
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="mobile-dialog-panel animate-up max-h-[92dvh] w-[min(88vw,430px)] overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom" onClick={(e) => e.stopPropagation()}>
            <div
              className={cn(
                "relative overflow-hidden rounded-2xl",
                zoom.tier === "secret" && "fx-frame fx-secret",
                zoom.tier === "illustration" && "fx-frame fx-illustration",
                zoom.tier === "ultra" && "fx-frame fx-ultra",
                zoom.tier === "rare" && "fx-frame fx-rare",
              )}
            >
              <CardImage
                src={zoom.image_large || zoom.image_small}
                fallbackSrc={zoom.image_small}
                alt={zoom.name}
                loading="eager"
                className="rounded-2xl"
              />
            </div>
            <div className="mt-4 text-center">
              <div className="font-display text-lg font-bold text-white">{zoom.name}</div>
              <div className="mt-1 text-xs font-semibold" style={{ color: zoom.tier_color }}>
                {lang === "th" ? zoom.tier_name_th : zoom.tier_name_en}
                {zoom.mode === "real" && <> · {fmt(zoom.buyback_points)} {t("common.points")}</>}
              </div>
              <div className="mt-3 inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-[10px] text-white/60">
                {lang === "th" ? "แตะพื้นที่ว่างเพื่อปิด" : "Tap anywhere to close"}
              </div>
            </div>
          </div>
        </div>
      )}

      {soldOut && (
        <div className="pointer-events-none fixed inset-0 z-[96] flex items-center justify-center bg-[#04050a]/70 backdrop-blur-sm">
          <div className="animate-up flex flex-col items-center gap-2 rounded-3xl border border-gold/40 bg-black/70 px-9 py-7 text-center shadow-[0_30px_80px_-30px_#f5c24b66]">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gold/15 ring-1 ring-gold/50">
              <Coins className="h-8 w-8 text-gold" />
            </div>
            <div className="font-display text-xl font-extrabold text-gold">
              {lang === "th" ? "ขายคืนเรียบร้อย" : "Sold back"}
            </div>
            <div className="text-sm text-white/70">
              +{fmt(totalValue)} {t("common.points")}
            </div>
          </div>
        </div>
      )}

      {ripping && (
        <div className="pointer-events-none fixed inset-0 z-[95] overflow-hidden">
          <div className="rip-flash absolute inset-0 bg-white" />
          <div className="rip-burst absolute left-1/2 top-1/2 h-[120vmax] w-[120vmax] -translate-x-1/2 -translate-y-1/2 rounded-full" />
          <div className="rip-rays absolute left-1/2 top-1/2 h-[110vmax] w-[110vmax] -translate-x-1/2 -translate-y-1/2" />
          {RIP_SHARDS.map((s, i) => (
            <span
              key={i}
              className="rip-shard"
              style={{
                left: s.left,
                top: s.top,
                width: s.w,
                height: s.h,
                background: s.bg,
                animationDelay: s.delay,
                "--dx": s.dx,
                "--dy": s.dy,
                "--rot": s.rot,
              } as CSSProperties}
            />
          ))}
        </div>
      )}

      {phase === "opening" && (
        <div className="flex flex-col items-center">
          <div className="relative h-48 w-36" style={{ perspective: "1000px" }}>
            <div
              className="spin-slow absolute -inset-14 rounded-full blur-2xl"
              style={{
                background:
                  "conic-gradient(from 0deg, rgba(124,92,255,0.35), rgba(245,194,75,0.25), rgba(34,211,238,0.3), rgba(124,92,255,0.35))",
              }}
            />
            {[2, 1, 0].map((i) => (
              <div
                key={i}
                className="opening-card absolute inset-0"
                style={{ animationDelay: `${i * 170}ms`, zIndex: 10 - i, transformOrigin: "50% 130%" }}
              >
                <CardBack glow={i === 0 ? "#7c5cff" : undefined} />
              </div>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-2 text-sm text-white/70">
            <Loader2 className="h-4 w-4 animate-spin text-violet-300" />
            {lang === "th" ? "กำลังทำการโหลดภาพการ์ด" : "Loading card images"}
          </div>
          {art.total > 0 && (
            <>
              <div className="mt-3 w-44">
                <div className="h-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-all duration-200"
                    style={{ width: `${Math.round((art.done / art.total) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="mt-1.5 text-[11px] tabular-nums text-white/35">
                {art.done}/{art.total} {lang === "th" ? "ใบ" : "cards"}
              </div>
            </>
          )}
        </div>
      )}

      {phase === "reveal" && (
        <div className="relative z-10 flex h-dvh w-full flex-col px-4 pb-3 pt-16">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5 text-white/55">
              <span className="font-display text-lg font-extrabold text-white">
                {Math.min(cursor + 1, pulls.length)}
              </span>
              <span className="text-xs">/ {pulls.length}</span>
              <span className="ml-1 text-[11px] text-white/35">{lang === "th" ? "ใบ" : "cards"}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5">
                {[1, 2, 3, 4, 5].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpeed(sp)}
                    className={cn(
                      "h-7 rounded-md px-2 text-[11px] font-bold tabular-nums transition",
                      speed === sp ? "bg-gold text-[#1a1405]" : "text-white/50",
                    )}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
              <Button size="sm" variant={auto ? "gold" : "ghost"} onClick={() => setAuto((v) => !v)}>
                {auto ? (lang === "th" ? "หยุด" : "Pause") : lang === "th" ? "อัตโนมัติ" : "Auto"}
              </Button>
              <Button size="sm" variant="ghost" onClick={skipAll}>
                {lang === "th" ? "ข้าม" : "Skip"}
              </Button>
            </div>
          </div>

          <div className="mx-auto mb-2 mt-2 h-1 w-full max-w-sm overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-all duration-300"
              style={{ width: `${pulls.length ? (revealedCount / pulls.length) * 100 : 0}%` }}
            />
          </div>

          <div className="min-h-0 flex-1">
            <RevealDeck
              pulls={pulls}
              lang={lang}
              cursor={cursor}
              isRevealed={(id) => Boolean(flipped[id])}
              onFlip={flip}
              onNext={nextCard}
            />
          </div>
        </div>
      )}

      {phase === "summary" && result && (
        <div className="relative z-10 flex w-full max-w-3xl justify-center px-4 py-[max(1rem,env(safe-area-inset-top))]">
          {/* The scroll container clips to its own rounded frame so the scrollbar
              can never paint outside the card (it used to float over the backdrop). */}
          <div className="glass max-h-[min(calc(100dvh-9rem),40rem)] w-full overflow-hidden rounded-3xl">
            <div className="no-scrollbar max-h-[min(calc(100dvh-9rem),40rem)] overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom rounded-3xl p-5 sm:p-7">
            <div className="text-center">
              <div className="text-[11px] uppercase tracking-[0.2em] text-white/40">{result.mode === "demo" ? (lang === "th" ? "สรุปการทดลองเปิดซอง" : "Demo opening summary") : t("open.summary")}</div>
              <div className="mt-1 font-display text-2xl font-extrabold">
                {pulls.length} {lang === "th" ? "ใบ" : "cards"}
              </div>
              {result.mode === "demo" ? (
                <p className="mt-2 text-xs leading-relaxed text-amber-100/75">
                  {lang === "th" ? "ผลทดลองเท่านั้น · การ์ดไม่ได้เข้าคลังหรือเป็นรางวัล" : "Demo only · These cards are not awarded or added to your vault."}
                </p>
              ) : (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-sm text-white/60">
                  <span>
                    {lang === "th" ? "มูลค่าขายคืน" : "Buyback value"}: <span className="font-semibold text-gold">{fmt(netValue)} {t("common.points")}</span>
                    {feePercent > 0 && (
                      <span className="ml-1 text-[11px] text-white/35">
                        ({lang === "th" ? "หัก" : "after"} {feePercent}% {lang === "th" ? "ค่าธรรมเนียม" : "fee"} -{fmt(feeAmount)})
                      </span>
                    )}
                  </span>
                  <span className="text-white/20">|</span>
                  <span>{lang === "th" ? "คงเหลือ" : "Balance"}: <span className="font-semibold text-white">{fmt(result.data.balance)}</span></span>
                </div>
              )}
            </div>

            <p className="mt-4 text-center text-[11px] text-white/35">
              {lang === "th" ? "แตะการ์ดเพื่อดูแบบเต็มขนาด" : "Tap a card to view it full-size"}
            </p>
            <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {pulls.map((c, i) => (
                <button
                  key={c.reveal_id}
                  type="button"
                  onClick={() => setZoom(c)}
                  aria-label={lang === "th" ? `ดูการ์ด ${c.name}` : `View ${c.name}`}
                  className={cn(
                    "group relative cursor-zoom-in overflow-hidden rounded-lg border transition-transform duration-200 hover:z-10 hover:scale-[1.06] focus-visible:z-10 focus-visible:scale-[1.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
                    c.tier === "secret" && "fx-frame fx-secret",
                    c.tier === "illustration" && "fx-frame fx-illustration",
                    c.tier === "ultra" && "fx-frame fx-ultra",
                    c.tier === "rare" && "fx-frame fx-rare",
                  )}
                  style={{
                    borderColor: c.tier === "secret" ? "#f5c24b99" : `${c.tier_color}66`,
                    animation: `float-up 420ms cubic-bezier(.2,.8,.2,1) ${Math.min(i * 18, 600)}ms both`,
                  }}
                >
                  <CardImage src={c.image_small || c.image_large} alt={c.name} loading={i < 12 ? "eager" : "lazy"} className="rounded-lg" />
                  {(c.tier === "secret" || c.tier === "illustration") && (
                    <span className="pointer-events-none absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-[1px] text-[9px] font-black text-gold">
                      {c.tier === "secret" ? "SECRET" : "ILLUS"}
                    </span>
                  )}
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/85 to-transparent pb-1.5 pt-4 opacity-0 transition-opacity group-hover:opacity-100">
                    <Maximize2 className="h-3 w-3 text-white/85" />
                  </span>
                </button>
              ))}
            </div>

            {result.mode === "demo" ? (
              <div className="mt-5 grid gap-2 sm:grid-cols-2" data-summary-actions>
                <Button variant="ghost" onClick={onClose}>{lang === "th" ? "ออก" : "Exit"}</Button>
                <Button onClick={resetOpening}>{lang === "th" ? "เปิดอีกครั้ง" : "Open again"}</Button>
              </div>
            ) : (
              <div className="mt-5 grid gap-2 sm:grid-cols-3" data-summary-actions>
                <Button variant="ghost" onClick={keep} disabled={busy}>
                  {t("open.keep")}
                </Button>
                <Button variant="gold" onClick={sellAll} loading={busy} disabled={busy || sold}>
                  <Coins className="h-4 w-4" />
                  {sold ? t("open.sold") : `${t("open.sell")} (+${fmt(netValue)})`}
                </Button>
                <Button
                  onClick={async () => {
                    // Every real open is a purchase — re-confirm before spending again.
                    const ok = await confirm({
                      title: lang === "th" ? "เปิดอีกครั้ง?" : "Open again?",
                      body: lang === "th"
                        ? `การเปิดครั้งใหม่จะหัก ${fmt(pack.price_points * qtyClamped)} พอยต์ทันที`
                        : `A new open spends ${fmt(pack.price_points * qtyClamped)} points immediately.`,
                      confirmText: lang === "th" ? "ยืนยันการซื้อ" : "Confirm purchase",
                      cancelText: lang === "th" ? "ยกเลิก" : "Cancel",
                      tone: "gold",
                    });
                    if (ok) resetOpening();
                  }}
                  disabled={busy}
                >
                  {t("open.again")}
                </Button>
              </div>
            )}
            </div>
          </div>
        </div>
      )}
    </div>
    </ViewportPortal>
  );
}
