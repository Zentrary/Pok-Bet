"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Coins, Loader2, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { supabase, type OpenResult, type PullCard } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { cn, fmt, uid } from "@/lib/utils";
import { sfx, isSoundEnabled, setSoundEnabled } from "@/lib/sound";
import { Button } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { RevealDeck } from "@/components/reveal-deck";
import { PackCover } from "@/components/pack-cover";
import { preloadImages } from "@/lib/preload";
import { CardBack, DEFAULT_CARD_BACK, useCardBackImage } from "@/components/card-back";

type TierRow = { tier: string; weight: number };

type Phase = "pack" | "opening" | "reveal" | "summary";

export function OpeningStudio({
  pack,
  tiers,
  quantity,
  onClose,
  onFinished,
}: {
  pack: {
    id: string;
    slug?: string;
    name: string;
    name_en: string | null;
    price_points: number;
    cover_mode?: string;
    cover_url?: string | null;
    set_logo?: string | null;
    set_symbol?: string | null;
    hero_image?: string | null;
    hero_name?: string | null;
    cards_per_pack?: number;
  };
  tiers: TierRow[];
  quantity: number;
  onClose: () => void;
  onFinished: (balance: number) => void;
}) {
  const { t, lang } = useI18n();
  const { session, refresh } = useAuth();
  const { push } = useToast();
  const [phase, setPhase] = useState<Phase>("pack");
  const [drag, setDrag] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [result, setResult] = useState<OpenResult | null>(null);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [sold, setSold] = useState(false);
  const [jackpot, setJackpot] = useState<PullCard | null>(null);
  const [sound, setSound] = useState(true);
  const [ripping, setRipping] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const [art, setArt] = useState({ done: 0, total: 0 });
  const [openError, setOpenError] = useState<string | null>(null);
  const [soldOut, setSoldOut] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState(2);
  const cardBack = useCardBackImage();
  const started = useRef(false);
  const dragRef = useRef(0);

  useEffect(() => setSound(isSoundEnabled()), []);

  const runOpen = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setOpenError(null);
    setPhase("opening");
    setBusy(true);
    let data: unknown = null;
    let error: { message: string } | null = null;
    try {
      const res = await supabase.rpc("tcg_open_pack", {
        p_pack_id: pack.id,
        p_quantity: quantity,
        p_idem: uid(),
      });
      data = res.data;
      error = res.error;
    } catch (e) {
      error = { message: e instanceof Error ? e.message : "NETWORK_ERROR" };
    }
    if (error) {
      const msg = error.message.includes("INSUFFICIENT_POINTS")
        ? t("pack.insufficient")
        : error.message.includes("DAILY_LIMIT")
          ? lang === "th" ? "ถึงลิมิตการเปิดต่อวันแล้ว" : "Daily limit reached"
          : error.message.includes("PACK_NOT_AVAILABLE")
            ? t("pack.paused")
            : error.message;
      push(msg, "error");
      setOpenError(msg);
      sfx.error();
      started.current = false;
      setBusy(false);
      setRipping(false);
      setDrag(0);
      dragRef.current = 0;
      setPhase("pack");
      return;
    }
    const res = data as OpenResult;
    setResult(res);
    onFinished(res.balance);
    setArt({ done: 0, total: res.pulls.length });
    setCursor(0);
    setAuto(false);
    setFlipped({});
    await preloadImages(
      [cardBack || DEFAULT_CARD_BACK, ...res.pulls.map((c) => c.image_large || c.image_small || "")],
      { timeout: 6000, onProgress: (done, total) => setArt({ done, total }) },
    );
    setBusy(false);
    setRipping(false);
    setPhase("reveal");
    sfx.open();
  }, [pack.id, quantity, push, t, lang, onClose, onFinished, cardBack]);

  const tear = useCallback(() => {
    if (busy || ripping) return;
    setRipping(true);
    setBurstKey((k) => k + 1);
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
    window.setTimeout(() => void runOpen(), 480);
  }, [busy, ripping, runOpen]);

  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: px * 14, y: -py * 14 });
  };

  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const beginSwipe = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack" || ripping) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    swipeStart.current = { x: e.clientX, y: e.clientY };
  };

  const onSwipe = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStart.current || phase !== "pack") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = Math.abs(e.clientX - swipeStart.current.x);
    const dy = Math.abs(e.clientY - swipeStart.current.y) * 0.85;
    const next = Math.min(1, Math.max(dx, dy) / (rect.width * 0.52));
    dragRef.current = next;
    setDrag(next);
  };

  const endSwipe = () => {
    const pulled = dragRef.current;
    swipeStart.current = null;
    if (pulled > 0.34) {
      tear();
      return;
    }
    dragRef.current = 0;
    setDrag(0);
    // a tap (no real drag) on the pack also opens it
    if (pulled < 0.12) tear();
  };

  const pulls = result?.pulls ?? [];
  const revealedCount = useMemo(() => pulls.filter((p) => flipped[p.vault_item_id]).length, [pulls, flipped]);

  useEffect(() => {
    if (phase === "reveal" && pulls.length > 0 && revealedCount === pulls.length) {
      const timer = setTimeout(() => setPhase("summary"), 1500);
      return () => clearTimeout(timer);
    }
  }, [phase, revealedCount, pulls.length]);

  const flip = useCallback(
    (card: PullCard) => {
      if (flipped[card.vault_item_id]) return;
      setFlipped((f) => ({ ...f, [card.vault_item_id]: true }));
      sfx.flip();
      window.setTimeout(() => sfx.reveal(card.tier), 140);
      if (card.tier === "secret" || card.tier === "illustration") {
        setJackpot(card);
        window.setTimeout(() => setJackpot(null), 2600);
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
    if (!flipped[card.vault_item_id]) {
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
    setFlipped(Object.fromEntries(pulls.map((c) => [c.vault_item_id, true])));
    setPhase("summary");
  }, [pulls]);

  const totalValue = pulls.reduce((s, p) => s + (p.buyback_points ?? 0), 0);

  const sellAll = async () => {
    if (!pulls.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_buyback_cards", {
      p_vault_ids: pulls.map((p) => p.vault_item_id),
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
    await refresh();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#04050a]/95 backdrop-blur-md">
      
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-white/50">
          <Sparkles className="h-3.5 w-3.5 text-gold" />
          {lang === "th" ? pack.name : pack.name_en || pack.name} · {quantity} {lang === "th" ? "ซอง" : "packs"}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const v = !sound;
              setSound(v);
              setSoundEnabled(v);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/70 hover:text-white"
            aria-label="sound"
          >
            {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/70 hover:text-white" aria-label="close">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      
      {jackpot && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
          <div className="animate-burst absolute h-[70vmin] w-[70vmin] rounded-full bg-[radial-gradient(circle,#f5c24b66,transparent_62%)]" />
          <div className="animate-up relative rounded-3xl border border-gold/40 bg-black/70 px-8 py-6 text-center backdrop-blur">
            <div className="font-display text-3xl font-extrabold gold-text sm:text-4xl">{t("open.bigwin")}</div>
            <div className="mt-1 text-lg font-semibold text-white">{jackpot.name}</div>
            <div className="mt-1 text-sm text-white/60">
              {lang === "th" ? jackpot.tier_name_th : jackpot.tier_name_en} · {fmt(jackpot.buyback_points)} {t("common.points")}
            </div>
          </div>
        </div>
      )}

      
      {phase === "pack" && (
        <div className="relative flex w-full max-w-sm flex-col items-center px-6">
          <div className="absolute -inset-10 rounded-full bg-violet/20 blur-3xl" />
          <div
            className="relative w-full touch-none select-none"
            style={{ perspective: "1200px" }}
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
              onPointerDown={beginSwipe}
              onPointerMove={onSwipe}
              onPointerUp={endSwipe}
              onPointerCancel={endSwipe}
            >
              <div className="relative w-full overflow-hidden rounded-xl">
                <PackCover
                  pack={{
                    slug: pack.slug || pack.id,
                    name: pack.name,
                    name_en: pack.name_en,
                    cover_mode: pack.cover_mode || "auto",
                    cover_url: pack.cover_url ?? null,
                    config: {
                      logo: pack.set_logo ?? null,
                      symbol: pack.set_symbol ?? null,
                      hero_image: pack.hero_image ?? null,
                      hero_name: pack.hero_name ?? null,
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

                <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/70 backdrop-blur-sm">
                    <ChevronLeft className="h-3 w-3 animate-pulse" />
                    {lang === "th" ? "ปัดเพื่อฉีก" : "Swipe to tear"}
                    <ChevronRight className="h-3 w-3 animate-pulse" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 w-full">
            <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet via-[#a78bfa] to-cyan transition-[width] duration-150"
                style={{ width: `${Math.round(drag * 100)}%` }}
              />
            </div>
            <Button className="w-full" size="lg" onClick={tear} loading={ripping} disabled={ripping}>
              {lang === "th" ? "ฉีกซอง" : "Tear open"} · {fmt(pack.price_points * quantity)} {t("common.points")}
            </Button>
            <p className="mt-2 text-center text-[11px] text-white/35">
              {lang === "th" ? "กดที่ซองหรือปุ่มเพื่อฉีกได้เลย" : "Tap the pack or the button to rip it open"}
            </p>
            {openError && (
              <div className="mt-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-center text-[12px] font-medium text-red-200">
                {openError}
              </div>
            )}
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
        </div>
      )}

      {phase === "opening" && (
        <div className="flex flex-col items-center">
          <div className="relative h-48 w-36" style={{ perspective: "900px" }}>
            <div className="absolute -inset-12 animate-pulse rounded-full bg-violet/25 blur-3xl" />
            {[2, 1, 0].map((i) => (
              <div
                key={i}
                className="opening-card absolute inset-0"
                style={{ animationDelay: `${i * 170}ms`, zIndex: 10 - i }}
              >
                <CardBack glow={i === 0 ? "#7c5cff" : undefined} />
              </div>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-2 text-sm text-white/70">
            <Loader2 className="h-4 w-4 animate-spin text-violet-300" />
            {lang === "th" ? "กำลังสับไพ่และเตรียมภาพการ์ด..." : "Shuffling and preparing the art…"}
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
              <div className="flex items-center rounded-full border border-white/10 bg-black/40 p-0.5">
                {[1, 2, 3].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpeed(sp)}
                    className={cn(
                      "h-7 rounded-full px-2 text-[11px] font-bold tabular-nums transition",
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
        <div className="relative z-10 w-full max-w-3xl px-4">
          <div className="glass max-h-[86dvh] overflow-y-auto rounded-3xl p-5 sm:p-7">
            <div className="text-center">
              <div className="text-[11px] uppercase tracking-[0.2em] text-white/40">{t("open.summary")}</div>
              <div className="mt-1 font-display text-2xl font-extrabold">
                {pulls.length} {lang === "th" ? "ใบ" : "cards"}
              </div>
              <div className="mt-1 flex items-center justify-center gap-3 text-sm text-white/60">
                <span>
                  {lang === "th" ? "มูลค่าขายคืน" : "Buyback value"}: <span className="font-semibold text-gold">{fmt(totalValue)} {t("common.points")}</span>
                </span>
                <span className="text-white/20">|</span>
                <span>
                  {lang === "th" ? "คงเหลือ" : "Balance"}: <span className="font-semibold text-white">{fmt(result.balance)}</span>
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {pulls.map((c, i) => (
                <div
                  key={c.vault_item_id}
                  className={cn(
                    "group relative overflow-hidden rounded-lg border transition-transform",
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
                  <CardImage src={c.image_small} alt={c.name} className="rounded-lg" />
                  {(c.tier === "secret" || c.tier === "illustration") && (
                    <span className="pointer-events-none absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-[1px] text-[9px] font-black text-gold">
                      {c.tier === "secret" ? "SECRET" : "ILLUS"}
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-5 grid gap-2 sm:grid-cols-3">
              <Button variant="ghost" onClick={keep} disabled={busy}>
                {t("open.keep")}
              </Button>
              <Button variant="gold" onClick={sellAll} loading={busy} disabled={sold}>
                <Coins className="h-4 w-4" />
                {sold ? t("open.sold") : `${t("open.sell")} (+${fmt(totalValue)})`}
              </Button>
              <Button
                onClick={() => {
                  started.current = false;
                  setOpenError(null);
                  setAuto(false);
                  setCursor(0);
                  setResult(null);
                  setFlipped({});
                  setSold(false);
                  setDrag(0);
                  setPhase("pack");
                }}
                disabled={busy}
              >
                {t("open.again")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
