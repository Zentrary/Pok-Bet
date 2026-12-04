"use client";

import { useEffect, useRef, useState } from "react";
import { HandCoins, Layers, Play, Plus, Spade } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Blackjack (Round 52): classic 21 against the dealer with a Pokémon card-back
 * deck. The whole 52-card deck is drawn server-side at stake time (tcg_blackjack_*),
 * the hole card stays secret until the hand settles; blackjack pays 3:2, dealer
 * stands on all 17s, double takes a second stake for exactly one more card.
 * Card codes: code % 13 = rank 2..A, code / 13 = suit (cosmetic).
 *
 * Table pacing (later round): both hands sit in the centre of the felt and every
 * card is played out in time — the opening deal lands card by card, the hole card
 * flips over when the dealer plays, and the dealer's draws arrive one at a time
 * before the result banner drops. The server still settles instantly; only the
 * reveal is staged (state in `dealt` / `holeOpen` / `dealerShown` below).
 */

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["♠", "♥", "♦", "♣"];

type Progress = {
  player: number[];
  dealer_up: number;
  player_value: number;
  doubled: boolean;
  stake_total: number;
  dealer?: number[];
  dealer_value?: number;
  result?: string;
};
type View = {
  round_id: string;
  status: string;
  stake_value: number;
  payout_value: number;
  progress: Progress;
  balance?: number;
  result?: string;
  payout_points?: number;
};

/** Mirror of tcg_bj_value: aces count 11, demoted while the hand busts. */
function bjValue(hand: number[]) {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    const r = c % 13;
    if (r <= 8) total += r + 2;
    else if (r <= 11) total += 10;
    else {
      total += 11;
      aces += 1;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function CardBack() {
  return (
    <div className="flex h-full w-full items-center justify-center rounded-lg border border-gold/40 bg-[radial-gradient(circle_at_50%_38%,#3b2a63,#1c1436_70%)]">
      <svg viewBox="0 0 100 100" className="h-[62%] w-[62%] drop-shadow-[0_2px_8px_rgba(245,194,75,0.35)]">
        <circle cx="50" cy="50" r="40" fill="#171225" stroke="#f5c24b" strokeWidth="2.5" />
        <path d="M10 50a40 40 0 0 1 80 0z" fill="#d8404a" />
        <rect x="10" y="46.5" width="80" height="7" fill="#171225" />
        <circle cx="50" cy="50" r="12" fill="#171225" stroke="#f5c24b" strokeWidth="2" />
        <circle cx="50" cy="50" r="6.5" fill="#f4f1ea" />
        <path d="M22 22l2.5 5 5 2.5-5 2.5L22 37l-2.5-5-5-2.5 5-2.5z" fill="#f5c24b" opacity="0.9" />
        <path d="M76 68l1.8 3.6 3.6 1.8-3.6 1.8L76 79l-1.8-3.8-3.6-1.8 3.6-1.8z" fill="#f5c24b" opacity="0.7" />
      </svg>
    </div>
  );
}

function CardFace({ code }: { code: number }) {
  const red = Math.floor(code / 13) === 1 || Math.floor(code / 13) === 2;
  return (
    <div className="flex h-full w-full flex-col justify-between rounded-lg border border-white/50 bg-gradient-to-br from-[#fdfcf8] to-[#dcd7ea] p-1.5 text-[#241f3a] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)]">
      <div className={cn("font-display text-base font-black leading-none sm:text-lg", red ? "text-red-500" : "text-[#241f3a]")}>
        {RANKS[code % 13]}
        <div className="text-[11px] leading-tight">{SUITS[Math.floor(code / 13)]}</div>
      </div>
      <div className={cn("self-center text-2xl sm:text-3xl", red ? "text-red-400" : "text-[#3a3358]")}>
        {SUITS[Math.floor(code / 13)]}
      </div>
      <div className="flex justify-between font-mono text-[8px] font-bold text-[#241f3a]/45">
        <span>POKÉBET</span>
        <span>{RANKS[code % 13]}</span>
      </div>
    </div>
  );
}

function BjCard({ code, faceDown, delay = 0, flip = false }: { code?: number; faceDown?: boolean; delay?: number; flip?: boolean }) {
  // The hole card: a real 3D flip — back showing first, face swinging round when
  // `faceDown` clears, so the reveal reads like a dealer turning the card over.
  if (flip && code !== undefined) {
    return (
      <div
        className="h-[5.5rem] w-16 shrink-0 [perspective:700px] sm:h-24 sm:w-[4.4rem]"
        style={{ animation: `bj-deal 0.55s ${delay}ms cubic-bezier(0.2, 0.9, 0.3, 1.15) both` }}
      >
        <div
          className="relative h-full w-full transition-transform duration-700 [transform-style:preserve-3d]"
          style={{ transform: faceDown ? "rotateY(0deg)" : "rotateY(180deg)" }}
        >
          <div className="absolute inset-0 [backface-visibility:hidden]">
            <CardBack />
          </div>
          <div className="absolute inset-0 [backface-visibility:hidden]" style={{ transform: "rotateY(180deg)" }}>
            <CardFace code={code} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="h-[5.5rem] w-16 shrink-0 sm:h-24 sm:w-[4.4rem]"
      style={{ animation: `bj-deal 0.55s ${delay}ms cubic-bezier(0.2, 0.9, 0.3, 1.15) both` }}
    >
      {faceDown || code === undefined ? <CardBack /> : <CardFace code={code} />}
    </div>
  );
}

function CardSlot() {
  return (
    <div className="flex h-[5.5rem] w-16 items-center justify-center rounded-lg border border-dashed border-white/12 text-white/25 sm:h-24 sm:w-[4.4rem]">
      <Spade className="h-5 w-5" />
    </div>
  );
}

const RESULT_TEXT: Record<string, { th: string; en: string }> = {
  blackjack: { th: "แบล็คแจ็ค! จ่าย 3:2", en: "Blackjack! Pays 3:2" },
  dealer_blackjack: { th: "เจ้ามือได้แบล็คแจ็ค", en: "Dealer blackjack" },
  dealer_bust: { th: "เจ้ามือแตก — คุณชนะ!", en: "Dealer busts — you win!" },
  win: { th: "ชนะเจ้ามือ!", en: "You beat the dealer!" },
  lose: { th: "เจ้ามือชนะ", en: "Dealer wins" },
  bust: { th: "เกิน 21 — แตก!", en: "Over 21 — bust!" },
  push: { th: "เสมอ — คืนเงินเดิมพัน", en: "Push — stake returned" },
};

export function BlackjackGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("blackjack", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "alive" | "settled">("idle");
  const [stake, setStake] = useState(0);
  const [hand, setHand] = useState<Progress | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const roundId = useRef<string | null>(null);
  const demoDeck = useRef<{ deck: number[]; pos: number }>({ deck: [], pos: 0 });

  // ── reveal choreography ──────────────────────────────────────────────────
  // `dealt` counts the opening-deal steps on show (0–4: P1, dealer-up, P2, hole);
  // 4 means the whole deal is on the felt. At settle, `holeOpen` flips the hole
  // card and `dealerShown` grows one card per dealer draw. `animating` locks the
  // action buttons until the sequence has played out.
  const [dealt, setDealt] = useState(4);
  const [holeOpen, setHoleOpen] = useState(true);
  const [dealerShown, setDealerShown] = useState(9);
  const [animating, setAnimating] = useState(false);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    },
    [],
  );

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.blackjack_max_stake || 100000);
  const balance = demo ? demoWallet.balance : wallet;
  const playerValue = hand?.player_value ?? 0;
  const stakeTotal = hand?.stake_total ?? stake;
  const canStart =
    config.blackjack_enabled &&
    !configLoading &&
    !busy &&
    !animating &&
    status !== "alive" &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));
  const canDouble =
    status === "alive" &&
    (hand?.player.length ?? 0) === 2 &&
    !hand?.doubled &&
    (demo ? demoWallet.balance >= stake : wallet === null || wallet >= stake);

  const resultText = (result: string) => (th ? RESULT_TEXT[result]?.th : RESULT_TEXT[result]?.en) ?? result;

  const showResult = (result: string, payout: number, total: number) => {
    const wonSide = payout > total;
    const pushRound = payout === total && total > 0;
    if (wonSide) sfx.win();
    else if (pushRound) sfx.push();
    else sfx.lose();
    setBanner({
      won: wonSide || pushRound,
      text: resultText(result),
      sub: wonSide
        ? `+${fmt(payout)} ${th ? "พอยต์" : "points"}`
        : pushRound
          ? `${fmt(payout)} ${th ? "พอยต์คืน" : "points back"}`
          : `-${fmt(total)} ${th ? "พอยต์" : "points"}`,
    });
  };

  const pushDemoRound = (won: boolean, payout: number, total: number, result: string, pv: number, dv: number) => {
    setDemoRounds((r) =>
      [
        {
          created_at: new Date().toISOString(),
          won,
          stake_value: total,
          payout_value: payout,
          detail: { result, player_value: pv, dealer_value: dv },
        } as RoundRow,
        ...r,
      ].slice(0, 8),
    );
  };

  /** Runs once the reveal has fully played: banner, sounds, demo bookkeeping. */
  const finishSettle = (v: View) => {
    const result = v.result ?? v.progress.result ?? "lose";
    const payout = Number(v.payout_points ?? v.payout_value ?? 0);
    const total = Number(v.progress.stake_total ?? v.stake_value);
    if (demo) {
      if (payout > 0) demoWallet.gain(payout);
      pushDemoRound(payout > total, payout, total, result, v.progress.player_value, v.progress.dealer_value ?? 0);
    }
    showResult(result, payout, total);
    if (!demo) void reloadHistory();
  };

  const playOpeningDeal = (thenFlip: boolean) => {
    setDealt(0);
    later(() => setDealt(1), 150);
    later(() => {
      setDealt(2);
      sfx.card();
    }, 520);
    later(() => {
      setDealt(3);
      sfx.card();
    }, 890);
    later(() => {
      setDealt(4);
      sfx.card();
      if (!thenFlip) setAnimating(false);
    }, 1260);
  };

  const adopt = (v: View, phase: "start" | "action" | "instant" = "instant") => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    roundId.current = v.round_id;
    setStake(Number(v.stake_value));
    if (v.status === "alive") {
      setHand(v.progress);
      setStatus("alive");
      setHoleOpen(false);
      setDealerShown(2);
      if (phase === "start") {
        setAnimating(true);
        playOpeningDeal(false);
      } else {
        setDealt(4);
      }
      if (typeof v.balance === "number") setWallet(v.balance);
      return;
    }
    // settled — stage the dealer reveal instead of flashing the final hand
    setStatus("settled");
    setHand(v.progress);
    if (phase === "instant") {
      setDealt(4);
      setHoleOpen(true);
      setDealerShown(9);
      finishSettle(v);
      if (typeof v.balance === "number") setWallet(v.balance);
      return;
    }
    setAnimating(true);
    setHoleOpen(false);
    setDealerShown(2);
    const dealerCount = v.progress.dealer?.length ?? 2;
    const draws = Math.max(0, dealerCount - 2);
    if (phase === "start") playOpeningDeal(true);
    // the newly drawn player card (hit/double) needs its deal beat first
    const flipAt = phase === "start" ? 1650 : 700;
    later(() => {
      setHoleOpen(true);
      sfx.card();
    }, flipAt);
    for (let i = 0; i < draws; i++) {
      later(() => {
        setDealerShown(3 + i);
        sfx.card();
      }, flipAt + 750 + i * 750);
    }
    later(
      () => {
        setAnimating(false);
        finishSettle(v);
        if (typeof v.balance === "number") setWallet(v.balance);
      },
      flipAt + 750 + draws * 750 + 300,
    );
  };

  useDeferredEffect(() => {
    if (!profile || demo) return;
    void supabase
      .from("tcg_arcade_rounds")
      .select("id,stake_value,status,payout_value,progress")
      .eq("user_id", profile.id)
      .eq("game", "blackjack")
      .eq("status", "alive")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        const d = data as { id: string; stake_value: number; status: string; payout_value: number; progress: Progress };
        adopt({ round_id: d.id, status: d.status, stake_value: d.stake_value, payout_value: d.payout_value, progress: d.progress }, "instant");
      });
  }, [profile?.id, demo]);

  /* ---------------- demo engine (mirrors tcg_blackjack_*) ---------------- */
  const demoSettleView = (player: number[], dealerStart: number[], total: number): View => {
    const deck = demoDeck.current.deck;
    let pos = demoDeck.current.pos;
    const dealer = [...dealerStart];
    let dv = bjValue(dealer);
    while (dv < 17) {
      dealer.push(deck[pos]);
      pos += 1;
      dv = bjValue(dealer);
    }
    demoDeck.current.pos = pos;
    const pv = bjValue(player);
    let result = "lose";
    let payout = 0;
    if (dv > 21) {
      result = "dealer_bust";
      payout = total * 2;
    } else if (pv > dv) {
      result = "win";
      payout = total * 2;
    } else if (pv === dv) {
      result = "push";
      payout = total;
    }
    return {
      round_id: roundId.current ?? uid(),
      status: "cashed",
      stake_value: total,
      payout_value: payout,
      payout_points: payout,
      result,
      progress: { player, dealer_up: dealer[0], player_value: pv, doubled: total > stake, stake_total: total, dealer, dealer_value: dv, result },
    };
  };

  const demoBustView = (player: number[], total: number, doubled: boolean): View => {
    const dealer = [demoDeck.current.deck[1], demoDeck.current.deck[3]];
    const pv = bjValue(player);
    return {
      round_id: roundId.current ?? uid(),
      status: "busted",
      stake_value: total,
      payout_value: 0,
      payout_points: 0,
      result: "bust",
      progress: { player, dealer_up: dealer[0], player_value: pv, doubled, stake_total: total, dealer, dealer_value: bjValue(dealer), result: "bust" },
    };
  };

  const demoStart = () => {
    demoWallet.spend(points);
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const player = [deck[0], deck[2]];
    const dealer = [deck[1], deck[3]];
    demoDeck.current = { deck, pos: 4 };
    const pv = bjValue(player);
    const dv = bjValue(dealer);
    setStake(points);
    roundId.current = uid();
    if (pv === 21 || dv === 21) {
      const result = pv === 21 && dv === 21 ? "push" : pv === 21 ? "blackjack" : "dealer_blackjack";
      const payout = result === "push" ? points : result === "blackjack" ? Math.floor(points * 2.5) : 0;
      adopt(
        {
          round_id: roundId.current,
          status: "cashed",
          stake_value: points,
          payout_value: payout,
          payout_points: payout,
          result,
          progress: { player, dealer_up: dealer[0], player_value: pv, doubled: false, stake_total: points, dealer, dealer_value: dv, result },
        },
        "start",
      );
      return;
    }
    adopt(
      {
        round_id: roundId.current,
        status: "alive",
        stake_value: points,
        payout_value: 0,
        progress: { player, dealer_up: dealer[0], player_value: pv, doubled: false, stake_total: points },
      },
      "start",
    );
  };

  const demoAction = (action: "hit" | "stand" | "double") => {
    if (!hand) return;
    const deck = demoDeck.current.deck;
    let pos = demoDeck.current.pos;
    let player = [...hand.player];
    let total = hand.stake_total;
    if (action === "double") {
      demoWallet.spend(stake);
      total += stake;
      player = [...player, deck[pos]];
      pos += 1;
      demoDeck.current.pos = pos;
      if (bjValue(player) > 21) {
        adopt(demoBustView(player, total, true), "action");
        return;
      }
      adopt(demoSettleView(player, [deck[1], deck[3]], total), "action");
      return;
    }
    if (action === "hit") {
      player = [...player, deck[pos]];
      pos += 1;
      demoDeck.current.pos = pos;
      const pv = bjValue(player);
      if (pv > 21) {
        adopt(demoBustView(player, total, hand.doubled), "action");
        return;
      }
      if (pv === 21) {
        adopt(demoSettleView(player, [deck[1], deck[3]], total), "action");
        return;
      }
      setHand({ ...hand, player, player_value: pv });
      return;
    }
    adopt(demoSettleView(player, [deck[1], deck[3]], total), "action");
  };

  /* ---------------- actions ---------------- */
  const start = async () => {
    if (!canStart) return;
    setBanner(null);
    setHand(null);
    setBusy(true);
    if (demo) {
      demoStart();
      setBusy(false);
      sfx.bet();
      return;
    }
    const { data, error } = await supabase.rpc("tcg_blackjack_start", {
      p_points: points,
      p_idem: uid(),
      p_legal_confirmed: true,
    });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    sfx.bet();
    adopt(data as View, "start");
  };

  const action = async (a: "hit" | "stand" | "double") => {
    if (busy || animating || status !== "alive" || !hand) return;
    setBusy(true);
    if (demo) {
      demoAction(a);
      if (a !== "stand") sfx.card();
      // hold the buttons for the new card's deal beat
      later(() => setBusy(false), 500);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_blackjack_action", { p_round_id: roundId.current, p_action: a });
    if (error) {
      setBusy(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    if (a !== "stand") sfx.card();
    adopt(data as View, "action");
    later(() => setBusy(false), 500);
  };

  const settled = status === "settled";
  const showFinal = settled && !animating;
  const playerShown = hand ? (dealt >= 3 ? hand.player : dealt >= 1 ? hand.player.slice(0, 1) : []) : [];
  const shownValue = bjValue(playerShown);
  const dealerBadge = !hand
    ? null
    : settled && hand.dealer && holeOpen
      ? String(bjValue(hand.dealer.slice(0, Math.min(Math.max(dealerShown, 2), hand.dealer.length))))
      : `${bjValue([hand.dealer_up])} + ?`;

  const dealerNodes = (() => {
    if (!hand) return [<CardSlot key="s0" />, <CardSlot key="s1" />];
    if (settled && hand.dealer) {
      const full = hand.dealer;
      const nodes = [
        dealt >= 2 ? <BjCard key="d0" code={full[0]} /> : <CardSlot key="d0" />,
        dealt >= 4 ? <BjCard key="d1" code={full[1]} faceDown={!holeOpen} flip /> : <CardSlot key="d1" />,
      ];
      for (let i = 2; i < Math.min(dealerShown, full.length); i++) {
        nodes.push(<BjCard key={`d${i}`} code={full[i]} />);
      }
      return nodes;
    }
    return [
      dealt >= 2 ? <BjCard key="d0" code={hand.dealer_up} /> : <CardSlot key="d0" />,
      dealt >= 4 ? <BjCard key="d1" faceDown /> : <CardSlot key="d1" />,
    ];
  })();

  return (
    <ArcadeLayout
      title={th ? "แบล็คแจ็ค" : "Blackjack"}
      sub={th ? "21 แต้มกับเจ้ามือ แบล็คแจ็คจ่าย 3:2 เจ้ามือหยุดที่ 17" : "Classic 21 vs the dealer — blackjack pays 3:2, dealer stands on 17"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 90% 65% at 50% 42%, rgba(16,185,129,0.13), transparent 65%), radial-gradient(circle at 50% 120%, rgba(124,92,255,0.10), transparent 60%)",
            }}
          />
          <div className="pointer-events-none absolute left-1/2 top-[46%] h-72 w-[130%] -translate-x-1/2 -translate-y-1/2 rounded-[100%] border border-emerald-200/[0.07]" />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <style>{`@keyframes bj-deal { from { opacity: 0; transform: translate(26px, -12px) rotate(3deg) scale(0.96); } to { opacity: 1; transform: none; } }`}</style>

          {/* dealer — centred on the felt, deck shoe tucked at the right edge */}
          <div className="relative">
            <div className="absolute right-0 top-0 hidden rotate-6 sm:block">
              <div className="h-24 w-[4.4rem]">
                <CardBack />
              </div>
              <div className="mt-1 text-center font-mono text-[9px] uppercase tracking-widest text-white/30">Pokébet deck</div>
            </div>
            <div className="flex flex-col items-center">
              <div className="text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
                {th ? "เจ้ามือ" : "Dealer"}
                {hand && (
                  <span className="ml-2 rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                    {dealerBadge}
                  </span>
                )}
              </div>
              <div className="mt-2 flex justify-center gap-1.5">{dealerNodes}</div>
            </div>
          </div>

          {/* center line */}
          <div className="my-5 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.3em] text-white/25">
            <span className="h-px flex-1 bg-white/[0.07]" />
            {th ? "แบล็คแจ็คจ่าย 3:2 · เจ้ามือหยุดที่ 17" : "Blackjack pays 3:2 · dealer stands on 17"}
            <span className="h-px flex-1 bg-white/[0.07]" />
          </div>

          {/* player — centred under the line */}
          <div className="flex flex-col items-center">
            <div className="text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              {th ? "มือของคุณ" : "Your hand"}
              {hand && (
                <span
                  className={cn(
                    "ml-2 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold",
                    shownValue > 21 ? "bg-red-500/25 text-red-200" : shownValue === 21 ? "bg-gold/25 text-gold" : "bg-white/[0.07] text-white",
                  )}
                >
                  {shownValue}
                </span>
              )}
              {hand?.doubled && (
                <span className="ml-1.5 rounded-md bg-violet/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-violet-200">
                  {th ? "ดับเบิล" : "Doubled"} · {fmt(stakeTotal)}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              {hand ? (
                playerShown.map((c, i) => <BjCard key={`${c}-${i}`} code={c} />)
              ) : (
                <p className="py-6 text-center text-sm text-white/35">{th ? "กดแจกไพ่เพื่อเริ่มมือนี้" : "Press deal to start the hand"}</p>
              )}
            </div>
          </div>

          {/* actions */}
          {status === "alive" && (
            <div className="mt-auto grid grid-cols-3 gap-2 pt-6">
              <Button onClick={() => action("hit")} disabled={busy || animating} className="w-full">
                <Plus className="mr-1 h-4 w-4" />
                {th ? "จั่ว" : "Hit"}
              </Button>
              <Button onClick={() => action("stand")} disabled={busy || animating} variant="outline" className="w-full">
                <HandCoins className="mr-1 h-4 w-4" />
                {th ? "หยุด" : "Stand"}
              </Button>
              <Button onClick={() => action("double")} disabled={busy || animating || !canDouble} variant="outline" className="w-full">
                <span className="mr-1 font-display text-sm font-black">×2</span>
                {th ? "ดับเบิล" : "Double"}
              </Button>
            </div>
          )}
          {showFinal && hand?.result && (
            <div className="mt-auto pt-6">
              <ResultSummary result={banner} className="short-phone-result mb-2" />
              <p className="text-center font-display text-lg font-extrabold text-white/85">
                {resultText(hand.result)}
                <span className="ml-2 font-mono text-sm font-bold text-white/45">
                  {playerValue} vs {hand.dealer_value ?? "?"}
                </span>
              </p>
            </div>
          )}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            {status === "alive" ? (
              <div className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-sm text-white/60">
                {th ? "เดิมพันมือนี้" : "Hand stake"}: <span className="font-mono font-bold text-white">{fmt(stakeTotal)}</span>
                <span className="text-white/30"> · </span>
                {th ? "ชนะได้" : "Win pays"} <span className="font-mono font-bold text-emerald-300">{fmt(stakeTotal * 2)}</span>
                <p className="mt-1 text-[11px] text-white/35">
                  {th ? "ใช้ปุ่ม จั่ว / หยุด / ดับเบิล บนโต๊ะ" : "Use Hit / Stand / Double on the table"}
                </p>
              </div>
            ) : (
              <>
                <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={busy} />
                {!demo && !profile ? (
                  <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                    {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
                  </p>
                ) : (
                  <Button onClick={start} disabled={!canStart} className="w-full">
                    <Play className="mr-1.5 h-4 w-4" />
                    {busy ? (th ? "กำลังแจก…" : "Dealing…") : th ? "แจกไพ่" : "Deal"}
                  </Button>
                )}
                <div className="flex items-center gap-1.5 text-[11px] text-white/35">
                  <Layers className="h-3.5 w-3.5" />
                  {th ? "สำรับ 52 ใบสุ่มฝั่งเซิร์ฟเวอร์ · แบล็คแจ็คจ่าย ×2.5" : "Server-shuffled 52-card deck · blackjack pays ×2.5 total"}
                </div>
              </>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { result?: string; player_value?: number; dealer_value?: number } | null;
              return d?.result
                ? `${d.player_value ?? "?"} vs ${d.dealer_value ?? "?"} · ${resultText(d.result)}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
