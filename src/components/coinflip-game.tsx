"use client";

import { useRef, useState } from "react";
import { CircleDollarSign, Star } from "lucide-react";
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
import { fmt, uid } from "@/lib/utils";

/**
 * Coin Flip (Round 52): call Poké Ball (heads) or the star coin (tails) against the
 * house; a correct call pays stake × 2 × (1 − edge). One RPC per flip, the coin the
 * player watches is the server's committed result. Demo flips locally at the same
 * multiplier.
 */

type Side = "heads" | "tails";

function PokeBallFace() {
  return (
    <svg viewBox="0 0 100 100" className="h-[62%] w-[62%]">
      <circle cx="50" cy="50" r="46" fill="#2a2140" />
      <path d="M4 50a46 46 0 0 1 92 0z" fill="#e8e4f5" />
      <rect x="4" y="46" width="92" height="8" fill="#2a2140" />
      <circle cx="50" cy="50" r="13" fill="#2a2140" />
      <circle cx="50" cy="50" r="8.5" fill="#e8e4f5" />
    </svg>
  );
}

export function CoinflipGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("coinflip", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [side, setSide] = useState<Side>("heads");
  const [flipping, setFlipping] = useState(false);
  const [face, setFace] = useState<Side>("heads");
  const [rotation, setRotation] = useState(0);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const operationKey = useRef<string | null>(null);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.coinflip_max_stake || 20000);
  const edge = Number(config.coinflip_edge_percent || 2);
  const mult = Math.round(2 * (1 - edge / 100) * 100) / 100;
  const balance = demo ? demoWallet.balance : wallet;
  const canPlay =
    config.coinflip_enabled &&
    !configLoading &&
    !flipping &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const flipTo = (result: Side) => {
    setFace(result);
    setRotation((cur) => {
      const target = result === "heads" ? 0 : 180;
      const delta = ((target - (cur % 360)) % 360 + 360) % 360;
      return cur + 360 * 5 + delta;
    });
  };

  const settle = (won: boolean, payout: number, flipResult: Side, stakeValue: number, balanceAfter?: number) => {
    window.setTimeout(() => {
      setFlipping(false);
      if (won) {
        sfx.win();
        setBanner({ won: true, text: th ? "ทายถูก!" : "Called it!", sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"}` });
      } else {
        sfx.land(false);
        setBanner({ won: false, text: th ? "ผิดด้าน" : "Wrong side", sub: `-${fmt(stakeValue)} ${th ? "พอยต์" : "points"}` });
      }
      if (demo) {
        if (payout > 0) demoWallet.gain(payout);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won,
              stake_value: stakeValue,
              payout_value: payout,
              detail: { flip: flipResult },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof balanceAfter === "number") setWallet(balanceAfter);
        void reloadHistory();
      }
    }, 1500);
  };

  const play = async () => {
    if (!canPlay) return;
    setBanner(null);
    setFlipping(true);
    sfx.flipCoin();
    if (demo) {
      demoWallet.spend(points);
      const result: Side = Math.random() < 0.5 ? "heads" : "tails";
      const won = result === side;
      const payout = won ? Math.floor(points * mult) : 0;
      flipTo(result);
      settle(won, payout, result, points);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_coinflip_play", {
      p_points: points,
      p_side: side,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      setFlipping(false);
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as { flip: Side; won: boolean; payout_points: number; balance?: number };
    // The balance lands with the result, not with the tap: applying it while the
    // coin is still flipping gives the outcome away early.
    flipTo(payload.flip);
    settle(payload.won, Number(payload.payout_points), payload.flip, points, payload.balance);
  };

  return (
    <ArcadeLayout
      title={th ? "ทายหัวก้อย" : "Coin flip"}
      sub={th ? `เลือกด้านให้ถูก รับ ×${mult.toFixed(2)}` : `Call the side, win ×${mult.toFixed(2)}`}
      stage={
        <div className="relative flex min-h-[24rem] flex-col items-center justify-center overflow-hidden px-4 py-10">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 42%, #f5c24b14, transparent 55%), radial-gradient(circle at 50% 120%, #7c5cff14, transparent 60%)" }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
          <div className="[perspective:1200px]">
            <div
              className="relative h-44 w-44 sm:h-52 sm:w-52"
              style={{
                transform: `rotateY(${rotation}deg)`,
                transformStyle: "preserve-3d",
                transition: flipping ? "transform 1.45s cubic-bezier(0.15, 0.9, 0.25, 1)" : undefined,
              }}
            >
              {(
                [
                  { s: "heads" as Side, rot: 0 },
                  { s: "tails" as Side, rot: 180 },
                ]
              ).map(({ s, rot }) => (
                <div
                  key={s}
                  className="absolute inset-0 flex items-center justify-center rounded-full"
                  style={{
                    transform: `rotateY(${rot}deg)`,
                    backfaceVisibility: "hidden",
                    background: "radial-gradient(circle at 35% 30%, #ffe9a8, #f5c24b 45%, #b97f16 78%, #8a5a0c)",
                    boxShadow: "inset 0 0 0 6px #8a5a0c55, inset 0 -14px 30px #7c4a0088, 0 24px 50px -18px #f5c24b66",
                  }}
                >
                  {s === "heads" ? <PokeBallFace /> : <Star className="h-[54%] w-[54%] text-[#2a2140]" fill="#2a2140" />}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-8 flex items-center gap-2 text-sm text-white/50">
            <CircleDollarSign className="h-4 w-4 text-gold" />
            {face === "heads" ? (th ? "โปเกบอล" : "Poké Ball") : th ? "เหรียญดาว" : "Star coin"}
            <span className="text-white/25">·</span>
            <span>
              {th ? "จ่าย" : "Pays"} <span className="font-mono font-bold text-gold">×{mult.toFixed(2)}</span>
            </span>
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={flipping} />
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                {th ? "เลือกด้าน" : "Your call"}
              </div>
              <Seg
                value={side}
                onChange={setSide}
                disabled={flipping}
                options={[
                  { value: "heads", label: th ? "โปเกบอล" : "Poké Ball" },
                  { value: "tails", label: th ? "เหรียญดาว" : "Star coin" },
                ]}
              />
            </div>
            {!demo && !profile ? (
              <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
              </p>
            ) : (
              <Button onClick={play} disabled={!canPlay} className="w-full">
                {flipping ? (th ? "กำลังโยน…" : "Flipping…") : th ? "โยนเหรียญ" : "Flip the coin"}
              </Button>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const flip = (row.detail as { flip?: string } | null)?.flip;
              return `${fmt(row.stake_value)} → ${fmt(row.payout_value)}${flip ? ` · ${flip === "heads" ? (th ? "โปเกบอล" : "Poké Ball") : th ? "เหรียญดาว" : "Star"}` : ""}`;
            }}
          />
        </>
      }
    />
  );
}

