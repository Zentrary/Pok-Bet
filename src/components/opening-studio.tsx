"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Coins, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { supabase, type OpenResult, type PullCard } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { cn, fmt, uid } from "@/lib/utils";
import { sfx, isSoundEnabled, setSoundEnabled } from "@/lib/sound";
import { Button } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { RevealDeck } from "@/components/reveal-deck";
import { PackCover } from "@/components/pack-cover";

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
  const started = useRef(false);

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
    setBusy(false);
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
      onClose();
      return;
    }
    const res = data as OpenResult;
    setResult(res);
    onFinished(res.balance);
    setPhase("reveal");
    sfx.open();
  }, [pack.id, quantity, push, t, lang, onClose, onFinished]);

  const tear = () => {
    sfx.tear();
    void runOpen();
  };

  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: px * 14, y: -py * 14 });
  };

  const swipeStart = useRef<number | null>(null);
  const onSwipe = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== "pack") return;
    if (swipeStart.current === null) {
      swipeStart.current = e.clientX;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.min(1, Math.abs(e.clientX - swipeStart.current) / (rect.width * 0.7));
    setDrag(p);
  };
  const endSwipe = () => {
    if (drag > 0.55) tear();
    else setDrag(0);
    swipeStart.current = null;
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
            style={{ perspective: "1100px" }}
            onPointerMove={onPointer}
            onPointerLeave={() => setTilt({ x: 0, y: 0 })}
          >
            <div
              className="card-3d relative"
              style={{ transform: `rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)` }}
              onPointerDown={onSwipe}
              onPointerMove={onSwipe}
              onPointerUp={endSwipe}
              onPointerCancel={endSwipe}
            >
              <div className="relative w-full">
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
                  className="absolute inset-x-0 top-0 z-10 h-[3px] bg-white/50 transition-all"
                  style={{ transform: `translateY(${drag * 46}px)`, opacity: 0.9 }}
                />
                <div className="absolute inset-x-0 bottom-4 text-center text-[10px] uppercase tracking-[0.2em] text-white/50">
                  {t("open.tear")}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-6 w-full">
            <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-violet to-cyan transition-all" style={{ width: `${drag * 100}%` }} />
            </div>
            <Button className="w-full" size="lg" onClick={tear}>
              {lang === "th" ? "ฉีกซอง" : "Tear open"} · {fmt(pack.price_points * quantity)} {t("common.points")}
            </Button>
            <p className="mt-2 text-center text-[11px] text-white/35">{t("open.tilt")}</p>
          </div>
        </div>
      )}

      
      {phase === "opening" && (
        <div className="flex flex-col items-center">
          <div className="relative h-40 w-28 animate-pulse rounded-xl bg-gradient-to-br from-violet/40 to-cyan/20" />
          <div className="mt-4 text-sm text-white/60">{lang === "th" ? "กำลังสุ่มการ์ดบนเซิร์ฟเวอร์..." : "Rolling on the server…"}</div>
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
