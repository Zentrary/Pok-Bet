"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Coins, FlaskConical, Gift, PackageOpen, Sparkles } from "lucide-react";
import { ArcadeHistory, ResultBanner, ResultSummary, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { useAuth, useToast } from "@/components/providers";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { boxName } from "@/lib/lootbox-name";
import { imageGuards, useDevtoolsGuard } from "@/lib/use-devtools-guard";
import { usePageTitle } from "@/components/page-title";
import type { LootBox, LootItem } from "@/lib/lootbox-types";
import { isBigDrop, rarityInfo } from "@/lib/loot-rarity";
import { sfx } from "@/lib/sound";
import { REEL_EASE, spinTicker } from "@/lib/wheel-audio";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

/**
 * Loot boxes (Round 64) — CS-style case opening for points. The boxes and their
 * contents live in `tcg_loot_boxes` / `tcg_loot_items` (admin-created in the
 * back office); this lobby renders whatever is live. One RPC commits the
 * weighted draw, then the reel spins down onto the committed item while tick
 * sounds count the tiles past the needle. The item's point value is credited
 * back the moment the reel stops — the balance never moves mid-spin, so the
 * reel can never be spoiled early (Round-63 rule). Demo draws locally with the
 * same weights.
 */

// Types moved to @/lib/lootbox-types (shared with the admin editor) and re-exported here so
// every existing `import { type LootBox } from "@/components/games/lootbox-game"` keeps working.
export type { LootBox, LootItem } from "@/lib/lootbox-types";

const TILE_W = 104;
const TILE_GAP = 8;
const TILE_STEP = TILE_W + TILE_GAP;
const STRIP_LEN = 50;
const WIN_INDEX = 44;
const SPIN_MS = 5800;

// CHANGED (Round 73): a batch no longer shrinks itself into small side-by-side tiles. Every box is
// a full-width reel stacked top to bottom (labelled "กล่องที่ N") using the same ItemTile as a single
// open — one box per row, exactly like opening one, and a little quicker to glide than 5.8s.
const LANE_MS = 4600;

function weightedPick(items: LootItem[]): LootItem {
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  let roll = Math.random() * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function ItemTile({ item, landed, dim }: { item: LootItem; landed?: boolean; dim?: boolean }) {
  const info = rarityInfo(item.rarity);
  return (
    <div
      className={cn(
        "relative flex h-[8.25rem] w-[6.5rem] shrink-0 flex-col overflow-hidden rounded-xl border bg-[#0d1017] transition-all duration-300",
        landed ? "z-10 scale-[1.07] border-white/60" : "border-white/[0.08]",
        dim && !landed && "opacity-45 saturate-50",
      )}
      style={landed ? { boxShadow: `0 0 42px -6px ${info.color}aa, inset 0 0 24px ${info.color}33` } : undefined}
    >
      <div className="flex h-[4.9rem] items-center justify-center bg-black p-1.5">
        {item.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image_url}
            alt={item.name}
            className="h-full w-full select-none object-contain"
            {...imageGuards}
          />
        ) : (
          <Gift className="h-10 w-10 text-white/25" />
        )}
      </div>
      <div className="px-1.5 pb-1 text-center">
        <div className="truncate text-[10px] font-semibold leading-4 text-white/85">{item.name}</div>
        <div className="font-mono text-[10px] font-bold tabular-nums text-gold">{fmt(item.value_points)}</div>
      </div>
      <div className="h-1 w-full" style={{ background: info.color }} />
    </div>
  );
}

export function LootboxGame({ slug, initialName }: { slug: string; initialName?: string | null }) {
  const { lang } = useI18n();
  // Inspector open? Veil the board only — see src/lib/use-devtools-guard.ts.
  const inspected = useDevtoolsGuard();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("lootbox", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  // One box per page (its own game): the hub links straight here by slug.
  const [box, setBox] = useState<LootBox | null>(null);
  usePageTitle(box ? boxName(box, th) : null);
  const [notFound, setNotFound] = useState(false);
  const [items, setItems] = useState<LootItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);

  const [strip, setStrip] = useState<LootItem[]>([]);
  const [offset, setOffset] = useState(0);
  const [landedIdx, setLandedIdx] = useState(-1);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<LootItem | null>(null);
  // CHANGED (Round 70): a box can be opened several times in one go, so the board keeps the
  // whole batch and shows a summary plate for it.
  const [batch, setBatch] = useState<LootItem[]>([]);
  // CHANGED (Round 71): one reel per box in a batch.
  const [lanes, setLanes] = useState<LootItem[][]>([]);
  const [laneOffsets, setLaneOffsets] = useState<number[]>([]);
  const [laneLanded, setLaneLanded] = useState(false);
  const [runId, setRunId] = useState(0);
  const [qty, setQty] = useState(1);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);

  const reelRef = useRef<HTMLDivElement | null>(null);
  const laneRefs = useRef<Array<HTMLDivElement | null>>([]);
  const laneTimer = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const laneAudioStops = useRef<Array<() => void>>([]);
  const resultSoundTimer = useRef<number | null>(null);
  const tickIdx = useRef(0);
  const operationKey = useRef<string | null>(null);
  const pendingBalance = useRef<number | undefined>(undefined);

  const totalWeight = useMemo(() => items.reduce((sum, i) => sum + i.weight, 0), [items]);
  const balance = demo ? demoWallet.balance : wallet;
  const price = box ? Number(box.price_points) : 0;
  const totalCost = price * qty;
  const canOpen =
    Boolean(box) &&
    items.length > 0 &&
    config.lootbox_enabled &&
    !configLoading &&
    !spinning &&
    (demo
      ? demoWallet.balance >= totalCost
      : Boolean(profile) && (wallet === null || wallet >= totalCost));

  // ── data ────────────────────────────────────────────────────────────────
  useEffect(() => {
    void supabase
      .from("tcg_loot_boxes")
      .select("id,slug,name,name_th,name_en,image_url,description,price_points,is_active,sort_order")
      .eq("slug", slug)
      .eq("is_active", true)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) {
          setNotFound(true);
          return;
        }
        setBox(data as LootBox);
      });
  }, [slug]);

  const loadItems = useCallback(async (id: string) => {
    setItemsLoading(true);
    const { data } = await supabase
      .from("tcg_loot_items")
      .select("id,box_id,name,image_url,rarity,weight,value_points,sort_order")
      .eq("box_id", id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    setItemsLoading(false);
    const list = (data as LootItem[] | null) ?? [];
    setItems(list);
    // idle reel: the pool on display, shuffled, waiting for the first open
    if (list.length > 0) {
      const idle: LootItem[] = [];
      for (let i = 0; i < STRIP_LEN; i++) idle.push(weightedPick(list));
      setStrip(idle);
      setOffset(0);
      setLandedIdx(-1);
      setResult(null);
    }
  }, []);

  useEffect(() => {
    if (box) void Promise.resolve().then(() => loadItems(box.id));
  }, [box, loadItems]);

  // ── the spin ────────────────────────────────────────────────────────────
  const settle = useCallback(
    (won: LootItem, stakeValue: number, wonItems: LootItem[]) => {
      setSpinning(false);
      setLandedIdx(WIN_INDEX);
      setResult(won);
      setBatch(wonItems);
      const payout = wonItems.reduce((sum, item) => sum + item.value_points, 0);
      const profit = payout - stakeValue;
      const big = wonItems.some((item) => isBigDrop(item.rarity, item.value_points, price));
      // Let the reel's stop clunk land before the result jingle.
      if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
      resultSoundTimer.current = window.setTimeout(() => {
        if (profit >= 0) sfx.win(big);
        else sfx.land(false);
      }, 120);
      setBanner({
        won: profit >= 0,
        text:
          wonItems.length > 1
            ? `${th ? "เปิด" : "Opened"} ${wonItems.length} ${th ? "กล่อง" : "boxes"}`
            : won.name,
        sub:
          wonItems.length > 1
            ? `${fmt(payout)} ${th ? "พอยต์ · สุทธิ" : "points · net"} ${profit >= 0 ? "+" : ""}${fmt(profit)}`
            : profit >= 0
              ? `+${fmt(won.value_points)} ${th ? "พอยต์เข้ากระเป๋า" : "points credited"}`
              : `${fmt(won.value_points)} ${th ? "พอยต์ · สุทธิ" : "points · net"} ${fmt(profit)}`,
      });
      if (demo) {
        if (payout > 0) demoWallet.gain(payout);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won: payout >= stakeValue,
              stake_value: stakeValue,
              payout_value: payout,
              detail: {
                box_name: box ? boxName(box, th) : "",
                qty: wonItems.length,
                item: { name: won.name, rarity: won.rarity, value_points: won.value_points },
              },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof pendingBalance.current === "number") setWallet(pendingBalance.current);
        pendingBalance.current = undefined;
        // keep the list on screen while the round lands, then look once more
        void reloadHistory({ keepOnEmpty: true });
        window.setTimeout(() => void reloadHistory({ keepOnEmpty: true }), 1200);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [demo, th, box && boxName(box, th), price, reloadHistory, demoWallet, setWallet],
  );

  const spinTo = useCallback(
    (winner: LootItem, stakeValue: number, results: LootItem[] = [winner]) => {
      if (items.length === 0) return;
      const next: LootItem[] = [];
      for (let i = 0; i < STRIP_LEN; i++) next.push(weightedPick(items));
      next[WIN_INDEX] = winner;
      // a single open goes back to the big reel — a leftover batch must not stay on screen
      for (const stop of laneAudioStops.current) stop();
      laneAudioStops.current = [];
      setLanes([]);
      setLaneLanded(false);
      setStrip(next);
      setLandedIdx(-1);
      setResult(null);
      setOffset(0);
      setSpinning(true);
      sfx.open();

      const width = reelRef.current?.clientWidth ?? 600;
      const jitter = (Math.random() * 0.56 - 0.28) * TILE_W;
      const target = Math.max(0, WIN_INDEX * TILE_STEP + TILE_W / 2 - width / 2 + jitter);
      tickIdx.current = 0;
      const started = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / SPIN_MS);
        const eased = 1 - Math.pow(1 - t, 4);
        const current = target * eased;
        setOffset(current);
        const idx = Math.floor((current + width / 2) / TILE_STEP);
        if (idx !== tickIdx.current) {
          tickIdx.current = idx;
          if (t < 0.985) sfx.tick();
        }
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }
        setOffset(target);
        sfx.wheelStop();
        settle(winner, stakeValue, results);
      };
      // two frames so the strip paints at offset 0 before the glide starts
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(step);
      });
    },
    [items, settle],
  );

  // CHANGED (Round 71): every box in the batch gets its own reel and lands on its own drop.
  const spinBatch = useCallback(
    (results: LootItem[], stakeValue: number) => {
      if (items.length === 0) {
        settle(results[results.length - 1], stakeValue, results);
        return;
      }
      const strips = results.map((winner) => {
        const next: LootItem[] = [];
        for (let i = 0; i < STRIP_LEN; i++) next.push(weightedPick(items));
        next[WIN_INDEX] = winner;
        return next;
      });
      setRunId((n) => n + 1);
      setLanes(strips);
      setLaneOffsets(strips.map(() => 0));
      setLaneLanded(false);
      setResult(null);
      setBanner(null);
      setSpinning(true);
      sfx.open();
      // two frames so every lane paints at offset 0 before the glide starts
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const targets = strips.map((_, i) => {
            const w = laneRefs.current[i]?.clientWidth ?? 300;
            const jitter = (Math.random() * 0.5 - 0.25) * TILE_W;
            return Math.max(0, WIN_INDEX * TILE_STEP + TILE_W / 2 - w / 2 + jitter);
          });
          setLaneOffsets(targets);

          // Each lane uses the same easing as its CSS transition; a tick fires
          // exactly when a tile boundary crosses that lane's centre needle.
          for (const stop of laneAudioStops.current) stop();
          let lastTick = 0;
          const tick = () => {
            const now = performance.now();
            if (now - lastTick < 32) return;
            lastTick = now;
            sfx.tick();
          };
          laneAudioStops.current = targets.map((target, i) => {
            const w = laneRefs.current[i]?.clientWidth ?? 300;
            return spinTicker({
              durationMs: LANE_MS,
              positionAt: (t) => (target * REEL_EASE(t) + w / 2) / TILE_STEP,
              onTick: tick,
              onStop: i === 0 ? () => sfx.wheelStop() : () => {},
            });
          });
        });
      });
      if (laneTimer.current) window.clearTimeout(laneTimer.current);
      laneTimer.current = window.setTimeout(() => {
        setLaneLanded(true);
        settle(results[results.length - 1], stakeValue, results);
      }, LANE_MS + 160);
    },
    [items, settle],
  );

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (laneTimer.current) window.clearTimeout(laneTimer.current);
      if (resultSoundTimer.current) window.clearTimeout(resultSoundTimer.current);
      for (const stop of laneAudioStops.current) stop();
    },
    [],
  );

  const openBox = async () => {
    if (!canOpen || !box) return;
    setBanner(null);
    setBatch([]);
    const runs = qty;
    if (demo) {
      // Demo: draw locally, then spend once for the whole batch.
      const results: LootItem[] = Array.from({ length: runs }, () => weightedPick(items));
      demoWallet.spend(price * runs);
      if (runs > 1) spinBatch(results, price * results.length);
      else spinTo(results[0], price, results);
      return;
    }
    // Real: one RPC per box, each with its own idempotency key, so a batch is just N normal
    // opens. If one fails mid-batch the boxes that already settled still get shown.
    const base = operationKey.current ?? uid();
    operationKey.current = base;
    const results: LootItem[] = [];
    let lastBalance: number | undefined;
    for (let i = 0; i < runs; i++) {
      const { data, error } = await supabase.rpc("tcg_loot_open", {
        p_box_id: box.id,
        p_idem: runs === 1 ? base : `${base}-${i + 1}`,
        p_legal_confirmed: true,
      });
      if (error) {
        push(arcadeError(error, th), "error");
        sfx.error();
        break;
      }
      const payload = data as {
        item: { id: string; name: string; image_url: string; rarity: string; value_points: number };
        balance?: number;
      };
      results.push(
        items.find((item) => item.id === payload.item.id) ?? {
          id: payload.item.id,
          box_id: box.id,
          name: payload.item.name,
          image_url: payload.item.image_url,
          rarity: payload.item.rarity,
          weight: 0,
          value_points: Number(payload.item.value_points),
          sort_order: 0,
        },
      );
      if (typeof payload.balance === "number") lastBalance = payload.balance;
    }
    operationKey.current = null;
    if (results.length === 0) return;
    pendingBalance.current = lastBalance;
    if (results.length > 1) spinBatch(results, price * results.length);
    else spinTo(results[0], price, results);
  };

  // ── render ──────────────────────────────────────────────────────────────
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
            <h1 className="font-display text-2xl font-extrabold leading-tight sm:text-3xl">
              {box ? boxName(box, th) : initialName ?? (th ? "กล่องสุ่ม" : "Loot box")}
            </h1>
            <p className="mt-0.5 text-sm text-white/40">
              {th ? "เปิดกล่องสไตล์เคส ไอเทมที่ได้แลกเป็นพอยต์คืนทันที" : "CS-style case opening — every drop pays its value back in points"}
            </p>
          </div>
        </div>
        <PlayModeToggle th={th} />
      </div>

      {notFound ? (
        <Card className="mt-6 flex items-center gap-3 p-5 text-sm text-white/55">
          <PackageOpen className="h-5 w-5 shrink-0 text-white/35" />
          <span>
            {th ? "ไม่พบกล่องนี้ หรือกล่องถูกปิดขายแล้ว" : "This box was not found, or it is off sale."}{" "}
            <Link href="/games" className="font-semibold text-violet-200 underline underline-offset-2">
              {th ? "กลับไปหน้าเกม" : "Back to games"}
            </Link>
          </span>
        </Card>
      ) : !box ? (
        <p className="mt-6 py-4 text-sm text-white/40">{th ? "กำลังโหลดกล่อง…" : "Loading box…"}</p>
      ) : null}

      {box && (
        <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* opening board — hugs its own content so a short single-open board never shows a dead
              band under the reel; the sticky bet column sits beside it */}
          <Card className="relative self-start overflow-hidden p-0 lg:col-start-1 lg:row-start-1">
            {inspected && (
              <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-[#07080b]/92 px-6 text-center backdrop-blur-md">
                <PackageOpen className="h-6 w-6 text-gold/70" />
                <p className="text-sm font-semibold text-white/85">
                  {th ? "ปิดเครื่องมือนักพัฒนาเพื่อเล่นต่อ" : "Close developer tools to keep playing"}
                </p>
                <p className="max-w-xs text-[11px] leading-relaxed text-white/40">
                  {th
                    ? "ผลการเปิดกล่องถูกสุ่มบนเซิร์ฟเวอร์ ไม่ได้อยู่ในหน้านี้ — การดูโค้ดจึงไม่ช่วยให้รู้ผลก่อน"
                    : "Every roll is committed server-side, so reading the page cannot reveal an outcome."}
                </p>
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-0"
              style={{ background: "radial-gradient(circle at 50% 0%, rgba(124,92,255,0.16), transparent 55%), radial-gradient(circle at 50% 120%, rgba(245,194,75,0.08), transparent 55%)" }}
            />
            {/* For a batch, put the result beside its summary below the reels. */}
            <ResultBanner className="px-3 pt-3" won={lanes.length > 1 ? null : banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

            {/* CHANGED (Round 73): one full-width reel per box, stacked top to bottom and labelled
                "กล่องที่ N" — no more half-size side-by-side lanes, so a 5-box batch reads exactly
                like five single opens in a row. */}
            {lanes.length > 1 ? (
              <div className="relative px-3 pb-1 pt-4">
                <div className="flex flex-col gap-3">
                  {lanes.map((strip, li) => (
                    <div
                      key={`${runId}-${li}`}
                      ref={(el) => {
                        laneRefs.current[li] = el;
                      }}
                      className={cn(
                        "relative overflow-hidden rounded-xl border bg-black/30 transition-colors duration-300",
                        laneLanded ? "border-white/20" : "border-white/[0.08]",
                      )}
                    >
                      <span className="pointer-events-none absolute left-2.5 top-2 z-30 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white/70">
                        {th ? `กล่องที่ ${li + 1}` : `Box ${li + 1}`}
                      </span>
                      <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-[3px] -translate-x-1/2 bg-gradient-to-b from-gold via-amber-300 to-gold shadow-[0_0_16px_rgba(245,194,75,0.8)]" />
                      <div
                        className="flex py-3 will-change-transform"
                        style={{
                          gap: TILE_GAP,
                          transform: `translateX(${-(laneOffsets[li] ?? 0)}px)`,
                          transition: laneOffsets[li] ? `transform ${LANE_MS}ms cubic-bezier(0.12,0.86,0.14,1)` : undefined,
                        }}
                      >
                        {strip.map((item, i) => (
                          <ItemTile key={`${item.id}-${i}`} item={item} landed={laneLanded && i === WIN_INDEX} dim={laneLanded} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
            <div className="relative mt-3">
              <div className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-[3px] -translate-x-1/2 bg-gradient-to-b from-gold via-amber-300 to-gold shadow-[0_0_16px_rgba(245,194,75,0.8)]" />
              <div className="pointer-events-none absolute inset-y-0 left-1/2 top-[-6px] z-20 -translate-x-1/2">
                <div className="h-0 w-0 border-x-[7px] border-t-[9px] border-x-transparent border-t-gold" />
              </div>
              <div
                ref={reelRef}
                className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]"
              >
                <div
                  className="flex py-3 will-change-transform"
                  style={{ gap: TILE_GAP, transform: `translateX(${-offset}px)`, paddingLeft: 0 }}
                >
                  {strip.map((item, i) => (
                    <ItemTile key={`${item.id}-${i}`} item={item} landed={i === landedIdx} dim={landedIdx >= 0} />
                  ))}
                  {strip.length === 0 && (
                    <div className="flex h-[8.25rem] w-full items-center justify-center text-sm text-white/35">
                      {itemsLoading ? (th ? "กำลังโหลดไอเทม…" : "Loading items…") : th ? "กล่องนี้ยังไม่มีไอเทม" : "This box has no items yet"}
                    </div>
                  )}
                </div>
              </div>
            </div>
            )}

            {/* result plate — the batch summary below already carries the numbers */}
            <div
              className={cn(
                "relative flex items-center justify-center px-4 pb-5",
                lanes.length > 1 ? "pt-1" : "min-h-[4.5rem]",
              )}
            >
              {lanes.length > 1 ? null : result ? (
                <div className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-black/30 px-4 py-2.5">
                  <Sparkles className="h-4 w-4 shrink-0" style={{ color: rarityInfo(result.rarity).color }} />
                  <div className="text-sm">
                    <span className="font-bold text-white">{result.name}</span>{" "}
                    <span style={{ color: rarityInfo(result.rarity).color }}>{rarityInfo(result.rarity).label[th ? 0 : 1]}</span>
                    <span className="text-white/40"> · </span>
                    <span className="font-mono font-bold tabular-nums text-gold">+{fmt(result.value_points)}</span>
                    <span className={cn("ml-2 font-mono text-xs font-bold tabular-nums", result.value_points - price >= 0 ? "text-emerald-300" : "text-red-300/80")}>
                      ({result.value_points - price >= 0 ? "+" : ""}
                      {fmt(result.value_points - price)})
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-white/35">
                  {spinning ? (th ? "กำลังหมุน…" : "Rolling…") : th ? "กดเปิดกล่อง แล้วลุ้นให้เข็มหยุดที่ไอเทมแรร์" : "Hit open and watch the needle hunt for a rare drop"}
                </p>
              )}
            </div>

            {/* CHANGED (Round 70): every box in a multi-open gets its own row of the same size, so
                opening 5 boxes at once shows all five drops instead of only the last spin. */}
            {batch.length > 1 && (
              <div className="relative border-t border-white/[0.06] px-4 py-3">
                <ResultBanner won={banner?.won ?? null} text={banner?.text ?? ""} sub={banner?.sub} />
                <div className="flex flex-wrap items-center gap-1.5">
                  {batch.map((item, i) => {
                    const info = rarityInfo(item.rarity);
                    return (
                      <span
                        key={`${item.id}-${i}`}
                        className="inline-flex h-7 max-w-[12rem] items-center gap-1.5 rounded-lg border px-2 text-[11px]"
                        style={{ borderColor: `${info.color}44`, background: `${info.color}0f` }}
                      >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: info.color }} />
                        <span className="truncate text-white/80">{item.name}</span>
                        <span className="shrink-0 font-mono font-bold tabular-nums text-gold">{fmt(item.value_points)}</span>
                      </span>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-white/45">
                  <span>
                    {batch.length} {th ? "กล่อง" : "boxes"} · {fmt(price * batch.length)} {th ? "พอยต์" : "pts"}
                  </span>
                  <span className="font-mono text-xs font-bold tabular-nums">
                    {(() => {
                      const net = batch.reduce((sum, item) => sum + item.value_points, 0) - price * batch.length;
                      return (
                        <span className={net >= 0 ? "text-emerald-300" : "text-red-300/85"}>
                          {th ? "สุทธิ" : "Net"} {net >= 0 ? "+" : ""}
                          {fmt(net)}
                        </span>
                      );
                    })()}
                  </span>
                </div>
              </div>
            )}
          </Card>

          {/* side panel — sticky on desktop so a five-reel batch never strands it */}
          <div className="flex min-h-0 flex-col gap-4 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
            <Card className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/45">
                  {demo ? <FlaskConical className="h-3.5 w-3.5 text-gold" /> : <Coins className="h-3.5 w-3.5 text-gold" />}
                  {demo ? (th ? "ยอดทดลอง" : "Demo balance") : th ? "ยอดพอยต์" : "Balance"}
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-white">{balance === null ? "…" : fmt(balance)}</span>
              </div>
              <ResultSummary result={banner} className="lg:hidden" />
              {(demo || profile) && config.lootbox_enabled && !configLoading && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-white/45">{th ? "จำนวนกล่องต่อครั้ง" : "Boxes per open"}</span>
                    <div className="flex overflow-hidden rounded-lg border border-white/12">
                      {/* CHANGED (Round 73): five boxes is the ceiling now — six reels stacked in
                          one column is more scrolling than fun. */}
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setQty(n)}
                          disabled={spinning}
                          className={cn(
                            // 44px tall on touch screens: at py-1.5 these chips were 29px, well
                            // under the iOS hit-target minimum, and they are the control a
                            // player taps most often mid-session.
                            "px-2.5 py-1.5 font-mono text-[11px] font-bold transition disabled:opacity-50 sm:min-h-0 sm:py-1.5 max-sm:min-h-11 max-sm:px-3.5",
                            qty === n ? "bg-violet text-white" : "text-white/50 hover:bg-white/5 hover:text-white",
                          )}
                          aria-pressed={qty === n}
                        >
                          ×{n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-gold/20 bg-gold/[0.06] px-3 py-2">
                    <span className="text-[11px] text-white/50">
                      {fmt(price)} × {qty} {th ? "กล่อง" : "boxes"}
                    </span>
                    <span className="font-mono text-sm font-extrabold tabular-nums text-gold">
                      {fmt(totalCost)} <span className="text-[10px] font-semibold text-gold/70">{th ? "พอยต์" : "pts"}</span>
                    </span>
                  </div>
                  {balance !== null && balance < totalCost && !demo && (
                    <p className="text-center text-[11px] text-red-300/80">
                      {th ? "พอยต์ไม่พอสำหรับจำนวนนี้" : "Not enough points for this many boxes"}
                    </p>
                  )}
                </>
              )}
              {!config.lootbox_enabled && !configLoading ? (
                <p className="rounded-xl border border-amber-300/25 bg-amber-400/[0.07] px-3 py-2.5 text-center text-sm text-amber-200/85">
                  {th ? "กล่องสุ่มปิดชั่วคราว" : "Loot boxes are temporarily closed"}
                </p>
              ) : !demo && !profile ? (
                <p className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5 text-center text-sm text-white/55">
                  {th ? "เข้าสู่ระบบเพื่อเล่นด้วยพอยต์จริง หรือสลับเป็นโหมดทดลอง" : "Sign in to play for real points, or switch to demo mode"}
                </p>
              ) : (
                <Button onClick={openBox} disabled={!canOpen} className="w-full">
                  {spinning
                    ? th ? "กำลังเปิด…" : "Opening…"
                    : `${th ? "เปิด" : "Open"} ${qty > 1 ? `${qty} ${th ? "กล่อง" : "boxes"}` : th ? "กล่อง" : "box"} · ${fmt(totalCost)} ${th ? "พอยต์" : "pts"}`}
                </Button>
              )}
              {demo && (
                <p className="text-center text-[11px] text-white/35">
                  {th ? "โหมดทดลอง: สุ่มจากน้ำหนักจริงของกล่อง ไม่ใช้พอยต์จริง" : "Demo: drawn with the box's real weights, no real points"}
                </p>
              )}
              {/* Round 75: the disclosure line the brief asks for — every drop pays out game points
                  only, and the product artwork is a rendered illustration rather than a photo of a
                  real item, so nobody reads the shelf as a shop. */}
              <p className="text-center text-[11px] leading-relaxed text-white/30">
                {th
                  ? "พอยต์ในเกมล้วน ไม่มีการจัดส่งของจริง · ภาพสินค้าเป็นภาพจำลองที่สร้างด้วย AI"
                  : "Game points only — nothing is shipped · Item artwork is AI-generated illustration"}
              </p>
              <ConfigWarning show={usingDefaults} th={th} />
            </Card>
            <ArcadeHistory
              rows={demo ? demoRounds : history}
              th={th}
              detail={(row) => {
                const d = row.detail as { box_name?: string; qty?: number; item?: { name?: string; value_points?: number } } | null;
                if (d?.qty && d.qty > 1) return `${d.box_name ?? ""} × ${d.qty}`;
                return d?.item?.name ? `${d.box_name ?? ""} → ${d.item.name}` : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
              }}
            />
          </div>

          {/* CHANGED (Round 73): the contents shelf moved into the left column, right under the
              board — it used to sit below the whole two-column block, which left a tall band of
              empty page under the board while the bet panel ran on beside it. */}
          {box && items.length > 0 && (
        <div className="lg:col-start-1 lg:row-start-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-extrabold">{th ? "ไอเทมในกล่องนี้" : "What's inside"}</h3>
            <span className="text-[11px] text-white/30">
              {items.length} {th ? "ชิ้น · โอกาสคิดจากน้ำหนักจริงที่เซิร์ฟเวอร์ใช้สุ่ม" : "items · odds from the exact weights the server draws with"}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {[...items]
              .sort((a, b) => b.value_points - a.value_points)
              .map((item) => {
                const info = rarityInfo(item.rarity);
                const chance = totalWeight > 0 ? (item.weight / totalWeight) * 100 : 0;
                return (
                  <div key={item.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d1017]">
                    <div className="flex aspect-square items-center justify-center bg-black p-2.5">
                      {item.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                      src={item.image_url}
                      alt={item.name}
                      className="h-full w-full select-none object-contain"
                      loading="lazy"
                      {...imageGuards}
                    />
                      ) : (
                        <Gift className="h-10 w-10 text-white/25" />
                      )}
                    </div>
                    <div className="px-2.5 pb-2.5">
                      <div className="truncate text-xs font-semibold text-white/85">{item.name}</div>
                      <div className="mt-0.5 flex items-center justify-between">
                        <span className="text-[10px] font-semibold" style={{ color: info.color }}>
                          {info.label[th ? 0 : 1]}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-white/40">{chance.toFixed(2)}%</span>
                      </div>
                      <div className="font-mono text-xs font-bold tabular-nums text-gold">{fmt(item.value_points)} {th ? "พอยต์" : "pts"}</div>
                    </div>
                    <div className="h-1 w-full" style={{ background: info.color }} />
                  </div>
                );
              })}
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  );
}

/** /games/lootbox with no slug: send the player to the first live box. */
export function LootboxIndexRedirect() {
  const { lang } = useI18n();
  const th = lang === "th";
  const router = useRouter();
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    void supabase
      .from("tcg_loot_boxes")
      .select("slug")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(1)
      .then(({ data }) => {
        const first = (data as { slug: string }[] | null)?.[0];
        if (first) router.replace(`/games/lootbox/${first.slug}`);
        else setEmpty(true);
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
      {empty ? (
        <Card className="flex items-center gap-3 p-5 text-sm text-white/55">
          <PackageOpen className="h-5 w-5 shrink-0 text-white/35" />
          <span>
            {th ? "ยังไม่มีกล่องเปิดขายตอนนี้" : "No boxes are on sale right now."}{" "}
            <Link href="/games" className="font-semibold text-violet-200 underline underline-offset-2">
              {th ? "กลับไปหน้าเกม" : "Back to games"}
            </Link>
          </span>
        </Card>
      ) : (
        <p className="text-sm text-white/40">{th ? "กำลังพาไปกล่องล่าสุด…" : "Taking you to the latest box…"}</p>
      )}
    </div>
  );
}
