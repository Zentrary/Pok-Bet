"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Coins, Layers, RefreshCw, ShieldQuestion, Sparkles } from "lucide-react";
import { CardImage } from "@/components/card-image";
import { EMPTY_STAKE, StakeBuilder, ConfigWarning, type StakeValue } from "@/components/stake-builder";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useConfirm } from "@/components/confirm";
import { useAuth, useToast } from "@/components/providers";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { fmt, uid } from "@/lib/utils";
import { sfx } from "@/lib/sound";
import { useGameConfig } from "@/lib/use-game-config";

/**
 * Card ↔ point exchange.
 *
 * Two directions, one page, because they are two halves of the same decision:
 *
 *   points → card : points minus the house fee buy a card from the fair-value window
 *   cards → points: cards are burned for their value plus a small bonus
 *
 * Both use the same `tcg_game_rounds` ledger as the games, so the exchange shows up in the same
 * history and is subject to the same daily cap. The fee on the points → card direction is what
 * stops a points → card → points loop from being profitable.
 */

type GrantedCard = {
  vault_item_id: string;
  card_id: string;
  name: string;
  image_small: string | null;
  image_large: string | null;
  tier: string | null;
  buyback_points: number;
};

type ToCardResult = {
  ok: boolean;
  spent_points: number;
  fee_percent: number;
  net_value: number;
  card: GrantedCard;
  balance: number;
};

type ToPointsResult = {
  ok: boolean;
  cards_burned: number;
  gross_value: number;
  bonus_percent: number;
  points: number;
  balance: number;
};

type Mode = "to-card" | "to-points";

export function ExchangeGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile, loading: authLoading, refresh } = useAuth();
  const { push } = useToast();
  const confirm = useConfirm();

  const { config, loading: configLoading, usingDefaults: warnedDefaults } = useGameConfig();
  const [stake, setStake] = useState<StakeValue>(EMPTY_STAKE);
  // which direction the panel is set to; the tabs below switch it
  const [mode, setMode] = useState<Mode>("to-card");
  const [pointsText, setPointsText] = useState("");
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [wallet, setWallet] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [granted, setGranted] = useState<GrantedCard | null>(null);
  const [burned, setBurned] = useState<ToPointsResult | null>(null);
  const [history, setHistory] = useState<{ created_at: string; detail: Record<string, unknown> }[]>([]);
  const operationKey = useRef<string | null>(null);

  useDeferredEffect(() => {
    if (!profile) {
      setWallet(null);
      return;
    }
    void supabase
      .from("tcg_wallets")
      .select("balance_points")
      .eq("user_id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        const balance = (data as { balance_points: number } | null)?.balance_points;
        setWallet(balance === undefined || balance === null ? null : Number(balance));
      });
  }, [profile]);

  const loadHistory = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from("tcg_game_rounds")
      .select("created_at,detail")
      .eq("game", "exchange")
      .order("created_at", { ascending: false })
      .limit(6);
    setHistory((data as typeof history | null) ?? []);
  }, [profile]);

  useDeferredEffect(() => void loadHistory(), [loadHistory]);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const feePercent = Number(config.exchange_to_card_fee || 8);
  const netForCard = Math.floor((points * (100 - feePercent)) / 100);
  const bonusPercent = Number(config.exchange_to_points_bonus || 5);
  const pointsFromCards = Math.max(1, Math.round(stake.cardValueRaw * (1 + bonusPercent / 100)));

  const canBuyCard =
    Boolean(profile) &&
    config.exchange_enabled &&
    !busy &&
    points >= config.min_points &&
    points <= config.max_value &&
    (wallet === null || points <= wallet);
  const canSellCards = Boolean(profile) && config.exchange_enabled && !busy && stake.cards > 0 && stake.vaultIds.length > 0;

  const buyCard = async () => {
    if (!canBuyCard) return;
    const confirmed = await confirm({
      title: th ? "แลกพอยต์เป็นการ์ด" : "Exchange points for a card",
      body: th
        ? `${fmt(points)} พอยต์ → การ์ดมูลค่าใกล้ ${fmt(netForCard)} (หักค่าธรรมเนียม ${feePercent}%)`
        : `${fmt(points)} points → a card worth about ${fmt(netForCard)} (${feePercent}% fee)`,
      details: [
        { label: th ? "พอยต์ที่ใช้" : "Points spent", from: fmt(points), to: "" },
        { label: th ? "มูลค่าสุทธิ" : "Net value", from: fmt(netForCard), to: "" },
        // CHANGED: the draw window is 0.5×–2× the net value, not a symmetric ±50%
        { label: th ? "การ์ดที่ได้" : "You receive", from: th ? "สุ่มในช่วง 0.5×–2× ของมูลค่าสุทธิ" : "Random card worth 0.5×–2× net value", to: "" },
      ],
      confirmText: th ? "แลกเลย" : "Exchange",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_points_to_cards", { p_points: points, p_idem: idem, p_min_tier: null });
    setBusy(false);
    if (error) {
      operationKey.current = null;
      const m = error.message;
      if (m.includes("INSUFFICIENT_POINTS")) push(th ? "พอยต์ไม่พอ" : "Not enough points", "error");
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานต่อวันแล้ว" : "Daily limit reached", "error");
      else if (m.includes("AGE_RESTRICTED")) push(th ? "ต้องยืนยันอายุ 18+ ก่อน" : "Confirm you are 18+ first", "error");
      else push(th ? "แลกไม่สำเร็จ กรุณาลองใหม่" : "The exchange failed", "error");
      return;
    }
    const payload = data as ToCardResult;
    operationKey.current = null;
    setGranted(payload.card);
    setBurned(null);
    setPointsText("");
    setStake(EMPTY_STAKE);
    if (typeof payload.balance === "number") setWallet(payload.balance);
    sfx.reveal(payload.card?.tier ?? "rare");
    void refresh();
    void loadHistory();
  };

  const sellCards = async () => {
    if (!canSellCards) return;
    const confirmed = await confirm({
      title: th ? "แลกการ์ดเป็นพอยต์" : "Exchange cards for points",
      body: th
        ? `การ์ด ${stake.cards} ใบ (มูลค่า ${fmt(stake.cardValueRaw)}) → ${fmt(pointsFromCards)} พอยต์`
        : `${stake.cards} cards (worth ${fmt(stake.cardValueRaw)}) → ${fmt(pointsFromCards)} points`,
      details: [
        { label: th ? "โบนัส" : "Bonus", from: `+${bonusPercent}%`, to: "" },
        { label: th ? "การ์ดจะถูกเผา" : "Cards are burned", from: th ? "ถาวร" : "permanent", to: "" },
      ],
      confirmText: th ? "แลกเลย" : "Exchange",
      tone: "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_cards_to_points", { p_vault_ids: stake.vaultIds, p_idem: idem });
    setBusy(false);
    if (error) {
      operationKey.current = null;
      const m = error.message;
      if (m.includes("ITEMS_NOT_ELIGIBLE")) push(th ? "การ์ดบางใบไม่พร้อมใช้งานแล้ว" : "Some cards are no longer eligible", "error");
      else if (m.includes("DAILY_LIMIT_REACHED")) push(th ? "ถึงเพดานต่อวันแล้ว" : "Daily limit reached", "error");
      else push(th ? "แลกไม่สำเร็จ กรุณาลองใหม่" : "The exchange failed", "error");
      return;
    }
    const payload = data as ToPointsResult;
    operationKey.current = null;
    setBurned(payload);
    setGranted(null);
    setStake(EMPTY_STAKE);
    // every card in the selection was burned; re-read the vault so they leave the grid
    setRefreshSignal((n) => n + 1);
    if (typeof payload.balance === "number") setWallet(payload.balance);
    sfx.coin();
    void refresh();
    void loadHistory();
  };

  if (authLoading || configLoading) {
    return (
      <div className="mx-auto w-full px-3 py-4 sm:px-4">
        <Skeleton className="h-9 w-52" />
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <Skeleton className="h-[30rem]" />
          <Skeleton className="h-[30rem]" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-auto w-full px-3 py-4 sm:px-4">
      <ConfigWarning show={warnedDefaults} th={th} />
      <div className="pointer-events-none absolute inset-0 table-grid opacity-40" aria-hidden />

      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/games"
            aria-label={th ? "กลับหน้าศูนย์รวมเกม" : "Back to games"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition hover:border-white/20 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-extrabold sm:text-2xl">
              {th ? "แลกการ์ด ↔ พอยต์" : "Card ↔ point exchange"}
            </h1>
            <p className="hidden truncate text-[11px] text-white/55 sm:block">
              {th ? "การ์ดขยะเป็นพอยต์ หรือพอยต์เป็นการ์ดใบใหม่" : "Bulk cards into points, or points into a new card"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {wallet !== null && (
            <span className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] tabular-nums text-white/55">
              {th ? "มี" : "have"} <span className="font-bold text-gold">{fmt(wallet)}</span>
            </span>
          )}
          <Badge className={config.exchange_enabled ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300" : "text-white/50"}>
            <span className={`h-1.5 w-1.5 rounded-full ${config.exchange_enabled ? "bg-emerald-400" : "bg-white/35"}`} />
            {config.exchange_enabled ? (th ? "เปิดใช้" : "LIVE") : th ? "ปิดชั่วคราว" : "PAUSED"}
          </Badge>
        </div>
      </div>

      {/* direction switch */}
      <div className="relative mt-4 grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-black/25 p-1">
        {(
          [
            { id: "to-points" as Mode, icon: Layers, label: th ? "การ์ด → พอยต์" : "Cards → points", hint: `+${bonusPercent}%` },
            { id: "to-card" as Mode, icon: Coins, label: th ? "พอยต์ → การ์ด" : "Points → cards", hint: `-${feePercent}%` },
          ]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={busy}
            onClick={() => {
              setMode(tab.id);
              setGranted(null);
              setBurned(null);
              operationKey.current = null;
            }}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
              mode === tab.id
                ? "bg-gradient-to-r from-violet/25 to-violet/10 text-white ring-1 ring-violet/40"
                : "text-white/55 hover:text-white/75"
            }`}
          >
            <tab.icon className="h-3.5 w-3.5" />
            {tab.label}
            <span
              className={`rounded px-1 text-[9px] font-bold ${
                tab.id === "to-points" ? "bg-emerald-400/15 text-emerald-300" : "bg-gold/15 text-gold"
              }`}
            >
              {tab.hint}
            </span>
          </button>
        ))}
      </div>

      <div className="relative mt-4 grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* ── input side ───────────────────────────────────────────────── */}
        <div className="lg:sticky lg:top-4 lg:self-start">
          {mode === "to-points" ? (
            <Card className="p-3">
              <StakeBuilder
                userId={profile?.id ?? null}
                config={config}
                maxCards={200}
                value={stake}
                onChange={setStake}
                disabled={busy}
                refreshSignal={refreshSignal}
                label={[th ? "มูลค่าการ์ดที่เลือก" : "Selected card value", ""]}
              />
              <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-400/20 bg-emerald-400/[0.05] px-2.5 py-2">
                <span className="flex items-center gap-1.5 text-[10px] text-emerald-200/60">
                  <Sparkles className="h-3 w-3" /> {th ? `โบนัส +${bonusPercent}%` : `+${bonusPercent}% bonus`}
                </span>
                <span className="flex items-baseline gap-1">
                  <span className="font-display text-lg font-extrabold tabular-nums text-emerald-300">{fmt(pointsFromCards)}</span>
                  <span className="text-[10px] text-white/55">{th ? "พอยต์" : "pts"}</span>
                </span>
              </div>
              <Button
                className="mt-2 w-full"
                variant="gold"
                size="lg"
                loading={busy}
                disabled={!canSellCards}
                onClick={() => void sellCards()}
              >
                <ArrowRight className="h-4 w-4" /> {th ? "แลกเป็นพอยต์" : "Exchange for points"}
              </Button>
            </Card>
          ) : (
            <Card className="p-3">
              {/* CHANGED (Round 49): BC-style amount control replaces the +chip row */}
              <StakeAmountInput
                label={th ? "พอยต์ที่จะใช้" : "Points to spend"}
                value={pointsText}
                onChange={setPointsText}
                disabled={busy}
                th={th}
                accent="#f5c24b"
                min={config.min_points}
                max={Math.min(wallet ?? config.max_value, config.max_value)}
              />
              <div className="mt-2 space-y-1 rounded-lg border border-white/[0.07] bg-black/25 px-2.5 py-2 text-[10px]">
                <div className="flex justify-between">
                  <span className="text-white/55">{th ? "ค่าธรรมเนียม" : "Fee"}</span>
                  <span className="tabular-nums text-white/60">{feePercent}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/55">{th ? "มูลค่าสุทธิ" : "Net value"}</span>
                  <span className="font-bold tabular-nums text-gold">{fmt(netForCard)}</span>
                </div>
              </div>
              <Button className="mt-2 w-full" variant="gold" size="lg" loading={busy} disabled={!canBuyCard} onClick={() => void buyCard()}>
                <ArrowRight className="h-4 w-4" /> {th ? "แลกเป็นการ์ด" : "Exchange for a card"}
              </Button>
              {!profile && (
                <Link
                  href="/login"
                  className="mt-2 flex h-10 items-center justify-center rounded-[10px] border border-white/12 text-xs font-semibold text-white/70 transition hover:bg-white/5"
                >
                  {th ? "เข้าสู่ระบบเพื่อแลก" : "Sign in to exchange"}
                </Link>
              )}
            </Card>
          )}
        </div>

        {/* ── result side ──────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4">
          <Card className="relative flex min-h-[20rem] flex-col items-center justify-center overflow-hidden p-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,#f472b61a,transparent_65%)]" aria-hidden />

            {!granted && !burned && (
              <div className="relative flex flex-col items-center text-center">
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-violet/20 blur-2xl" />
                  <span className="absolute inset-0 animate-ping rounded-3xl border border-violet/20" style={{ animationDuration: "3s" }} aria-hidden />
                  <div className="float-soft relative flex h-20 w-20 items-center justify-center rounded-2xl border border-violet/25 bg-[#0d1118] shadow-[0_16px_36px_-14px_rgba(124,92,255,0.55)]">
                    <ArrowLeftRight className="h-8 w-8 text-violet-200/80" />
                  </div>
                </div>
                <h2 className="mt-4 font-display text-base font-bold text-white/80">
                  {mode === "to-points"
                    ? th ? "เลือกการ์ดที่ไม่ใช้แล้ว" : "Pick the cards you do not need"
                    : th ? "ใส่จำนวนพอยต์ที่ต้องการแลก" : "Enter the points you want to spend"}
                </h2>
                <p className="mt-1.5 max-w-sm text-xs leading-5 text-white/55">
                  {mode === "to-points"
                    ? th
                      ? `การ์ดจะถูกแปลงเป็นพอยต์พร้อมโบนัส +${bonusPercent}% แล้วเอาไปเล่นเกมหรือเปิดซองได้`
                      : `Cards become points with a +${bonusPercent}% bonus, ready for packs or any game.`
                    : th
                      ? `ระบบจะสุ่มการ์ดจริงจากแคตตาล็อกในช่วงมูลค่าใกล้เคียง ${fmt(netForCard)} ให้คุณ`
                      : `You get a real catalog card drawn from a window around ${fmt(netForCard)}.`}
                </p>
                {/* CHANGED (Round 49): the live rates as chips, visible before committing */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[10px]">
                  {mode === "to-points" ? (
                    <>
                      <span className="rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-1 font-semibold text-emerald-300">
                        {th ? `โบนัส +${bonusPercent}%` : `+${bonusPercent}% bonus`}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-white/60">
                        {th ? "การ์ดถูกเผาถาวร" : "Cards burned for good"}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-white/60">
                        {th ? "พอยต์เข้าทันที" : "Points land instantly"}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="rounded-md border border-gold/25 bg-gold/10 px-2 py-1 font-semibold text-gold">
                        {th ? `ค่าธรรมเนียม ${feePercent}%` : `${feePercent}% fee`}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-white/60">
                        {th ? "การ์ดมูลค่า 0.5×–2× ของสุทธิ" : "Card worth 0.5×–2× of net"}
                      </span>
                      <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 tabular-nums text-white/60">
                        {th ? "สุทธิ" : "Net"} {fmt(netForCard)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            )}

            {burned && (
              <div className="relative flex flex-col items-center text-center">
                <div className="win-ring absolute left-1/2 top-8 h-40 w-40" aria-hidden />
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-gold/30 bg-gold/10">
                  <Coins className="h-7 w-7 text-gold" />
                </div>
                <div className="mt-4 font-display text-3xl font-black tabular-nums text-gold">
                  +{fmt(burned.points)}
                </div>
                <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-white/55">{th ? "พอยต์ที่ได้" : "points received"}</p>
                <p className="mt-2 text-xs text-white/55">
                  {th
                    ? `เผาการ์ด ${burned.cards_burned} ใบ (${fmt(burned.gross_value)}) + โบนัส ${burned.bonus_percent}%`
                    : `${burned.cards_burned} cards burned (${fmt(burned.gross_value)}) + ${burned.bonus_percent}% bonus`}
                </p>
                <div className="mt-4 flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setBurned(null)}>
                    <RefreshCw className="h-3.5 w-3.5" /> {th ? "แลกอีกครั้ง" : "Exchange again"}
                  </Button>
                  <Link
                    href="/packs"
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/12 px-3 text-xs font-semibold text-white/70 transition hover:bg-white/5"
                  >
                    {th ? "ไปเปิดซอง" : "Open packs"} <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}

            {granted && (
              <div className="relative flex flex-col items-center text-center">
                <span className="win-ring absolute left-1/2 top-16 h-40 w-40" aria-hidden />
                {Array.from({ length: 10 }).map((_, i) => (
                  <span
                    key={i}
                    className="spark absolute left-1/2 top-24 h-1.5 w-1.5"
                    style={{
                      ["--dx" as string]: `${Math.cos((i / 10) * Math.PI * 2) * 110}px`,
                      ["--dy" as string]: `${Math.sin((i / 10) * Math.PI * 2) * 110}px`,
                      animationDelay: `${i * 25}ms`,
                    }}
                  />
                ))}
                <div className="crash-rise relative w-36">
                  <div className="overflow-hidden rounded-xl border border-gold/30">
                    <CardImage
                      src={granted.image_small}
                      fallbackSrc={granted.image_large}
                      alt={granted.name}
                      className="rounded-none"
                      sizes="144px"
                    />
                    <span className="pointer-events-none absolute inset-0 reveal-sweep bg-gradient-to-r from-transparent via-white/45 to-transparent" />
                  </div>
                </div>
                <div className="mt-3">
                  <div className="font-display text-sm font-bold text-white">{granted.name}</div>
                  <div className="mt-1 inline-flex items-center gap-1 rounded-md chip-value px-2 py-0.5 text-[11px] font-bold tabular-nums">
                    {fmt(granted.buyback_points)} {th ? "พอยต์" : "pts"}
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setGranted(null)}>
                    <RefreshCw className="h-3.5 w-3.5" /> {th ? "แลกอีกครั้ง" : "Exchange again"}
                  </Button>
                  <Link
                    href="/account/vault"
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/12 px-3 text-xs font-semibold text-white/70 transition hover:bg-white/5"
                  >
                    {th ? "ดูในคลัง" : "Open vault"} <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">
                {th ? "ประวัติการแลกล่าสุด" : "Recent exchanges"}
              </span>
              <span className="text-[10px] text-white/55">{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="mt-3 text-center text-[11px] text-white/55">{th ? "ยังไม่มีประวัติ" : "No exchanges yet"}</p>
            ) : (
              <div className="mt-2 space-y-1">
                {history.map((row, index) => {
                  const incoming = typeof row.detail?.card === "object" && row.detail?.card !== null;
                  const pts = Number(row.detail?.points ?? row.detail?.spent_points ?? 0);
                  const name = incoming ? String((row.detail.card as GrantedCard).name) : `${row.detail?.cards_burned ?? 0} ${th ? "ใบ" : "cards"}`;
                  return (
                    <div
                      key={`${row.created_at}-${index}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-1.5 text-[10px]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${incoming ? "bg-violet-300" : "bg-gold"}`} />
                        <span className="truncate text-white/50">{name}</span>
                      </span>
                      <span className={`shrink-0 font-bold tabular-nums ${incoming ? "text-white/55" : "text-emerald-300"}`}>
                        {incoming ? `-${fmt(pts)}` : `+${fmt(pts)}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <p className="flex items-center gap-1.5 text-[10px] leading-4 text-white/55">
            <ShieldQuestion className="h-3 w-3 shrink-0" />
            {th
              ? `การแลกมีค่าธรรมเนียม ${feePercent}% (พอยต์→การ์ด) เพื่อไม่ให้วนแลกกลับไปกลับมาเพื่อกำไร · 18+`
              : `${feePercent}% fee on points→card exists so the loop cannot be farmed. · 18+`}
          </p>
        </div>
      </div>
    </div>
  );
}
