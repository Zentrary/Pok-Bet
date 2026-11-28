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

type TierRow = { tier: string; weight: number };

type Phase = "pack" | "opening" | "reveal" | "summary";

export function OpeningStudio({
  pack,
  tiers,
  quantity,
  onClose,
  onFinished,
}: {
  pack: { id: string; name: string; name_en: string | null; price_points: number; cover_url?: string | null; hero_image?: string | null };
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

  // swipe-to-tear across the top of the pack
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
      {/* top bar */}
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

      {/* jackpot banner */}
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

      {/* PHASE: pack */}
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
              <div className="foil relative aspect-[3/4.15] w-full overflow-hidden rounded-2xl border border-white/15">
                {pack.hero_image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pack.hero_image} alt="" className="absolute inset-0 m-auto max-h-[62%] w-auto rotate-[-4deg] rounded-md shadow-2xl" />
                )}
                <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/60 to-transparent" />
                <div className="absolute inset-x-4 top-3 flex items-center justify-between">
                  <span className="rounded-full bg-black/50 px-2 py-0.5 text-[9px] font-bold tracking-widest text-white/70">
                    {quantity}× BOOSTER
                  </span>
                  <span className="text-[9px] font-bold tracking-widest text-white/50">TCGBet</span>
                </div>
                {/* tear line */}
                <div
                  className="absolute inset-x-0 top-0 z-10 border-b-2 border-dashed border-white/40 transition-all"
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

      {/* PHASE: opening */}
      {phase === "opening" && (
        <div className="flex flex-col items-center">
          <div className="relative h-40 w-28 animate-pulse rounded-xl bg-gradient-to-br from-violet/40 to-cyan/20" />
          <div className="mt-4 text-sm text-white/60">{lang === "th" ? "กำลังสุ่มการ์ดบนเซิร์ฟเวอร์..." : "Rolling on the server…"}</div>
        </div>
      )}

      {/* PHASE: reveal */}
      {phase === "reveal" && (
        <div className="relative z-10 flex h-full w-full flex-col px-4 pt-16 pb-28">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm text-white/60">
              {revealedCount}/{pulls.length} {lang === "th" ? "ใบ" : "cards"}
            </div>
            <Button size="sm" variant="ghost" onClick={revealAll}>
              {t("open.skip")}
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <div
              className={cn(
                "mx-auto grid gap-2 sm:gap-3",
                pulls.length <= 2 ? "max-w-xs grid-cols-1" : pulls.length <= 10 ? "max-w-2xl grid-cols-3 sm:grid-cols-5" : "max-w-5xl grid-cols-4 sm:grid-cols-6 lg:grid-cols-8",
              )}
            >
              {pulls.map((c) => (
                <button
                  key={c.vault_item_id}
                  onClick={() => flip(c)}
                  className="relative aspect-[5/7] w-full"
                  style={{ perspective: "900px" }}
                >
                  <div
                    className="flip-inner relative h-full w-full"
                    style={{ transform: flipped[c.vault_item_id] ? "rotateY(180deg)" : "rotateY(0deg)" }}
                  >
                    {/* back */}
                    <div className="backface-hidden absolute inset-0 overflow-hidden rounded-lg border border-white/15 bg-[linear-gradient(140deg,#1b1f2c,#0b0d13_55%,#232a3d)]">
                      <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_30%_20%,#7c5cff66,transparent_55%),radial-gradient(circle_at_70%_80%,#22d3ee44,transparent_55%)]" />
                      <div className="absolute inset-0 flex items-center justify-center font-display text-[10px] font-bold tracking-widest text-white/30">
                        TCGBet
                      </div>
                    </div>
                    {/* front */}
                    <div
                      className="backface-hidden absolute inset-0 overflow-hidden rounded-lg border bg-[#0b0d13]"
                      style={{
                        transform: "rotateY(180deg)",
                        borderColor: `${c.tier_color}66`,
                        boxShadow: `0 0 26px -6px ${c.tier_color}88`,
                      }}
                    >
                      <CardImage src={c.image_large || c.image_small} alt={c.name} className="rounded-lg" />
                      {(c.tier === "ultra" || c.tier === "illustration" || c.tier === "secret") && (
                        <div className="pointer-events-none absolute inset-0 holo-shine opacity-40" />
                      )}
                      <div
                        className="absolute inset-x-0 bottom-0 px-1.5 py-1 text-[8px] font-bold uppercase tracking-wide"
                        style={{ background: "linear-gradient(0deg,#000c,#0000)", color: c.tier_color }}
                      >
                        {lang === "th" ? c.tier_name_th : c.tier_name_en}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PHASE: summary */}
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
