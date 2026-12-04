"use client";

import { Fragment, useRef, useState } from "react";
import { Bomb, Castle, Check, HandCoins, Lock } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, ResultSummary, Seg, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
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
 * Gym Tower (Round 52): climb 9 floors; every floor hides one mine among its
 * tiles (3 tiles normal, 2 hard). Each safe tile re-prices the climb at
 * (1 − edge) × (tiles/(tiles−1))^floor. Mines stay server-side until the round
 * ends, then the whole tower is revealed. Server: tcg_tower_*.
 */

const FLOORS = 9;

type Difficulty = "normal" | "hard";
type Progress = {
  floor: number;
  tiles: number;
  difficulty: Difficulty;
  picks: number[];
  multiplier: number;
  hit_floor?: number;
  hit_tile?: number;
};
type View = {
  round_id: string;
  status: string;
  stake_value: number;
  payout_value: number;
  progress: Progress;
  balance?: number;
  mines?: number[];
  payout_points?: number;
  hit?: boolean;
  refunded?: boolean;
};

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

export function TowerGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("tower", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [pointsText, setPointsText] = useState("100");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "alive" | "busted" | "cashed" | "cancelled">("idle");
  const [stake, setStake] = useState(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [revealedMines, setRevealedMines] = useState<number[] | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const roundId = useRef<string | null>(null);
  const demoMines = useRef<number[]>([]);

  const points = Math.max(0, Math.floor(Number(pointsText) || 0));
  const maxStake = Number(config.tower_max_stake || 10000);
  const cap = Number(config.tower_max_multiplier || 1000);
  const edge = Number(config.tower_edge_percent || 3);
  const balance = demo ? demoWallet.balance : wallet;
  const tiles = progress?.tiles ?? (difficulty === "hard" ? 2 : 3);
  const floor = progress?.floor ?? 0;
  const mult = progress?.multiplier ?? 1;
  const potential = Math.floor(stake * Math.min(mult, cap));
  const canStart =
    config.tower_enabled &&
    !configLoading &&
    !busy &&
    status !== "alive" &&
    points >= config.min_points &&
    points <= maxStake &&
    (demo ? points <= demoWallet.balance : Boolean(profile) && (wallet === null || points <= wallet));

  const multAt = (f: number, t: number) => round4((1 - edge / 100) * Math.pow(t / (t - 1), f));

  const pushDemoRound = (won: boolean, payout: number, stakeValue: number, floors: number, m: number) => {
    setDemoRounds((r) =>
      [
        {
          created_at: new Date().toISOString(),
          won,
          stake_value: stakeValue,
          payout_value: payout,
          detail: { floors, multiplier: m },
        } as RoundRow,
        ...r,
      ].slice(0, 8),
    );
  };

  const adopt = (v: View) => {
    roundId.current = v.round_id;
    setStatus(
      v.status === "alive" ? "alive" : v.status === "cashed" ? "cashed" : v.status === "cancelled" ? "cancelled" : "busted",
    );
    setStake(Number(v.stake_value));
    setProgress(v.progress);
    if (Array.isArray(v.mines)) setRevealedMines(v.mines.map(Number));
    if (typeof v.balance === "number") setWallet(v.balance);
  };

  const settleBanner = (v: View) => {
    if (v.status === "cashed") {
      const payout = Number(v.payout_points ?? v.payout_value ?? 0);
      sfx.cashout();
      setBanner({
        won: true,
        text: v.progress.floor >= FLOORS ? (th ? "พิชิตหอคอย!" : "Tower cleared!") : `${th ? "ปีนถึงชั้น" : "Floor"} ${v.progress.floor}`,
        sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"} · ×${Number(v.progress.multiplier).toFixed(2)}`,
      });
      if (!demo) void reloadHistory();
    } else if (v.status === "busted") {
      sfx.boom();
      setBanner({
        won: false,
        text: th ? "เหยียบระเบิด!" : "Mine!",
        sub: `-${fmt(stake)} ${th ? "พอยต์" : "points"} · ${th ? "หยุดที่ชั้น" : "stopped at floor"} ${v.progress.floor + 1}`,
      });
      if (!demo) void reloadHistory();
    }
  };

  useDeferredEffect(() => {
    if (!profile || demo) return;
    void supabase
      .from("tcg_arcade_rounds")
      .select("id,stake_value,status,payout_value,progress")
      .eq("user_id", profile.id)
      .eq("game", "tower")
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

  const start = async () => {
    if (!canStart) return;
    setBanner(null);
    setRevealedMines(null);
    setBusy(true);
    const t = difficulty === "hard" ? 2 : 3;
    if (demo) {
      demoWallet.spend(points);
      demoMines.current = Array.from({ length: FLOORS }, () => Math.floor(Math.random() * t));
      roundId.current = uid();
      setStatus("alive");
      setStake(points);
      setProgress({ floor: 0, tiles: t, difficulty, picks: [], multiplier: 1 });
      setBusy(false);
      sfx.bet();
      return;
    }
    const { data, error } = await supabase.rpc("tcg_tower_start", {
      p_points: points,
      p_difficulty: difficulty,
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

  const pick = async (tile: number) => {
    if (busy || status !== "alive" || !progress) return;
    setBusy(true);
    if (demo) {
      const mine = demoMines.current[floor];
      if (tile === mine) {
        const np: Progress = { ...progress, hit_floor: floor, hit_tile: tile };
        setProgress(np);
        setRevealedMines([...demoMines.current]);
        setStatus("busted");
        sfx.boom();
        setBanner({ won: false, text: th ? "เหยียบระเบิด!" : "Mine!", sub: `-${fmt(stake)} ${th ? "พอยต์" : "points"}` });
        pushDemoRound(false, 0, stake, floor, mult);
      } else {
        const nf = floor + 1;
        const nm = multAt(nf, tiles);
        const np: Progress = { ...progress, floor: nf, picks: [...progress.picks, tile], multiplier: nm };
        if (nf >= FLOORS) {
          const payout = Math.floor(stake * Math.min(nm, cap));
          demoWallet.gain(payout);
          setProgress(np);
          setRevealedMines([...demoMines.current]);
          setStatus("cashed");
          sfx.cashout();
          setBanner({ won: true, text: th ? "พิชิตหอคอย!" : "Tower cleared!", sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"} · ×${nm.toFixed(2)}` });
          pushDemoRound(true, payout, stake, nf, nm);
        } else {
          setProgress(np);
          sfx.pop(nf);
        }
      }
      setBusy(false);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_tower_pick", { p_round_id: roundId.current, p_tile: tile });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const v = data as View;
    adopt(v);
    if (v.status === "alive") sfx.pop(v.progress.floor);
    else settleBanner(v);
  };

  const cashout = async () => {
    if (busy || status !== "alive" || floor < 1) return;
    setBusy(true);
    if (demo) {
      const payout = Math.floor(stake * Math.min(mult, cap));
      demoWallet.gain(payout);
      setRevealedMines([...demoMines.current]);
      setStatus("cashed");
      setBusy(false);
      sfx.cashout();
      setBanner({ won: true, text: `${th ? "ปีนถึงชั้น" : "Floor"} ${floor}`, sub: `+${fmt(payout)} ${th ? "พอยต์" : "points"} · ×${mult.toFixed(2)}` });
      pushDemoRound(payout > stake, payout, stake, floor, mult);
      return;
    }
    const { data, error } = await supabase.rpc("tcg_tower_cashout", { p_round_id: roundId.current });
    setBusy(false);
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    const v = data as View;
    adopt(v);
    settleBanner(v);
  };

  return (
    <ArcadeLayout
      title={th ? "หอคอยยิม" : "Gym Tower"}
      sub={th ? "ปีน 9 ชั้น เลี่ยงระเบิดชั้นละลูก ยิ่งสูงยิ่งจ่ายหนัก ถอนได้ทุกชั้น" : "Climb 9 floors, dodge one mine per floor — cash out on any floor"}
      stage={
        <div className="relative flex min-h-[24rem] flex-col overflow-hidden px-4 py-6 sm:px-6">
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(circle at 50% 0%, #22d3ee10, transparent 55%)" }}
          />
          <ResultBanner mobileLast won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">
              <Castle className="h-4 w-4 text-cyan-300" />
              {th ? "หอคอย 9 ชั้น" : "9-floor tower"}
            </div>
            <div className="font-mono text-xs tabular-nums text-white/50">
              {th ? "ชั้นปัจจุบัน" : "Floor"} <span className="font-bold text-white">{floor}/{FLOORS}</span>
              <span className="text-white/25"> · </span>×{mult.toFixed(2)}
            </div>
          </div>

          <div className="flex flex-col-reverse gap-1.5">
            {Array.from({ length: FLOORS }, (_, f) => {
              const isCurrent = status === "alive" && f === floor;
              const cleared = f < floor;
              const settled = status === "busted" || status === "cashed";
              return (
                <Fragment key={f}>
                  {/* In landscape, the reverse-flow board puts this just below the selected floor. */}
                  {status === "busted" && f === (progress?.hit_floor ?? progress?.floor) && (
                    <ResultSummary result={banner} className="landscape-phone-result" />
                  )}
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-2 py-1.5 transition",
                      isCurrent
                        ? "border-cyan-300/40 bg-cyan-300/[0.07] shadow-[0_0_24px_-8px_#22d3ee88]"
                        : cleared
                          ? "border-emerald-300/15 bg-emerald-400/[0.04]"
                          : "border-white/[0.05] bg-white/[0.02]",
                    )}
                  >
                    <div className="w-12 shrink-0 text-right">
                      <div className={cn("font-mono text-[11px] font-bold tabular-nums", isCurrent ? "text-cyan-200" : "text-white/40")}>
                        ×{multAt(f + 1, tiles).toFixed(2)}
                      </div>
                    </div>
                    <div className={cn("grid flex-1 gap-1.5", tiles === 3 ? "grid-cols-3" : "grid-cols-2")}>
                      {Array.from({ length: tiles }, (_, t) => {
                        const picked = progress?.picks[f] === t && f < (progress?.picks.length ?? 0);
                        const mineHere = revealedMines?.[f] === t;
                        const isHit = progress?.hit_floor === f && progress?.hit_tile === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            disabled={!isCurrent || busy}
                            onClick={() => pick(t)}
                            className={cn(
                              "flex h-9 items-center justify-center rounded-lg border font-mono text-sm transition",
                              isHit
                                ? "border-red-400 bg-red-500/30 text-red-100"
                                : mineHere && settled
                                  ? "border-red-300/30 bg-red-500/[0.12] text-red-300"
                                  : picked
                                    ? "border-emerald-300/50 bg-emerald-400/20 text-emerald-200"
                                    : isCurrent
                                      ? "border-white/[0.14] bg-white/[0.05] text-white/70 hover:border-cyan-300/60 hover:bg-cyan-300/15 hover:text-white"
                                      : "border-white/[0.06] bg-white/[0.02] text-white/25",
                              !isCurrent && "cursor-default",
                            )}
                          >
                            {isHit || (mineHere && settled) ? (
                              <Bomb className="h-4 w-4" />
                            ) : picked ? (
                              <Check className="h-4 w-4" />
                            ) : isCurrent ? (
                              <span className="text-white/50">?</span>
                            ) : (
                              <Lock className="h-3 w-3 opacity-50" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {/* Portrait layouts have more room above the selected floor. */}
                  {status === "busted" && f === (progress?.hit_floor ?? progress?.floor) && (
                    <ResultSummary result={banner} className="lg:hidden landscape-phone-hidden" />
                  )}
                </Fragment>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { label: th ? "ตัวคูณตอนนี้" : "Multiplier", value: `×${mult.toFixed(2)}` },
              { label: th ? "ถอนตอนนี้ได้" : "Cash out", value: floor >= 1 ? fmt(potential) : "—" },
              { label: th ? "ชั้นถัดไป" : "Next floor", value: floor < FLOORS ? `×${multAt(floor + 1, tiles).toFixed(2)}` : "—" },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-white/[0.07] bg-black/25 px-2 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-white/35">{s.label}</div>
                <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-white">{s.value}</div>
              </div>
            ))}
          </div>
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <ResultSummary result={banner} className="lg:hidden" />
            {status === "alive" ? (
              <>
                <div className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-sm text-white/60">
                  {th ? "เดิมพันรอบนี้" : "This round"}: <span className="font-mono font-bold text-white">{fmt(stake)}</span>
                  <span className="text-white/30"> · </span>
                  {th ? "ชั้น" : "floor"} <span className="font-mono font-bold text-cyan-300">{floor}/{FLOORS}</span>
                </div>
                <Button onClick={cashout} disabled={busy || floor < 1} className="w-full">
                  <HandCoins className="mr-1.5 h-4 w-4" />
                  {floor < 1 ? (th ? "ผ่านชั้นแรกก่อนถึงถอนได้" : "Clear floor 1 to cash out") : `${th ? "ถอน" : "Cash out"} ${fmt(potential)}`}
                </Button>
                <p className="text-center text-[11px] text-white/35">
                  {th ? `ตัวคูณสูงสุด ×${fmt(cap)} · ครบ 9 ชั้นจ่ายเต็มทันที` : `Cap ×${fmt(cap)} · clearing floor 9 pays at once`}
                </p>
              </>
            ) : (
              <>
                <StakeAmountInput value={pointsText} onChange={setPointsText} th={th} max={maxStake} disabled={busy} />
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                    {th ? "ความยาก" : "Difficulty"}
                  </div>
                  <Seg
                    value={difficulty}
                    onChange={setDifficulty}
                    disabled={busy}
                    options={[
                      { value: "normal", label: th ? "ปกติ · 3 ช่อง" : "Normal · 3 tiles" },
                      { value: "hard", label: th ? "ยาก · 2 ช่อง" : "Hard · 2 tiles" },
                    ]}
                  />
                  <p className="mt-1.5 text-[11px] text-white/35">
                    {difficulty === "hard"
                      ? th
                        ? "2 ช่อง ระเบิด 1 — แต่ละชั้น ×1.94"
                        : "2 tiles, 1 mine — ×1.94 per floor"
                      : th
                        ? "3 ช่อง ระเบิด 1 — แต่ละชั้น ×1.46"
                        : "3 tiles, 1 mine — ×1.46 per floor"}
                  </p>
                </div>
                {!demo && !profile ? (
                  <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                    {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
                  </p>
                ) : (
                  <Button onClick={start} disabled={!canStart} className="w-full">
                    {busy ? (th ? "กำลังสร้างหอคอย…" : "Building tower…") : th ? "เริ่มปีนหอคอย" : "Start climbing"}
                  </Button>
                )}
              </>
            )}
            <ConfigWarning show={usingDefaults} th={th} />
          </Card>
          <ArcadeHistory
            rows={demo ? demoRounds : history}
            th={th}
            detail={(row) => {
              const d = row.detail as { floors?: number; multiplier?: number } | null;
              return d?.floors !== undefined
                ? `${th ? "ถึงชั้น" : "Floor"} ${d.floors} · ×${Number(d.multiplier ?? 0).toFixed(2)}`
                : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
            }}
          />
        </>
      }
    />
  );
}
