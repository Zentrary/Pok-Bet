"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Hand, Plus, Sparkles } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobileBarButton, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { HandBadge, PlayingCard } from "@/components/playing-card";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import {
  POKDENG_STAKE_UNIT,
  pokDengDealerDraws,
  pokDengHand,
  pokDengValue,
  settlePokDeng,
  type PokDengEconomy,
  type PokDengHandKey,
  type PokDengResult,
} from "@/lib/pokdeng";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { fmt, uid } from "@/lib/utils";

type Phase = "betting" | "player" | "revealing" | "done";

type HandView = {
  player: number[];
  dealer: number[];
  dealerUp: number | null;
  playerValue: number | null;
  dealerValue: number | null;
  playerMultiplier: number;
  dealerMultiplier: number;
};

type PokDengPayload = {
  round_id?: string;
  status?: string;
  stake_value?: number;
  payout_value?: number;
  result?: PokDengResult;
  payout_points?: number;
  balance?: number;
  progress?: {
    player?: number[];
    dealer?: number[];
    dealer_up?: number;
    player_value?: number;
    dealer_value?: number;
    player_multiplier?: number;
    dealer_multiplier?: number;
    result?: PokDengResult;
  };
};

const EMPTY_HAND: HandView = {
  player: [],
  dealer: [],
  dealerUp: null,
  playerValue: null,
  dealerValue: null,
  playerMultiplier: 1,
  dealerMultiplier: 1,
};

const HAND_LABELS: Record<PokDengHandKey, [string, string]> = {
  normal: ["ไพ่ธรรมดา", "High card"],
  pok: ["ป็อก", "Pok"],
  pair: ["คู่", "Pair"],
  deng: ["เด้ง", "Deng"],
  straight: ["สเตรท", "Straight"],
  flush: ["ฟลัช", "Flush"],
  pictures: ["ไพ่รูป 3 ใบ", "Three pictures"],
  straightFlush: ["สเตรทฟลัช", "Straight flush"],
  trips: ["ตอง", "Three of a kind"],
};

function shuffledDeck() {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function PokDengGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("pokdeng", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [phase, setPhase] = useState<Phase>("betting");
  const [busy, setBusy] = useState(false);
  const [hand, setHand] = useState<HandView>(EMPTY_HAND);
  const [stake, setStake] = useState(0);
  const [result, setResult] = useState<PokDengResult | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const operationKey = useRef<string | null>(null);
  const roundId = useRef<string | null>(null);
  const demoDeck = useRef<{ deck: number[]; pos: number }>({ deck: [], pos: 4 });

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const balance = demo ? demoWallet.balance : wallet;
  const minStake = config.pokdeng_min_stake;
  const maxStake = config.pokdeng_max_stake;
  const stakeUnit = minStake >= POKDENG_STAKE_UNIT && minStake % POKDENG_STAKE_UNIT === 0 ? POKDENG_STAKE_UNIT : 1;
  const economy = useMemo<PokDengEconomy>(() => ({
    winProfitPercent: config.pokdeng_win_profit_percent,
    dealerDrawMax: config.pokdeng_dealer_draw_max,
    multipliers: {
      normal: 1,
      pok: config.pokdeng_pok_multiplier,
      pair: config.pokdeng_pair_multiplier,
      deng: config.pokdeng_deng_multiplier,
      straight: config.pokdeng_straight_multiplier,
      flush: config.pokdeng_flush_multiplier,
      pictures: config.pokdeng_pictures_multiplier,
      straightFlush: config.pokdeng_straight_flush_multiplier,
      trips: config.pokdeng_trips_multiplier,
    },
  }), [
    config.pokdeng_win_profit_percent, config.pokdeng_dealer_draw_max,
    config.pokdeng_pok_multiplier, config.pokdeng_pair_multiplier,
    config.pokdeng_deng_multiplier, config.pokdeng_straight_multiplier,
    config.pokdeng_flush_multiplier, config.pokdeng_pictures_multiplier,
    config.pokdeng_straight_flush_multiplier, config.pokdeng_trips_multiplier,
  ]);
  const mult = economy.multipliers;
  const validStake =
    points >= minStake &&
    points <= maxStake &&
    points % stakeUnit === 0 &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));
  const canDeal = config.pokdeng_enabled && !configLoading && !busy && phase === "betting" && validStake;

  const handName = (key: PokDengHandKey) => (th ? HAND_LABELS[key][0] : HAND_LABELS[key][1]);

  const settleBanner = (settledResult: PokDengResult, payout: number, stakeValue: number) => {
    const net = payout - stakeValue;
    const text =
      settledResult === "win"
        ? th
          ? "ชนะ!"
          : "You win!"
        : settledResult === "push"
          ? th
            ? "เสมอ"
            : "Push"
          : th
            ? "ดีลเลอร์ชนะ"
            : "Dealer wins";
    setBanner({
      won: settledResult === "win",
      text,
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    if (settledResult === "win") sfx.win(net >= stakeValue * 3);
    else if (settledResult === "push") sfx.push();
    else sfx.lose();
  };

  const recordDemo = (stakeValue: number, payout: number, detail: object) => {
    setDemoRounds((rows) =>
      [
        {
          created_at: new Date().toISOString(),
          won: payout > stakeValue,
          stake_value: stakeValue,
          payout_value: payout,
          detail,
        } as RoundRow,
        ...rows,
      ].slice(0, 8),
    );
  };

  const revealHands = async (player: number[], dealer: number[]) => {
    const playerHand = pokDengHand(player, mult);
    const dealerHand = pokDengHand(dealer, mult);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Even with reduced motion, leave room for each short card sound to finish.
    const cardPause = reducedMotion ? 150 : 520;
    const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    setResult(null);
    setBanner(null);
    setPhase("revealing");
    setHand({
      player,
      dealer: dealer.slice(0, 1),
      dealerUp: dealer[0] ?? null,
      playerValue: playerHand.value,
      dealerValue: null,
      playerMultiplier: playerHand.multiplier,
      dealerMultiplier: 1,
    });
    sfx.card();

    // Reveal the dealer one card at a time, even when settlement already came back from the server.
    for (let index = 1; index < dealer.length; index++) {
      await wait(cardPause);
      setHand((current) => ({
        ...current,
        dealer: dealer.slice(0, index + 1),
        dealerValue: index === dealer.length - 1 ? dealerHand.value : null,
        dealerMultiplier: index === dealer.length - 1 ? dealerHand.multiplier : 1,
      }));
      sfx.card();
    }
    await wait(reducedMotion ? 150 : 220);
  };

  const applySettled = async (payload: PokDengPayload, stakeValue: number) => {
    const progress = payload.progress ?? {};
    const player = (progress.player ?? []).map(Number);
    const dealer = (progress.dealer ?? []).map(Number);
    await revealHands(player, dealer);
    setPhase("done");
    const settledResult = (payload.result ?? progress.result ?? "lose") as PokDengResult;
    setResult(settledResult);
    const payout = Number(payload.payout_points ?? payload.payout_value ?? 0);
    settleBanner(settledResult, payout, stakeValue);
    if (typeof payload.balance === "number") setWallet(payload.balance);
    return { settledResult, payout, player, dealer };
  };

  const startDeal = async (stakeValue: number) => {
    if (busy || operationKey.current || !config.pokdeng_enabled || configLoading) return;
    const valid =
      stakeValue >= minStake &&
      stakeValue <= maxStake &&
      stakeValue % stakeUnit === 0 &&
      (demo ? stakeValue <= demoWallet.balance : Boolean(profile) && (wallet === null || stakeValue <= wallet));
    if (!valid) return;
    const idem = uid();
    operationKey.current = idem;
    setBusy(true);
    setBanner(null);
    setResult(null);
    setHand(EMPTY_HAND);
    setStake(stakeValue);
    setPointsText(String(stakeValue));

    if (demo) {
      demoWallet.spend(stakeValue);
      const deck = shuffledDeck();
      const player = [deck[0], deck[2]];
      const dealer = [deck[1], deck[3]];
      demoDeck.current = { deck, pos: 4 };
      const pv = pokDengValue(player);
      const dv = pokDengValue(dealer);
      if (pv >= 8 || dv >= 8) {
        const settled = settlePokDeng(player, dealer, stakeValue, economy);
        await revealHands(player, dealer);
        if (settled.payout > 0) demoWallet.gain(settled.payout);
        setPhase("done");
        setResult(settled.result);
        settleBanner(settled.result, settled.payout, stakeValue);
        recordDemo(stakeValue, settled.payout, {
          player,
          dealer,
          player_value: settled.player.value,
          dealer_value: settled.dealer.value,
          player_multiplier: settled.player.multiplier,
          result: settled.result,
        });
      } else {
        setHand({ player, dealer: [dealer[0]], dealerUp: dealer[0], playerValue: pv, dealerValue: null, playerMultiplier: pokDengHand(player, mult).multiplier, dealerMultiplier: 1 });
        sfx.card();
        setPhase("player");
      }
      setBusy(false);
      operationKey.current = null;
      return;
    }

    const { data, error } = await supabase.rpc("tcg_pokdeng_deal", {
      p_points: stakeValue,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setBusy(false);
      operationKey.current = null;
      setStake(0);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const payload = data as PokDengPayload;
    roundId.current = payload.round_id ?? null;
    if (payload.result) {
      await applySettled(payload, stakeValue);
      void reloadHistory();
    } else {
      const player = (payload.progress?.player ?? []).map(Number);
      const dealerUp = Number(payload.progress?.dealer_up ?? 0);
      setHand({
        player,
        dealer: [dealerUp],
        dealerUp,
        playerValue: Number(payload.progress?.player_value ?? pokDengValue(player)),
        dealerValue: null,
        playerMultiplier: pokDengHand(player, mult).multiplier,
        dealerMultiplier: 1,
      });
      sfx.card();
      setPhase("player");
      if (typeof payload.balance === "number") setWallet(payload.balance);
    }
    setBusy(false);
    operationKey.current = null;
  };

  const deal = () => {
    if (phase !== "betting") return;
    void startDeal(points);
  };

  const rematch = () => {
    const nextStake = stake > 0 ? stake : points;
    setPhase("betting");
    setHand(EMPTY_HAND);
    setResult(null);
    setBanner(null);
    roundId.current = null;
    operationKey.current = null;
    void startDeal(nextStake);
  };

  const act = async (action: "draw" | "stand") => {
    if (busy || phase !== "player") return;
    setBusy(true);

    if (demo) {
      const deck = demoDeck.current.deck;
      let pos = demoDeck.current.pos;
      const player = [...hand.player];
      // The dealer's two committed cards are deck[1] and deck[3].
      const dealer = [deck[1], deck[3]];
      if (action === "draw") player.push(deck[pos++]);
      if (pokDengDealerDraws(dealer, economy.dealerDrawMax)) dealer.push(deck[pos++]);
      demoDeck.current.pos = pos;
      const settled = settlePokDeng(player, dealer, stake, economy);
      await revealHands(player, dealer);
      if (settled.payout > 0) demoWallet.gain(settled.payout);
      setPhase("done");
      setResult(settled.result);
      settleBanner(settled.result, settled.payout, stake);
      recordDemo(stake, settled.payout, {
        player,
        dealer,
        player_value: settled.player.value,
        dealer_value: settled.dealer.value,
        player_multiplier: settled.player.multiplier,
        result: settled.result,
      });
      setBusy(false);
      return;
    }

    if (!roundId.current) {
      setBusy(false);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_pokdeng_action", {
      p_round_id: roundId.current,
      p_action: action,
    });
    if (error) {
      setBusy(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    await applySettled(data as PokDengPayload, stake);
    setBusy(false);
    void reloadHistory();
  };

  const reset = () => {
    setPhase("betting");
    setHand(EMPTY_HAND);
    setResult(null);
    setBanner(null);
    setStake(0);
    roundId.current = null;
    operationKey.current = null;
  };

  const history = demo ? demoRounds : realHistory;
  const playerKey = useMemo(() => (hand.player.length ? pokDengHand(hand.player, mult).key : null), [hand.player, mult]);
  const dealerKey = useMemo(
    () => (hand.dealer.length >= 2 && hand.dealerValue !== null ? pokDengHand(hand.dealer, mult).key : null),
    [hand.dealer, hand.dealerValue, mult],
  );

  return (
    <ArcadeLayout
      title={th ? "ป๊อกเด้ง" : "Pok Deng"}
      sub={th ? "ไพ่ 2 ใบ · จั่วเพิ่มได้ 1 ใบ · ป็อก 8/9 และไพ่พิเศษคูณกำไร" : "Two cards · optional third · Pok 8/9 and specials multiply winnings"}
      stage={
        <div className="relative flex min-h-[32rem] flex-col items-center justify-center gap-4 overflow-hidden px-4 py-8 sm:px-8">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 25%, #10b98114, transparent 55%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          {/* Dealer */}
          <div className="flex flex-col items-center gap-2">
            <HandBadge
              label={th ? "ดีลเลอร์" : "Dealer"}
              value={hand.dealerValue}
              multiplier={hand.dealerValue === null ? undefined : hand.dealerMultiplier}
              tone="red"
              winner={result === "lose"}
              th={th}
            />
            <div className="flex min-h-[5.4rem] items-center justify-center -space-x-3 sm:min-h-28 sm:space-x-2">
              {hand.dealer.length === 0 ? (
                <PlayingCard faceDown />
              ) : (
                hand.dealer.map((code, index) => (
                  <PlayingCard
                    key={`d-${code}-${index}`}
                    code={code}
                    faceDown={phase === "player" && index === 1}
                    delay={index * 155}
                    highlight={result === "lose"}
                  />
                ))
              )}
            </div>
            {dealerKey && phase === "done" && (
              <span className="text-[11px] font-semibold text-white/50">{handName(dealerKey)}</span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/30">
            <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
            {th ? "9 แต้มสูงสุด · เสมอคืนเงิน" : "9 is highest · ties push"}
          </div>

          {/* Player */}
          <div className="flex flex-col items-center gap-2">
            <div className="flex min-h-[5.4rem] items-center justify-center -space-x-3 sm:min-h-28 sm:space-x-2">
              {hand.player.length === 0 ? (
                <div className="flex h-[5.4rem] w-[3.15rem] items-center justify-center rounded-xl border border-dashed border-white/15 text-2xl text-white/20 sm:h-28 sm:w-[4.4rem]">
                  🂠
                </div>
              ) : (
                hand.player.map((code, index) => (
                  <PlayingCard
                    key={`p-${code}-${index}`}
                    code={code}
                    delay={index * 155 + 110}
                    highlight={result === "win"}
                  />
                ))
              )}
            </div>
            <HandBadge
              label={th ? "คุณ" : "You"}
              value={hand.playerValue}
              multiplier={hand.playerValue === null ? undefined : hand.playerMultiplier}
              tone="blue"
              winner={result === "win"}
              th={th}
            />
            {playerKey && hand.playerValue !== null && (
              <span className="text-[11px] font-semibold text-emerald-200/80">{handName(playerKey)}</span>
            )}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />

            {phase === "betting" && (
              <StakeAmountInput
                value={pointsText}
                onChange={setPointsText}
                disabled={busy}
                th={th}
                accent="#10b981"
                min={minStake}
                max={Math.min(maxStake, demo ? demoWallet.balance : wallet ?? maxStake)}
                presets={[25, 50, 100, 250, 500, 1000]}
                label={th ? "เดิมพัน (พอยต์)" : "Stake (points)"}
              />
            )}

            {phase === "player" && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="gold" size="lg" onClick={() => act("draw")} loading={busy}>
                  <Plus className="h-4 w-4" /> {th ? "จั่วไพ่" : "Draw"}
                </Button>
                <Button variant="ghost" size="lg" onClick={() => act("stand")} disabled={busy}>
                  <Hand className="h-4 w-4" /> {th ? "หงายไพ่" : "Stand"}
                </Button>
              </div>
            )}

            {phase === "done" && (
              <div className="grid gap-2">
                <Button variant="gold" size="lg" onClick={rematch}>
                  {th ? `เล่นอีกครั้ง · ${fmt(stake)}` : `Play again · ${fmt(stake)}`}
                </Button>
                <Button variant="ghost" size="sm" onClick={reset}>
                  {th ? "เปลี่ยนเดิมพัน" : "Change stake"}
                </Button>
              </div>
            )}

            {phase === "betting" && (
              <Button variant="gold" size="lg" onClick={deal} loading={busy} disabled={!canDeal}>
                {th ? "แจกไพ่" : "Deal"}
              </Button>
            )}

            {phase === "betting" && points % stakeUnit !== 0 && points > 0 && (
              <p className="text-center text-[11px] text-amber-300/80">
                {th ? `เดิมพันต้องเป็นหน่วยละ ${stakeUnit} พอยต์` : `Stake in multiples of ${stakeUnit} points`}
              </p>
            )}
            {!demo && !profile && phase === "betting" && (
              <p className="text-center text-xs text-white/45">
                <Link href="/login" className="font-semibold text-gold hover:underline">
                  {th ? "เข้าสู่ระบบ" : "Sign in"}
                </Link>{" "}
                {th ? "เพื่อเล่นด้วยพอยต์จริง" : "to play with real points"}
              </p>
            )}

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "กติกาและอัตราจ่าย" : "Rules & paytable"}
              </div>
              <div className="space-y-1 text-[10px] text-white/55">
                <div className="flex justify-between gap-2"><span>{th ? "ชนะธรรมดา" : "Normal win"}</span><span className="font-mono text-white">{(economy.winProfitPercent / 100).toFixed(2)} : 1</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "ป็อก 8/9 · คู่ · เด้ง (ดอกเดียวกัน)" : "Pok 8/9 · pair · deng"}</span><span className="font-mono text-white">×{mult.pok}/{mult.pair}/{mult.deng}</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "สเตรท · ฟลัช · ไพ่รูป 3 ใบ" : "Straight · flush · 3 pictures"}</span><span className="font-mono text-white">×{mult.straight}/{mult.flush}/{mult.pictures}</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "สเตรทฟลัช" : "Straight flush"}</span><span className="font-mono text-white">×{mult.straightFlush}</span></div>
                <div className="flex justify-between gap-2"><span>{th ? "ตอง (เหมือนกัน 3 ใบ)" : "Three of a kind"}</span><span className="font-mono text-white">×{mult.trips}</span></div>
              </div>
              <p className="mt-2 text-[9px] leading-relaxed text-white/35">
                {th
                  ? `ตัวคูณคูณกับกำไร ${(economy.winProfitPercent / 100).toFixed(2)} เท่า · ดีลเลอร์จั่ว 0–${economy.dealerDrawMax} · ป็อกไม่จั่ว · เสมอคืนเงิน · เดิมพันหน่วยละ ${stakeUnit}`
                  : `Multipliers apply to the ${(economy.winProfitPercent / 100).toFixed(2)}× win profit · dealer draws 0–${economy.dealerDrawMax} · naturals stand · ties push · ${stakeUnit}-point stake units.`}
              </p>
            </div>
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row) => {
              const d = row.detail as { player_value?: number; dealer_value?: number; result?: string } | null;
              const net = Number(row.payout_value) - Number(row.stake_value);
              return `${d?.player_value ?? "–"} : ${d?.dealer_value ?? "–"} · ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))}`;
            }}
          />
        </>
      }
      mobileBar={
        <MobilePlayBar
          result={banner}
          label={th ? "เดิมพัน" : "Stake"}
          value={fmt(phase === "done" ? stake : points)}
          actionLabel={
            phase === "betting"
              ? th ? "แจกไพ่" : "Deal"
              : phase === "player"
                ? th ? "จั่วไพ่" : "Draw"
                : phase === "revealing"
                  ? th ? "กำลังเปิดไพ่…" : "Revealing…"
                  : th ? "เล่นอีกครั้ง" : "Play again"
          }
          onAction={phase === "betting" ? deal : phase === "player" ? () => void act("draw") : phase === "done" ? rematch : () => {}}
          disabled={phase === "betting" ? !canDeal : busy || phase === "revealing"}
          loading={busy}
          secondary={
            phase === "player" ? (
              <MobileBarButton label={th ? "หงายไพ่" : "Stand"} onClick={() => void act("stand")} disabled={busy}>
                {th ? "หงายไพ่" : "Stand"}
              </MobileBarButton>
            ) : phase === "done" ? (
              <MobileBarButton label={th ? "เปลี่ยนเดิมพัน" : "Change stake"} onClick={reset}>
                {th ? "เปลี่ยนเดิมพัน" : "Change"}
              </MobileBarButton>
            ) : null
          }
        />
      }
    />
  );
}
