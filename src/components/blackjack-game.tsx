"use client";

import { useRef, useState } from "react";
import { HandCoins, Layers, Play, Plus, Spade } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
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

function BjCard({ code, faceDown, delay = 0 }: { code?: number; faceDown?: boolean; delay?: number }) {
  return (
    <div
      className="h-[5.5rem] w-16 shrink-0 sm:h-24 sm:w-[4.4rem]"
      style={{ animation: `bj-deal 0.4s ${delay}ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both` }}
    >
      {faceDown || code === undefined ? (
        <CardBack />
      ) : (
        <div className="flex h-full w-full flex-col justify-between rounded-lg border border-white/50 bg-gradient-to-br from-[#fdfcf8] to-[#dcd7ea] p-1.5 text-[#241f3a] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)]">
          <div className={cn("font-display text-base font-black leading-none sm:text-lg", code % 13 >= 0 && (Math.floor(code / 13) === 1 || Math.floor(code / 13) === 2) ? "text-red-500" : "text-[#241f3a]")}>
            {RANKS[code % 13]}
            <div className="text-[11px] leading-tight">{SUITS[Math.floor(code / 13)]}</div>
          </div>
          <div className={cn("self-center text-2xl sm:text-3xl", Math.floor(code / 13) === 1 || Math.floor(code / 13) === 2 ? "text-red-400" : "text-[#3a3358]")}>
            {SUITS[Math.floor(code / 13)]}
          </div>
          <div className="flex justify-between font-mono text-[8px] font-bold text-[#241f3a]/45">
            <span>POKÉBET</span>
            <span>{RANKS[code % 13]}</span>
          </div>
        </div>
      )}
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

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.blackjack_max_stake || 20000);
  const balance = demo ? demoWallet.balance : wallet;
  const playerValue = hand?.player_value ?? 0;
  const stakeTotal = hand?.stake_total ?? stake;
  const canStart =
    config.blackjack_enabled &&
    !configLoading &&
    !busy &&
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

  const adopt = (v: View) => {
    roundId.current = v.round_id;
    setStake(Number(v.stake_value));
    setHand(v.progress);
    if (typeof v.balance === "number") setWallet(v.balance);
    if (v.status !== "alive") {
      setStatus("settled");
      const result = v.result ?? v.progress.result ?? "lose";
      showResult(result, Number(v.payout_points ?? v.payout_value ?? 0), Number(v.progress.stake_total ?? v.stake_value));
      if (!demo) void reloadHistory();
    } else {
      setStatus("alive");
    }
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
        adopt({ round_id: d.id, status: d.status, stake_value: d.stake_value, payout_value: d.payout_value, progress: d.progress });
      });
  }, [profile?.id, demo]);

  /* ---------------- demo engine (mirrors tcg_blackjack_*) ---------------- */
  const demoFinish = (player: number[], dealer: number[], total: number) => {
    let dv = bjValue(dealer);
    const deck = demoDeck.current.deck;
    let pos = demoDeck.current.pos;
    while (dv < 17) {
      dealer = [...dealer, deck[pos]];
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
    if (payout > 0) demoWallet.gain(payout);
    setHand({ player, dealer_up: dealer[0], player_value: pv, doubled: total > stake, stake_total: total, dealer, dealer_value: dv, result });
    setStatus("settled");
    showResult(result, payout, total);
    pushDemoRound(payout > total, payout, total, result, pv, dv);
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
      if (payout > 0) demoWallet.gain(payout);
      setHand({ player, dealer_up: dealer[0], player_value: pv, doubled: false, stake_total: points, dealer, dealer_value: dv, result });
      setStatus("settled");
      showResult(result, payout, points);
      pushDemoRound(payout > points, payout, points, result, pv, dv);
      return;
    }
    setHand({ player, dealer_up: dealer[0], player_value: pv, doubled: false, stake_total: points });
    setStatus("alive");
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
      const pv = bjValue(player);
      if (pv > 21) {
        // dealer hand for reveal: reconstruct from stored start (kept in deck order)
        const dealer = [demoDeck.current.deck[1], demoDeck.current.deck[3]];
        setHand({ player, dealer_up: dealer[0], player_value: pv, doubled: true, stake_total: total, dealer, dealer_value: bjValue(dealer), result: "bust" });
        setStatus("settled");
        showResult("bust", 0, total);
        pushDemoRound(false, 0, total, "bust", pv, bjValue(dealer));
        return;
      }
      demoFinish(player, [deck[1], deck[3]], total);
      return;
    }
    if (action === "hit") {
      player = [...player, deck[pos]];
      pos += 1;
      demoDeck.current.pos = pos;
      const pv = bjValue(player);
      if (pv > 21) {
        const dealer = [deck[1], deck[3]];
        setHand({ ...hand, player, player_value: pv, dealer, dealer_value: bjValue(dealer), result: "bust" });
        setStatus("settled");
        showResult("bust", 0, total);
        pushDemoRound(false, 0, total, "bust", pv, bjValue(dealer));
        return;
      }
      if (pv === 21) {
        demoFinish(player, [deck[1], deck[3]], total);
        return;
      }
      setHand({ ...hand, player, player_value: pv });
      return;
    }
    demoFinish(player, [demoDeck.current.deck[1], demoDeck.current.deck[3]], total);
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
    adopt(data as View);
  };

  const action = async (a: "hit" | "stand" | "double") => {
    if (busy || status !== "alive" || !hand) return;
    setBusy(true);
    if (demo) {
      demoAction(a);
      setBusy(false);
      sfx.card();
      return;
    }
    const { data, error } = await supabase.rpc("tcg_blackjack_action", { p_round_id: roundId.current, p_action: a });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    sfx.card();
    adopt(data as View);
  };

  const settled = status === "settled";
  const dealerCards: (number | "down")[] = hand
    ? settled && hand.dealer
      ? hand.dealer
      : [hand.dealer_up, "down"]
    : [];

  return (
    <ArcadeLayout
      title="Blackjack"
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
          <ResultBanner won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <style>{`@keyframes bj-deal { from { opacity: 0; transform: translateY(-14px) rotate(-3deg); } to { opacity: 1; transform: none; } }`}</style>

          {/* dealer */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
                {th ? "เจ้ามือ" : "Dealer"}
                {hand && (
                  <span className="ml-2 rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                    {settled && hand.dealer_value !== undefined ? hand.dealer_value : `${bjValue([hand.dealer_up])} + ?`}
                  </span>
                )}
              </div>
              <div className="mt-2 flex gap-1.5">
                {hand
                  ? dealerCards.map((c, i) => <BjCard key={i} code={c === "down" ? undefined : c} faceDown={c === "down"} delay={i * 130} />)
                  : [0, 1].map((i) => (
                      <div key={i} className="flex h-[5.5rem] w-16 items-center justify-center rounded-lg border border-dashed border-white/12 text-white/25 sm:h-24 sm:w-[4.4rem]">
                        <Spade className="h-5 w-5" />
                      </div>
                    ))}
              </div>
            </div>
            <div className="hidden shrink-0 rotate-6 sm:block">
              <div className="h-24 w-[4.4rem]">
                <CardBack />
              </div>
              <div className="mt-1 text-center font-mono text-[9px] uppercase tracking-widest text-white/30">Pokébet deck</div>
            </div>
          </div>

          {/* center line */}
          <div className="my-5 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.3em] text-white/25">
            <span className="h-px flex-1 bg-white/[0.07]" />
            {th ? "แบล็คแจ็คจ่าย 3:2 · เจ้ามือหยุดที่ 17" : "Blackjack pays 3:2 · dealer stands on 17"}
            <span className="h-px flex-1 bg-white/[0.07]" />
          </div>

          {/* player */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              {th ? "มือของคุณ" : "Your hand"}
              {hand && (
                <span
                  className={cn(
                    "ml-2 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold",
                    playerValue > 21 ? "bg-red-500/25 text-red-200" : playerValue === 21 ? "bg-gold/25 text-gold" : "bg-white/[0.07] text-white",
                  )}
                >
                  {playerValue}
                </span>
              )}
              {hand?.doubled && (
                <span className="ml-1.5 rounded-md bg-violet/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-violet-200">
                  {th ? "ดับเบิล" : "Doubled"} · {fmt(stakeTotal)}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {hand ? (
                hand.player.map((c, i) => <BjCard key={`${c}-${i}`} code={c} delay={i * 130} />)
              ) : (
                <p className="py-6 text-sm text-white/35">{th ? "กดแจกไพ่เพื่อเริ่มมือนี้" : "Press deal to start the hand"}</p>
              )}
            </div>
          </div>

          {/* actions */}
          {status === "alive" && (
            <div className="mt-auto grid grid-cols-3 gap-2 pt-6">
              <Button onClick={() => action("hit")} disabled={busy} className="w-full">
                <Plus className="mr-1 h-4 w-4" />
                {th ? "จั่ว" : "Hit"}
              </Button>
              <Button onClick={() => action("stand")} disabled={busy} variant="outline" className="w-full">
                <HandCoins className="mr-1 h-4 w-4" />
                {th ? "หยุด" : "Stand"}
              </Button>
              <Button onClick={() => action("double")} disabled={busy || !canDouble} variant="outline" className="w-full">
                <span className="mr-1 font-display text-sm font-black">×2</span>
                {th ? "ดับเบิล" : "Double"}
              </Button>
            </div>
          )}
          {settled && hand?.result && (
            <p className="mt-auto pt-6 text-center font-display text-lg font-extrabold text-white/85">
              {resultText(hand.result)}
              <span className="ml-2 font-mono text-sm font-bold text-white/45">
                {playerValue} vs {hand.dealer_value ?? "?"}
              </span>
            </p>
          )}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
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
