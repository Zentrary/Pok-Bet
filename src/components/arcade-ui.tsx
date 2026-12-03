"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Coins, FlaskConical, History } from "lucide-react";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { useAuth } from "@/components/providers";
import { Button, Card } from "@/components/ui";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useI18n } from "@/lib/i18n";
import type { RoundRow } from "@/lib/use-game-config";
import { supabase } from "@/lib/supabase";
import { sfx } from "@/lib/sound";
import { cn, fmt } from "@/lib/utils";

/**
 * Shared chrome for the Round-52 arcade games (Plinko, Limbo, Dice, Wheel, Keno,
 * Coin Flip, Hi-Lo, Tower, Blackjack, Chicken). Points-only, one RPC per action,
 * demo simulated locally with the same maths. Everything game-specific lives in
 * each game's stage; this file is the frame, the wallet read, the error voice and
 * the history list so ten games do not grow ten copies of them.
 */

/** The signed-in player's real point balance (null while loading / signed out). */
export function useArcadeWallet(profileId: string | null) {
  const [wallet, setWallet] = useState<number | null>(null);
  const { setBalance } = useAuth();
  // The header chip reads the auth context, not this hook — mirror every
  // wallet change up there so the top bar moves in real time as rounds
  // settle instead of staying stale until a full page reload. (Games only
  // call setWallet at settle, so the header still never spoils a result
  // mid-animation.)
  useEffect(() => {
    if (typeof wallet === "number") setBalance(wallet);
  }, [wallet, setBalance]);
  useDeferredEffect(() => {
    if (!profileId) {
      setWallet(null);
      return;
    }
    void supabase
      .from("tcg_wallets")
      .select("balance_points")
      .eq("user_id", profileId)
      .maybeSingle()
      .then(({ data }) => {
        const balance = (data as { balance_points: number } | null)?.balance_points;
        setWallet(balance === undefined || balance === null ? null : Number(balance));
      });
  }, [profileId]);
  return { wallet, setWallet };
}

type RpcError = { message?: string } | null | undefined;

/** One voice for every arcade RPC failure. */
export function arcadeError(error: RpcError, th: boolean): string {
  const m = error?.message ?? "";
  if (m.includes("INSUFFICIENT_POINTS")) return th ? "พอยต์ไม่พอ" : "Not enough points";
  // Round 75: the loot-box RPC now caps a wallet at 40 opens a minute, so a scripted burst gets
  // a sentence instead of the generic "something went wrong".
  if (m.includes("RATE_LIMITED")) return th ? "เปิดถี่เกินไป รอสักครู่แล้วลองใหม่" : "Too many opens — wait a moment";
  if (m.includes("POINTS_BELOW_MIN")) return th ? "เดิมพันต่ำกว่าขั้นต่ำ" : "Stake below the minimum";
  if (m.includes("STAKE_ABOVE_MAX")) return th ? "เดิมพันเกินเพดานของเกมนี้" : "Stake above this game's maximum";
  if (m.includes("GAME_DISABLED")) return th ? "เกมปิดชั่วคราว" : "Game is disabled";
  if (m.includes("DAILY_LIMIT_REACHED")) return th ? "ถึงเพดานรอบต่อวันแล้ว" : "Daily round limit reached";
  if (m.includes("AGE_RESTRICTED") || m.includes("ACCOUNT_INACTIVE")) return th ? "บัญชีนี้ยังเล่นไม่ได้" : "This account cannot play yet";
  if (m.includes("AUTH_REQUIRED")) return th ? "กรุณาเข้าสู่ระบบก่อน" : "Please sign in first";
  if (m.includes("NO_PICKS_YET")) return th ? "ต้องทายถูกอย่างน้อย 1 ครั้งก่อนถอน" : "Get one right before cashing out";
  if (m.includes("ROUND_NOT_FOUND")) return th ? "ไม่พบรอบนี้แล้ว" : "That round is gone";
  if (m.includes("INVALID")) return th ? "ตัวเลือกไม่ถูกต้อง" : "Invalid choice";
  return th ? "เกิดข้อผิดพลาด ลองอีกครั้ง" : "Something went wrong — try again";
}

/** Page frame: back link, title, the real/demo switch, stage + side panel. */
export function ArcadeLayout({
  title,
  sub,
  stage,
  panel,
  mobileBar,
}: {
  title: string;
  sub: string;
  stage: React.ReactNode;
  panel: React.ReactNode;
  /** Optional thumb-reachable action bar shown below the lg breakpoint. */
  mobileBar?: React.ReactNode;
}) {
  const { lang } = useI18n();
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Link
            href="/games"
            className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/60 transition hover:bg-white/10 hover:text-white"
            aria-label="Games"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">{title}</h1>
            <p className="mt-0.5 text-sm text-white/40">{sub}</p>
          </div>
        </div>
        <PlayModeToggle th={lang === "th"} />
      </div>

      {/* CHANGED (Round 54): the two columns share one height on desktop — scoreboard-
          tall stages no longer leave the bet column floating short with dead space
          under the recent-rounds card. Mobile still stacks. */}
      {/* CHANGED (Round 73): the stage stretches to the full height of the bet column and its
          contents float in the middle, so the two columns always end on the same line — no card
          shorter than its neighbour, and no dead band hanging under the stage. The history card
          keeps a fixed 13rem so piling up rounds can never stretch the row. */}
      <div className="mt-5 grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="relative h-full overflow-hidden p-0">
          <div className="flex h-full w-full flex-col">
            <div className="m-auto w-full">{stage}</div>
          </div>
        </Card>
        {/* CHANGED (Round 73): the bet column is sticky on desktop — with a tall stage (a 9-floor
            tower, five loot-box reels) it follows the player down instead of ending in a bare
            patch of background, and it keeps its own constant height so rounds never stretch it. */}
        <div className="flex min-h-0 flex-col gap-4 lg:sticky lg:top-20 lg:self-start">{panel}</div>
      </div>
      {mobileBar}
      {mobileBar && <div aria-hidden className="mobile-play-bar-spacer h-24" />}
    </div>
  );
}

/**
 * Thumb-reachable action bar for the casino boards.
 *
 * Board games put the betting surface in the stage and the action button in a
 * side panel. On a phone that meant scrolling down to bet, back up to aim, then
 * down again to play. This bar keeps the current stake and primary action under
 * the player's thumb. Visibility is limited to touch-first viewports up to 1023 CSS px;
 * desktop mouse/trackpad browsers keep the desktop layout, even in narrow windows.
 */
export function MobilePlayBar({
  label,
  value,
  actionLabel,
  onAction,
  disabled = false,
  loading = false,
  secondary,
}: {
  label: string;
  value: string;
  actionLabel: string;
  onAction: () => void;
  disabled?: boolean;
  loading?: boolean;
  secondary?: React.ReactNode;
}) {
  return (
    <div className="mobile-play-bar fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#090b12]/95 shadow-[0_-12px_35px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[10px] font-medium uppercase tracking-wider text-white/40">{label}</div>
          <div className="truncate font-mono text-base font-black tabular-nums text-white">{value}</div>
        </div>
        {secondary}
        <Button
          variant="gold"
          size="lg"
          onClick={onAction}
          loading={loading}
          disabled={disabled}
          className="min-w-[8.5rem] max-w-[52vw] shrink-0 px-4"
        >
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}

/** Small secondary action used inside MobilePlayBar. */
export function MobileBarButton({
  children,
  onClick,
  active = false,
  disabled = false,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "min-h-11 shrink-0 rounded-xl border px-3 text-[11px] font-bold transition disabled:opacity-40",
        active
          ? "border-rose-300/60 bg-rose-500/20 text-rose-100"
          : "border-white/12 bg-white/[0.05] text-white/70 hover:bg-white/10 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

/** Balance line used on every bet panel (real wallet or the pretend demo one). */
export function BalanceLine({ balance, demo, th }: { balance: number | null; demo: boolean; th: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2">
      <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/45">
        {demo ? <FlaskConical className="h-3.5 w-3.5 text-gold" /> : <Coins className="h-3.5 w-3.5 text-gold" />}
        {demo ? (th ? "ยอดทดลอง" : "Demo balance") : th ? "ยอดพอยต์" : "Balance"}
      </span>
      <span className="font-mono text-sm font-bold tabular-nums text-white">
        {balance === null ? "…" : fmt(balance)}
      </span>
    </div>
  );
}

/** Segmented pill control (risk levels, difficulty, sides...). */
export function Seg<T extends string>({
  value,
  onChange,
  options,
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-white/[0.07] bg-black/25 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => {
            sfx.click();
            onChange(o.value);
          }}
          className={cn(
            "rounded-lg px-2 py-1.5 text-xs font-semibold transition",
            value === o.value ? "bg-violet text-white shadow-[0_4px_16px_-6px_#7c5cff]" : "text-white/50 hover:bg-white/[0.06] hover:text-white",
            disabled && "cursor-not-allowed opacity-50",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Recent rounds, same shape for real rows and locally simulated demo rows. */
export function ArcadeHistory({
  rows,
  th,
  detail,
}: {
  rows: RoundRow[];
  th: boolean;
  detail?: (row: RoundRow) => string;
}) {
  // CHANGED (Round 70): the card used to disappear the moment its list went empty, which made the
  // right-hand column collapse and the whole board reflow mid-play. An empty state keeps the
  // space (and tells a new player what the list is) instead of leaving a hole.
  //
  // CHANGED (Round 73): one fixed 13rem card in every state — the list scrolls inside it, so the
  // page height is identical before the first round and after fifty. The empty state is centred so
  // the box reads as "waiting" instead of as a hole in the layout.
  return (
    <Card className="flex h-[13rem] w-full shrink-0 flex-col p-4">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
        <History className="h-3.5 w-3.5" />
        {th ? "รอบล่าสุด" : "Recent rounds"}
      </div>
      {/* Bounded viewport: the list scrolls in place (~4 rows) instead of
          stretching the page taller with every round played. The card around it
          is fixed-height, so this can simply fill whatever is left. */}
      <div className="scroll-slim mt-3 flex min-h-0 flex-1 flex-col divide-y divide-white/[0.05] overflow-y-auto overscroll-contain pr-1">
        {rows.length === 0 && (
          <p className="m-auto py-4 text-center text-xs leading-5 text-white/30">
            {th ? "ยังไม่มีรอบที่เล่น — ประวัติจะขึ้นที่นี่หลังเล่นรอบแรก" : "No rounds yet — your history lands here after the first round."}
          </p>
        )}
        {rows.slice(0, 8).map((row, i) => {
          const net = Number(row.payout_value) - Number(row.stake_value);
          return (
            <div key={`${row.created_at}-${i}`} className="flex items-center gap-3 py-2 text-sm">
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", row.won ? "bg-emerald-400" : "bg-red-400/70")} />
              <span className="min-w-0 flex-1 truncate text-white/55">
                {detail ? detail(row) : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`}
              </span>
              <span
                className={cn(
                  "font-mono text-xs font-bold tabular-nums",
                  net > 0 ? "text-emerald-300" : net < 0 ? "text-red-300/80" : "text-white/40",
                )}
              >
                {net > 0 ? `+${fmt(net)}` : fmt(net)}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** The win/lose banner that flashes over a stage when a round settles. */
export function ResultBanner({ won, text, sub }: { won: boolean | null; text: string; sub?: string }) {
  if (won === null) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center px-4">
      <div
        className={cn(
          "animate-[arcade-pop_0.35s_ease-out] rounded-2xl border px-5 py-2.5 text-center backdrop-blur-md",
          won
            ? "border-emerald-300/30 bg-emerald-500/[0.13] shadow-[0_0_44px_-10px_#34d39988]"
            : "border-red-300/25 bg-red-500/[0.10] shadow-[0_0_44px_-12px_#f8717188]",
        )}
      >
        <div className={cn("font-display text-lg font-extrabold leading-tight", won ? "text-emerald-200" : "text-red-200")}>
          {text}
        </div>
        {sub && <div className="text-xs text-white/55">{sub}</div>}
      </div>
      <style>{`@keyframes arcade-pop { from { opacity: 0; transform: translateY(-8px) scale(0.96); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
