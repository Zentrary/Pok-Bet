"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobileBarButton, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { PlayingCard } from "@/components/playing-card";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";
import {
  drawVideoPoker,
  settleVideoPoker,
  videoPokerHand,
  type VideoPokerHandKey,
  type VideoPokerPaytable,
} from "@/lib/videopoker";

type Phase = "betting" | "dealt" | "done";

type VideoPokerPayload = {
  round_id?: string;
  status?: string;
  result?: VideoPokerHandKey;
  payout_points?: number;
  balance?: number;
  progress?: {
    hand?: number[];
    hand_key?: VideoPokerHandKey;
    multiplier?: number;
    holds?: number[];
  };
};

const HAND_LABELS: Record<VideoPokerHandKey, [string, string]> = {
  royal: ["รอยัลฟลัช", "Royal flush"],
  straightFlush: ["สเตรทฟลัช", "Straight flush"],
  quads: ["โฟร์การ์ด", "Four of a kind"],
  fullHouse: ["ฟูลเฮาส์", "Full house"],
  flush: ["ฟลัช", "Flush"],
  straight: ["สเตรท", "Straight"],
  trips: ["ตอง", "Three of a kind"],
  twoPair: ["ทูแพร์", "Two pair"],
  jacks: ["แจ็กพอตขึ้นไป", "Jacks or better"],
  none: ["ไม่ได้รางวัล", "No win"],
};

function shuffledDeck() {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function VideoPokerGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("videopoker", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [phase, setPhase] = useState<Phase>("betting");
  const [busy, setBusy] = useState(false);
  const [hand, setHand] = useState<number[]>([]);
  const [holds, setHolds] = useState<boolean[]>([false, false, false, false, false]);
  const [stake, setStake] = useState(0);
  const [resultKey, setResultKey] = useState<VideoPokerHandKey | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const operationKey = useRef<string | null>(null);
  const roundId = useRef<string | null>(null);
  const demoDeck = useRef<number[]>([]);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const balance = demo ? demoWallet.balance : wallet;
  const maxStake = config.videopoker_max_stake;
  const minStake = config.videopoker_min_stake;
  const paytable = useMemo<VideoPokerPaytable>(() => ({
    royal: config.videopoker_royal_payout,
    straightFlush: config.videopoker_straight_flush_payout,
    quads: config.videopoker_quads_payout,
    fullHouse: config.videopoker_full_house_payout,
    flush: config.videopoker_flush_payout,
    straight: config.videopoker_straight_payout,
    trips: config.videopoker_trips_payout,
    twoPair: config.videopoker_two_pair_payout,
    jacks: config.videopoker_jacks_payout,
    none: 0,
  }), [
    config.videopoker_royal_payout, config.videopoker_straight_flush_payout,
    config.videopoker_quads_payout, config.videopoker_full_house_payout,
    config.videopoker_flush_payout, config.videopoker_straight_payout,
    config.videopoker_trips_payout, config.videopoker_two_pair_payout,
    config.videopoker_jacks_payout,
  ]);
  const validStake =
    points >= minStake &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));
  const canDeal = config.videopoker_enabled && !configLoading && !busy && phase === "betting" && validStake;
  const currentHand = useMemo(() => (hand.length === 5 ? videoPokerHand(hand, paytable) : null), [hand, paytable]);

  const handName = (key: VideoPokerHandKey) => (th ? HAND_LABELS[key][0] : HAND_LABELS[key][1]);

  const showResult = (key: VideoPokerHandKey, payout: number, stakeValue: number, soundDelay = 0) => {
    const net = payout - stakeValue;
    setResultKey(key);
    setBanner({
      won: payout >= stakeValue && payout > 0,
      text: handName(key),
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    if (payout > stakeValue) sfx.win(payout >= stakeValue * 10, soundDelay);
    else if (payout === stakeValue) sfx.push(soundDelay);
    else sfx.lose(soundDelay);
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

  const deal = async (stakeValue = points) => {
    const stakeValid = stakeValue >= minStake && stakeValue <= maxStake && (demo ? stakeValue <= demoWallet.balance : Boolean(profile) && (wallet === null || stakeValue <= wallet));
    if (!config.videopoker_enabled || configLoading || busy || phase === "dealt" || !stakeValid || operationKey.current) return;
    const idem = uid();
    operationKey.current = idem;
    setBusy(true);
    setBanner(null);
    setResultKey(null);
    setHolds([false, false, false, false, false]);
    setStake(stakeValue);

    if (demo) {
      demoWallet.spend(stakeValue);
      const deck = shuffledDeck();
      demoDeck.current = deck;
      setHand(deck.slice(0, 5));
      sfx.card();
      setPhase("dealt");
      setBusy(false);
      operationKey.current = null;
      return;
    }

    const { data, error } = await supabase.rpc("tcg_videopoker_start", {
      p_points: stakeValue,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      operationKey.current = null;
      setStake(0);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const payload = data as VideoPokerPayload;
    roundId.current = payload.round_id ?? null;
    setHand((payload.progress?.hand ?? []).map(Number));
    sfx.card();
    setPhase("dealt");
    if (typeof payload.balance === "number") setWallet(payload.balance);
    operationKey.current = null;
  };

  const toggleHold = (index: number) => {
    if (phase !== "dealt" || busy) return;
    sfx.click();
    setHolds((prev) => prev.map((held, i) => (i === index ? !held : held)));
  };

  const draw = async () => {
    if (busy || phase !== "dealt") return;
    setBusy(true);
    const heldIndexes = holds.map((held, index) => (held ? index : -1)).filter((index) => index >= 0);
    const drawsCards = heldIndexes.length < hand.length;
    // The result follows the deal sound; holding all cards has no deal sound.
    const soundDelay = drawsCards ? 0.15 : 0;

    if (demo) {
      const { hand: finalHand } = drawVideoPoker(demoDeck.current, hand, heldIndexes);
      const settled = settleVideoPoker(finalHand, stake, paytable);
      if (settled.payout > 0) demoWallet.gain(settled.payout);
      setHand(finalHand);
      setPhase("done");
      if (drawsCards) sfx.card();
      showResult(settled.hand.key, settled.payout, stake, soundDelay);
      recordDemo(stake, settled.payout, {
        hand: finalHand,
        hand_key: settled.hand.key,
        multiplier: settled.hand.multiplier,
        holds: heldIndexes,
      });
      setBusy(false);
      return;
    }

    if (!roundId.current) {
      setBusy(false);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_videopoker_draw", {
      p_round_id: roundId.current,
      p_holds: heldIndexes,
    });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const payload = data as VideoPokerPayload;
    const finalHand = (payload.progress?.hand ?? []).map(Number);
    const key = (payload.result ?? payload.progress?.hand_key ?? "none") as VideoPokerHandKey;
    const payout = Number(payload.payout_points ?? 0);
    setHand(finalHand);
    setPhase("done");
    if (drawsCards) sfx.card();
    showResult(key, payout, stake, soundDelay);
    if (typeof payload.balance === "number") setWallet(payload.balance);
    void reloadHistory();
  };

  const rematch = () => {
    const nextStake = stake > 0 ? stake : points;
    setPhase("betting");
    setHand([]);
    setHolds([false, false, false, false, false]);
    setResultKey(null);
    setBanner(null);
    roundId.current = null;
    operationKey.current = null;
    void deal(nextStake);
  };

  const reset = () => {
    setPhase("betting");
    setHand([]);
    setHolds([false, false, false, false, false]);
    setResultKey(null);
    setBanner(null);
    setStake(0);
    roundId.current = null;
    operationKey.current = null;
  };

  const history = demo ? demoRounds : realHistory;

  return (
    <ArcadeLayout
      title={th ? "วิดีโอโป๊กเกอร์" : "Video Poker"}
      sub={th ? "แจ็กพอตขึ้นไป · เลือกไพ่ที่ต้องการเก็บ แล้วจั่วใหม่ 1 ครั้ง" : "Jacks or Better · hold any cards, draw once"}
      stage={
        <div className="relative flex min-h-[32rem] flex-col items-center justify-center gap-6 overflow-hidden px-3 py-8 sm:px-8">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 20%, #a78bfa14, transparent 58%)" }} />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
            {phase === "dealt"
              ? th
                ? "แตะไพ่เพื่อเก็บ · ไพ่ที่ไม่เก็บจะถูกเปลี่ยน"
                : "Tap cards to hold · unheld cards are replaced"
              : th
                ? "ไพ่ 5 ใบ · จั่วใหม่ได้ 1 ครั้ง"
                : "Five cards · one draw"}
          </div>

          <div className="flex items-start justify-center gap-1 sm:gap-2">
            {hand.length === 0
              ? Array.from({ length: 5 }, (_, index) => (
                  <PlayingCard key={index} faceDown className="h-[4.6rem] w-[2.7rem] sm:h-28 sm:w-[4.4rem]" />
                ))
              : hand.map((code, index) => {
                  const held = holds[index];
                  return (
                    <div key={`${code}-${index}`} className="flex flex-col items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleHold(index)}
                        disabled={phase !== "dealt" || busy}
                        aria-pressed={held}
                        aria-label={`${th ? "ไพ่" : "Card"} ${index + 1}${held ? (th ? " เก็บ" : " held") : ""}`}
                        className={cn(
                          "rounded-xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-gold",
                          phase === "dealt" && !busy && "hover:-translate-y-1",
                          held && "-translate-y-1.5",
                        )}
                      >
                        <PlayingCard
                          code={code}
                          delay={index * 125}
                          highlight={phase === "done" && resultKey !== null && resultKey !== "none"}
                          className="h-[4.6rem] w-[2.7rem] sm:h-28 sm:w-[4.4rem]"
                        />
                      </button>
                      <span
                        className={cn(
                          "flex h-6 min-w-[3rem] items-center justify-center rounded-full border px-2 text-[9px] font-black uppercase tracking-wider transition",
                          held
                            ? "border-gold bg-gold/20 text-gold"
                            : "border-white/10 bg-black/30 text-white/35",
                        )}
                      >
                        {held ? (
                          <>
                            <Check className="mr-0.5 h-3 w-3" /> {th ? "เก็บ" : "Hold"}
                          </>
                        ) : (
                          th ? "ไม่เก็บ" : "Discard"
                        )}
                      </span>
                    </div>
                  );
                })}
          </div>

          {phase === "dealt" && currentHand && (
            <div className="text-sm font-semibold text-white/60">
              {th ? "ไพ่ตอนนี้:" : "Current hand:"} <span className="text-white">{handName(currentHand.key)}</span>
              {currentHand.multiplier > 0 && <span className="ml-1.5 font-mono text-gold">×{currentHand.multiplier}</span>}
            </div>
          )}
          {phase === "done" && resultKey && (
            <div className="text-sm font-semibold text-white/60">
              {th ? "ผลสุดท้าย:" : "Final hand:"} <span className="text-white">{handName(resultKey)}</span>
            </div>
          )}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />

            {phase === "betting" && (
              <>
                <StakeAmountInput
                  value={pointsText}
                  onChange={setPointsText}
                  disabled={busy}
                  th={th}
                  accent="#a78bfa"
                  min={minStake}
                  max={Math.min(maxStake, demo ? demoWallet.balance : wallet ?? maxStake)}
                  presets={[25, 50, 100, 250, 500, 1000]}
                  label={th ? "เดิมพัน (พอยต์)" : "Stake (points)"}
                />
                <Button variant="gold" size="lg" onClick={() => void deal()} loading={busy} disabled={!canDeal}>
                  {th ? "แจกไพ่" : "Deal"}
                </Button>
                {!demo && !profile && (
                  <p className="text-center text-xs text-white/45">
                    <Link href="/login" className="font-semibold text-gold hover:underline">
                      {th ? "เข้าสู่ระบบ" : "Sign in"}
                    </Link>{" "}
                    {th ? "เพื่อเล่นด้วยพอยต์จริง" : "to play with real points"}
                  </p>
                )}
              </>
            )}

            {phase === "dealt" && (
              <>
                <Button variant="gold" size="lg" onClick={draw} loading={busy}>
                  <RotateCcw className="h-4 w-4" /> {th ? "จั่วไพ่ที่เลือก" : "Draw cards"}
                </Button>
                <p className="text-center text-[11px] text-white/40">
                  {th
                    ? `เก็บ ${holds.filter(Boolean).length} ใบ · เปลี่ยน ${5 - holds.filter(Boolean).length} ใบ`
                    : `${holds.filter(Boolean).length} held · ${5 - holds.filter(Boolean).length} to draw`}
                </p>
              </>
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

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "ตารางจ่าย" : "Paytable"}
              </div>
              <div className="space-y-0.5">
                {(Object.keys(paytable) as VideoPokerHandKey[]).filter((key) => key !== "none").map((key) => (
                  <div
                    key={key}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[10px] transition",
                      resultKey === key && phase === "done"
                        ? "bg-gold/15 font-bold text-gold"
                        : "text-white/55",
                    )}
                  >
                    <span>{handName(key)}</span>
                    <span className="font-mono text-white">{paytable[key] > 0 ? `${paytable[key]}×` : "—"}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[9px] leading-relaxed text-white/35">
                {th
                  ? "ตัวคูณคือยอดคืนรวมเดิมพัน · เก็บไพ่ได้ทุกใบหรือไม่เก็บเลยก็ได้"
                  : "Multipliers are total returns including stake · hold any number of cards, including none or all five."}
              </p>
            </div>
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row) => {
              const d = row.detail as { hand_key?: VideoPokerHandKey } | null;
              const net = Number(row.payout_value) - Number(row.stake_value);
              return `${d?.hand_key ? handName(d.hand_key) : "—"} · ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))}`;
            }}
          />
        </>
      }
      mobileBar={
        <MobilePlayBar
          result={banner}
          label={phase === "dealt" ? (th ? "ไพ่ที่ถือ" : "Cards held") : th ? "เดิมพัน" : "Stake"}
          value={phase === "dealt" ? `${holds.filter(Boolean).length}/5` : fmt(phase === "done" ? stake : points)}
          actionLabel={phase === "betting" ? th ? "แจกไพ่" : "Deal" : phase === "dealt" ? th ? "จั่วไพ่" : "Draw" : th ? "เล่นอีกครั้ง" : "Play again"}
          onAction={phase === "betting" ? () => void deal() : phase === "dealt" ? () => void draw() : rematch}
          disabled={phase === "betting" ? !canDeal : busy}
          loading={busy}
          secondary={phase === "done" ? (
            <MobileBarButton label={th ? "เปลี่ยนเดิมพัน" : "Change stake"} onClick={reset}>
              {th ? "เปลี่ยน" : "Change"}
            </MobileBarButton>
          ) : phase === "dealt" ? (
            <MobileBarButton label={th ? "ไม่เก็บไพ่ใบใด" : "Hold no cards"} onClick={() => setHolds([false, false, false, false, false])} disabled={busy}>
              {th ? "ล้างไพ่ถือ" : "Clear holds"}
            </MobileBarButton>
          ) : null}
        />
      }
    />
  );
}
