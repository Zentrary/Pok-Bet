"use client";

import { useRef, useState } from "react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, Seg, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Baccarat (Round 64): the full casino game against the points wallet. One RPC
 * deals the whole hand under the real third-card tableau (Player stands 6–7,
 * Banker follows the 3/4/5/6-vs-third-card table, naturals stand). The board
 * deals the server's committed cards out one by one and the balance only lands
 * when the hand settles — no early spoilers. Demo runs the same tableau
 * locally. Banker wins pay 0.95:1 (5% commission), Player 1:1, Tie 8:1, and
 * Player/Banker bets push on a tie.
 */

type Side = "player" | "banker" | "tie";
type BCard = { suit: number; rank: number };

const SUITS = ["♠", "♥", "♦", "♣"];
const RANK_LABEL: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K" };
const rankLabel = (rank: number) => RANK_LABEL[rank] ?? String(rank);
const cardValue = (rank: number) => Math.min(rank, 10) % 10;
const handTotal = (cards: BCard[]) => cards.reduce((sum, c) => sum + cardValue(c.rank), 0) % 10;

/** The demo engine: identical tableau (and shoe) to the server's. */
function dealLocal(): { player: BCard[]; banker: BCard[] } {
  // Six distinct cards out of one 52-card deck — a hand can never show the
  // same card twice, exactly like the server's tcg_baccarat_play.
  const shoe: number[] = [];
  while (shoe.length < 6) {
    const idx = Math.floor(Math.random() * 52);
    if (!shoe.includes(idx)) shoe.push(idx);
  }
  const toCard = (idx: number): BCard => ({ suit: Math.floor(idx / 13) % 4, rank: (idx % 13) + 1 });
  const cards = shoe.map(toCard);
  let next = 4;
  const draw = (): BCard => cards[next++];
  const player: BCard[] = [cards[0], cards[2]];
  const banker: BCard[] = [cards[1], cards[3]];
  let pt = handTotal(player);
  const bt = handTotal(banker);
  if (pt >= 8 || bt >= 8) return { player, banker };
  let p3v = -1;
  if (pt <= 5) {
    const third = draw();
    player.push(third);
    p3v = cardValue(third.rank);
    pt = handTotal(player);
  }
  if (p3v === -1) {
    if (bt <= 5) banker.push(draw());
  } else if (
    bt <= 2 ||
    (bt === 3 && p3v !== 8) ||
    (bt === 4 && p3v >= 2 && p3v <= 7) ||
    (bt === 5 && p3v >= 4 && p3v <= 7) ||
    (bt === 6 && (p3v === 6 || p3v === 7))
  ) {
    banker.push(draw());
  }
  return { player, banker };
}

function winnerOf(player: BCard[], banker: BCard[]): Side {
  const pt = handTotal(player);
  const bt = handTotal(banker);
  return pt > bt ? "player" : bt > pt ? "banker" : "tie";
}

function payoutFor(side: Side, winner: Side, stake: number) {
  if (side === winner) {
    if (side === "player") return stake * 2;
    if (side === "banker") return stake + Math.floor(stake * 0.95);
    return stake * 9;
  }
  if (winner === "tie") return stake; // push
  return 0;
}

function PlayCardView({ card, index }: { card: BCard; index: number }) {
  const red = card.suit === 1 || card.suit === 2;
  return (
    <div
      // On phones the three cards fan with a slight overlap — full-size cards
      // would spill out of the hand zone (owner screenshot, Round 64 fix).
      className={cn(
        "bacc-deal relative flex h-[5.4rem] w-[3.15rem] shrink-0 flex-col justify-between overflow-hidden rounded-lg bg-gradient-to-br from-white to-slate-200 p-1 shadow-[0_10px_24px_-8px_rgba(0,0,0,0.7)] sm:h-32 sm:w-[4.6rem] sm:p-2",
        index > 0 && "-ml-[1.15rem] sm:ml-0",
      )}
      style={{ animationDelay: `${index * 90}ms`, zIndex: index + 1 }}
    >
      <div className={cn("font-display text-xs font-black leading-[1.05] sm:text-base", red ? "text-red-600" : "text-slate-900")}>
        {rankLabel(card.rank)}
        <div className="text-[10px] sm:text-sm">{SUITS[card.suit]}</div>
      </div>
      <div className={cn("self-center text-xl sm:text-[1.7rem]", red ? "text-red-500/90" : "text-slate-800/90")}>{SUITS[card.suit]}</div>
      <div className={cn("rotate-180 self-end font-display text-xs font-black leading-[1.05] sm:text-base", red ? "text-red-600" : "text-slate-900")}>
        {rankLabel(card.rank)}
        <div className="text-[10px] sm:text-sm">{SUITS[card.suit]}</div>
      </div>
    </div>
  );
}

function HandZone({
  label,
  cards,
  shown,
  tone,
  winner,
  th,
}: {
  label: string;
  cards: BCard[];
  shown: number;
  tone: "blue" | "red";
  winner: boolean;
  th: boolean;
}) {
  const visible = cards.slice(0, shown);
  const total = visible.length >= 2 ? handTotal(visible) : null;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center rounded-2xl border px-1.5 py-4 transition-all duration-500 sm:px-4",
        winner
          ? tone === "blue"
            ? "border-sky-300/50 bg-sky-400/[0.10] shadow-[0_0_40px_-8px_rgba(56,189,248,0.55)]"
            : "border-rose-300/50 bg-rose-400/[0.10] shadow-[0_0_40px_-8px_rgba(251,113,133,0.55)]"
          : "border-white/[0.07] bg-black/25",
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-md px-2 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-[0.14em]",
            tone === "blue" ? "bg-sky-500/20 text-sky-200" : "bg-rose-500/20 text-rose-200",
          )}
        >
          {label}
        </span>
        <span className="flex h-7 min-w-7 items-center justify-center rounded-full border border-white/15 bg-black/40 px-1.5 font-display text-sm font-black tabular-nums text-white">
          {total === null ? "–" : total}
        </span>
        <span className="text-[10px] text-white/35">{th ? "แต้ม" : "pts"}</span>
      </div>
      <div className="mt-3 flex min-h-[5.4rem] items-start justify-center sm:min-h-[8rem] sm:gap-2">
        {visible.length === 0 ? (
          <div className="flex h-[5.4rem] w-[3.15rem] items-center justify-center rounded-lg border border-dashed border-white/10 text-white/20 sm:h-32 sm:w-[4.6rem]">
            <span className="text-2xl">🂠</span>
          </div>
        ) : (
          visible.map((card, i) => <PlayCardView key={`${card.suit}-${card.rank}-${i}`} card={card} index={i} />)
        )}
      </div>
    </div>
  );
}

export function BaccaratGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("baccarat", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [side, setSide] = useState<Side>("player");
  const [busy, setBusy] = useState(false);
  const [playerHand, setPlayerHand] = useState<BCard[]>([]);
  const [bankerHand, setBankerHand] = useState<BCard[]>([]);
  const [shownP, setShownP] = useState(0);
  const [shownB, setShownB] = useState(0);
  const [winner, setWinner] = useState<Side | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const operationKey = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.baccarat_max_stake || 20000);
  const balance = demo ? demoWallet.balance : wallet;
  const canPlay =
    config.baccarat_enabled &&
    !configLoading &&
    !busy &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const sideName = (s: Side) => (s === "player" ? (th ? "ผู้เล่น" : "Player") : s === "banker" ? (th ? "เจ้ามือ" : "Banker") : th ? "เสมอ" : "Tie");
  const potential = side === "player" ? points * 2 : side === "banker" ? points + Math.floor(points * 0.95) : points * 9;

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  /** Deal the committed hand out card by card, then settle everything at once. */
  const runHand = (player: BCard[], banker: BCard[], win: Side, payout: number, stakeValue: number, betSide: Side, balanceAfter?: number) => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlayerHand(player);
    setBankerHand(banker);
    setShownP(0);
    setShownB(0);
    setWinner(null);

    // Dealing order on the felt: P1, B1, P2, B2, then any thirds.
    const script: { who: "p" | "b"; count: number; at: number }[] = [
      { who: "p", count: 1, at: 150 },
      { who: "b", count: 1, at: 420 },
      { who: "p", count: 2, at: 690 },
      { who: "b", count: 2, at: 960 },
    ];
    if (player.length > 2) script.push({ who: "p", count: 3, at: 1450 });
    if (banker.length > 2) script.push({ who: "b", count: 3, at: player.length > 2 ? 1800 : 1450 });
    script.forEach((step) =>
      later(() => {
        sfx.card();
        if (step.who === "p") setShownP(step.count);
        else setShownB(step.count);
      }, step.at),
    );

    later(() => {
      setBusy(false);
      setWinner(win);
      // Classify by the bet itself, never by the profit sign: a Banker win at
      // a 1-point stake pays back exactly the stake after commission rounding
      // and is still a win, not a tie.
      const outcome = win === betSide ? "win" : win === "tie" ? "push" : "lose";
      if (outcome === "win") {
        sfx.win(win === "tie");
        setBanner({
          won: true,
          text: `${sideName(win)}${th ? "ชนะ!" : " wins!"}`,
          sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}`,
        });
      } else if (outcome === "push") {
        sfx.push();
        setBanner({ won: true, text: th ? "เสมอ — คืนทุน" : "Tie — stake back", sub: `${fmt(payout)} ${th ? "พอยต์" : "points"}` });
      } else {
        sfx.land(false);
        setBanner({
          won: false,
          text: `${sideName(win)}${th ? "ชนะ" : " wins"}`,
          sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}`,
        });
      }
      if (demo) {
        if (payout > 0) demoWallet.gain(payout);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won: outcome !== "lose",
              stake_value: stakeValue,
              payout_value: payout,
              detail: { bet_side: betSide, winner: win, player_total: handTotal(player), banker_total: handTotal(banker) },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof balanceAfter === "number") setWallet(balanceAfter);
        void reloadHistory();
      }
    }, 2350);
  };

  const play = async () => {
    if (!canPlay) return;
    setBanner(null);
    setWinner(null);
    setBusy(true);
    sfx.bet();
    if (demo) {
      demoWallet.spend(points);
      const { player, banker } = dealLocal();
      const win = winnerOf(player, banker);
      const payout = payoutFor(side, win, points);
      // stake visibly leaves now; any payout only appears when the hand settles
      runHand(player, banker, win, payout, points, side);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_baccarat_play", {
      p_points: points,
      p_side: side,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setBusy(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as {
      player_hand: BCard[];
      banker_hand: BCard[];
      winner: Side;
      payout_points: number;
      balance?: number;
    };
    runHand(payload.player_hand, payload.banker_hand, payload.winner, Number(payload.payout_points), points, side, payload.balance);
  };

  return (
    <ArcadeLayout
      title={th ? "บาคาร่า" : "Baccarat"}
      sub={th ? "ผู้เล่น ×2 · เจ้ามือ ×1.95 (หักคอม 5%) · เสมอ ×9" : "Player ×2 · Banker ×1.95 (5% commission) · Tie ×9"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-8 sm:px-6">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 90% 65% at 50% 0%, rgba(16,120,80,0.30), transparent 60%), radial-gradient(circle at 50% 115%, rgba(245,194,75,0.10), transparent 55%), linear-gradient(180deg, rgba(6,40,28,0.55), rgba(4,20,14,0.2))",
            }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <style>{`@keyframes bacc-deal { from { opacity: 0; transform: translateY(-16px) rotate(-4deg) scale(0.92); } to { opacity: 1; transform: none; } } .bacc-deal { animation: bacc-deal 0.34s cubic-bezier(0.2, 0.9, 0.3, 1.2) both; }`}</style>

          <div className="relative mt-9 flex items-stretch gap-2 sm:mt-0 sm:gap-4">
            <HandZone label={th ? "ผู้เล่น" : "Player"} cards={playerHand} shown={shownP} tone="blue" winner={winner === "player"} th={th} />
            <div className="flex flex-col items-center justify-center">
              <span className="font-display text-sm font-black italic text-white/25">VS</span>
            </div>
            <HandZone label={th ? "เจ้ามือ" : "Banker"} cards={bankerHand} shown={shownB} tone="red" winner={winner === "banker"} th={th} />
          </div>

          {winner === "tie" && (
            <div className="relative mt-3 text-center font-display text-sm font-extrabold uppercase tracking-[0.2em] text-amber-200">
              {th ? "เสมอ!" : "Tie!"}
            </div>
          )}

          <div className="relative mt-auto pt-6">
            <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 text-center">
              {[
                { label: th ? "ผู้เล่น จ่าย" : "Player pays", value: "1 : 1" },
                { label: th ? "เจ้ามือ จ่าย" : "Banker pays", value: "0.95 : 1" },
                { label: th ? "เสมอ จ่าย" : "Tie pays", value: "8 : 1" },
              ].map((row) => (
                <div key={row.label} className="rounded-xl border border-white/[0.07] bg-black/25 px-2 py-2">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-white/35">{row.label}</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-gold">{row.value}</div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-center text-[11px] leading-5 text-white/35">
              {th
                ? "กติกาเต็มรูปแบบ: เนเชอรัล 8/9 หยุดทันที · ผู้เล่นจั่วที่ 0–5 · เจ้ามือจั่วตามตารางไพ่ใบที่สาม"
                : "Full tableau: naturals stand · Player draws on 0–5 · Banker follows the third-card table"}
            </p>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={busy} />
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "แทงฝั่ง" : "Bet on"}
              </div>
              <Seg
                value={side}
                onChange={setSide}
                disabled={busy}
                options={[
                  { value: "player", label: th ? "ผู้เล่น" : "Player" },
                  { value: "banker", label: th ? "เจ้ามือ" : "Banker" },
                  { value: "tie", label: th ? "เสมอ" : "Tie" },
                ]}
              />
              <div className="mt-2 flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 text-xs">
                <span className="text-white/45">{th ? "ถ้าถูก รับรวม" : "Pays (total)"}</span>
                <span className="font-mono font-bold tabular-nums text-gold">{fmt(potential)} {th ? "พอยต์" : "pts"}</span>
              </div>
            </div>
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {busy ? (th ? "กำลังแจกไพ่…" : "Dealing…") : th ? "แจกไพ่" : "Deal"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { bet_side?: Side; winner?: Side; player_total?: number; banker_total?: number } | null;
              if (!d?.winner) return `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
              return `${th ? "แทง" : "Bet"} ${sideName(d.bet_side ?? "player")} · ${d.player_total ?? "?"} – ${d.banker_total ?? "?"} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
