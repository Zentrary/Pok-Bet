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
import { DEFAULT_CARD_BACK, useCardBackImage } from "@/components/card-back";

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
  const [art, setArt] = useState({ done: 0, total: 0 });
  const cardBack = useCardBackImage();
  const started = useRef(false);
  const dragRef = useRef(0);

  useEffect(() => setSound(isSoundEnabled()), []);

  const runOpen = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setPhase("opening");
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_open_pack", {
      p_pack_id: pack.id,
      p_quantity: quantity,
      p_idem: uid(),
    });
    if (error) {
      const msg = error.message.includes("INSUFFICIENT_POINTS")
        ? t("pack.insufficient")
        : error.message.includes("DAILY_LIMIT")
          ? lang === "th" ? "ถึงลิมิตการเปิดต่อวันแล้ว" : "Daily limit reached"
          : error.message.includes("PACK_NOT_AVAILABLE")
            ? t("pack.paused")
            : error.message;
      push(msg, "error");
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
    await preloadImages(
      [cardBack || DEFAULT_CARD_BACK, ...res.pulls.map((c) => c.image_large || c.image_small || "")],
      { timeout: 6000, onProgress: (done, total) => setArt({ done, total }) },
    );
    setBusy(false);
    setRipping(false);
    setPhase("reveal");
    sfx.open();
  }, [pack.id, quantity, push, t, lang, onClose, onFinished, cardBack]);

  const tear = () => {
    if (busy || ripping) return;
    setRipping(true);
    sfx.tear();
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate?.(28);
      } catch {
        /* ignore */
      }
    }
    window.setTimeout(() => void runOpen(), 460);
  };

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
    if (pulled > 0.4) tear();
    else {
      dragRef.current = 0;
      setDrag(0);
    }
  };

  const pulls = result?.pulls ?? [];
  const revealedCount = useMemo(() => pulls.filter((p) => flipped[p.vault_item_id]).length, [pulls, flipped]);

  useEffect(() => {
    if (phase === "reveal" && pulls.length > 0 && revealedCount === pulls.length) {
      const timer = setTimeout(() => setPhase("summary"), 900);
      return () => clearTimeout(timer);
    }
  }, [phase, revealedCount, pulls.length]);

  const flip = (card: PullCard) => {
    if (flipped[card.vault_item_id]) return;
    setFlipped((f) => ({ ...f, [card.vault_item_id]: true }));
    sfx.flip();
    setTimeout(() => sfx.reveal(card.tier), 120);
    if (card.tier === "secret" || card.tier === "illustration") {
      setJackpot(card);
      setTimeout(() => setJackpot(null), 2600);
    }
  };

  const revealAll = () => {
    pulls.forEach((c, i) => {
      setTimeout(() => {
        setFlipped((f) => (f[c.vault_item_id] ? f : { ...f, [c.vault_item_id]: true }));
        sfx.flip();
      }, i * 90);
    });
  };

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
    push(lang === "th" ? `ขายคืนสำเร็จ +${fmt(data.points_added)} พอยต์` : `Sold back for +${fmt(data.points_added)} pts`, "success");
    onFinished(data.balance);
    await refresh();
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
              {lang === "th" ? "กดปุ่ม หรือปัดบนซองเพื่อฉีก" : "Tap the button or swipe the pack"}
            </p>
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
          <div className="relative h-44 w-32">
            <div className="absolute -inset-10 animate-pulse rounded-full bg-violet/30 blur-3xl" />
            <div className="relative h-full w-full overflow-hidden rounded-lg bg-[linear-gradient(150deg,#1b1f2e,#0a0c12)] ring-1 ring-white/15">
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="font-display text-[10px] font-extrabold uppercase tracking-[0.36em] text-white/30">TCGBet</span>
              </div>
              <div className="pack-scan absolute inset-y-0 w-1/3 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.28),transparent)]" />
            </div>
          </div>
          <div className="mt-5 flex items-center gap-2 text-sm text-white/65">
            <Loader2 className="h-4 w-4 animate-spin" />
            {lang === "th" ? "กำลังสุ่มและเตรียมภาพการ์ด..." : "Rolling and preparing art…"}
          </div>
          {art.total > 0 && (
            <div className="mt-2 w-40">
              <div className="h-1 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-gradient-to-r from-violet to-cyan" style={{ width: `${(art.done / art.total) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      )}

      {phase === "reveal" && (
        <div className="relative z-10 flex h-dvh w-full flex-col px-5 pt-16 pb-5">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-white/55">
              <span className="font-display text-sm font-bold text-white/85">
                {revealedCount}/{pulls.length}
              </span>
              {lang === "th" ? "ใบ" : "cards"}
            </div>
            <Button size="sm" variant="ghost" onClick={revealAll}>
              {t("open.skip")}
            </Button>
          </div>
          <div className="mx-auto mb-3 h-px w-full max-w-sm overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-all duration-300"
              style={{ width: `${pulls.length ? (revealedCount / pulls.length) * 100 : 0}%` }}
            />
          </div>
          <div className="min-h-0 flex-1">
            <RevealDeck pulls={pulls} lang={lang} isRevealed={(id) => Boolean(flipped[id])} onFlip={flip} />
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
              {pulls.map((c) => (
                <div
                  key={c.vault_item_id}
                  className="relative overflow-hidden rounded-lg border"
                  style={{ borderColor: `${c.tier_color}55` }}
                >
                  <CardImage src={c.image_small} alt={c.name} className="rounded-lg" />
                  {(c.tier === "secret" || c.tier === "illustration") && (
                    <div className="pointer-events-none absolute inset-0 holo-shine opacity-35" />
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
