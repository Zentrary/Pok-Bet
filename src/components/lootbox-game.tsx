"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Coins, FlaskConical, Gift, PackageOpen, Sparkles } from "lucide-react";
import { ArcadeHistory, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { PlayModeToggle } from "@/components/play-mode-toggle";
import { useAuth, useToast } from "@/components/providers";
import { ConfigWarning } from "@/components/stake-builder";
import { Button, Card } from "@/components/ui";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { isBigDrop, rarityInfo } from "@/lib/loot-rarity";
import { sfx } from "@/lib/sound";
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

export type LootBox = {
  id: string;
  slug: string;
  name: string;
  image_url: string;
  description: string;
  price_points: number;
  is_active: boolean;
  sort_order: number;
};

export type LootItem = {
  id: string;
  box_id: string;
  name: string;
  image_url: string;
  rarity: string;
  weight: number;
  value_points: number;
  sort_order: number;
};

const TILE_W = 104;
const TILE_GAP = 8;
const TILE_STEP = TILE_W + TILE_GAP;
const STRIP_LEN = 50;
const WIN_INDEX = 44;
const SPIN_MS = 5800;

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
      <div className="flex min-h-0 flex-1 items-center justify-center p-1.5">
        {item.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image_url} alt={item.name} className="max-h-full max-w-full object-contain" draggable={false} />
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

export function LootboxGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading, usingDefaults } = useGameConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: history, reload: reloadHistory } = useRoundHistory("lootbox", profile?.id ?? null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);

  const [boxes, setBoxes] = useState<LootBox[] | null>(null);
  const [boxId, setBoxId] = useState<string | null>(null);
  const [items, setItems] = useState<LootItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);

  const [strip, setStrip] = useState<LootItem[]>([]);
  const [offset, setOffset] = useState(0);
  const [landedIdx, setLandedIdx] = useState(-1);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<LootItem | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);

  const reelRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const tickIdx = useRef(0);
  const operationKey = useRef<string | null>(null);
  const pendingBalance = useRef<number | undefined>(undefined);

  const box = useMemo(() => boxes?.find((b) => b.id === boxId) ?? null, [boxes, boxId]);
  const totalWeight = useMemo(() => items.reduce((sum, i) => sum + i.weight, 0), [items]);
  const balance = demo ? demoWallet.balance : wallet;
  const price = box ? Number(box.price_points) : 0;
  const canOpen =
    Boolean(box) &&
    items.length > 0 &&
    config.lootbox_enabled &&
    !configLoading &&
    !spinning &&
    (demo ? demoWallet.balance >= price : Boolean(profile) && (wallet === null || wallet >= price));

  // ── data ────────────────────────────────────────────────────────────────
  useEffect(() => {
    void supabase
      .from("tcg_loot_boxes")
      .select("id,slug,name,image_url,description,price_points,is_active,sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        const list = ((data as LootBox[] | null) ?? []).filter((b) => b.is_active);
        setBoxes(list);
        setBoxId((cur) => cur ?? list[0]?.id ?? null);
      });
  }, []);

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
    if (boxId) void Promise.resolve().then(() => loadItems(boxId));
  }, [boxId, loadItems]);

  // ── the spin ────────────────────────────────────────────────────────────
  const settle = useCallback(
    (won: LootItem, stakeValue: number) => {
      setSpinning(false);
      setLandedIdx(WIN_INDEX);
      setResult(won);
      const profit = won.value_points - stakeValue;
      const big = isBigDrop(won.rarity, won.value_points, stakeValue);
      if (profit >= 0) sfx.win(big);
      else sfx.land(false);
      setBanner({
        won: profit >= 0,
        text: won.name,
        sub:
          profit >= 0
            ? `+${fmt(won.value_points)} ${th ? "พอยต์เข้ากระเป๋า" : "points credited"}`
            : `${fmt(won.value_points)} ${th ? "พอยต์ (ขาดทุน" : "points (net"} ${fmt(profit)}${th ? ")" : ")"}`,
      });
      if (demo) {
        if (won.value_points > 0) demoWallet.gain(won.value_points);
        setDemoRounds((r) =>
          [
            {
              created_at: new Date().toISOString(),
              won: won.value_points >= stakeValue,
              stake_value: stakeValue,
              payout_value: won.value_points,
              detail: { box_name: box?.name ?? "", item: { name: won.name, rarity: won.rarity, value_points: won.value_points } },
            } as RoundRow,
            ...r,
          ].slice(0, 8),
        );
      } else {
        if (typeof pendingBalance.current === "number") setWallet(pendingBalance.current);
        pendingBalance.current = undefined;
        void reloadHistory();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [demo, th, box?.name],
  );

  const spinTo = useCallback(
    (winner: LootItem, stakeValue: number) => {
      if (items.length === 0) return;
      const next: LootItem[] = [];
      for (let i = 0; i < STRIP_LEN; i++) next.push(weightedPick(items));
      next[WIN_INDEX] = winner;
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
        settle(winner, stakeValue);
      };
      // two frames so the strip paints at offset 0 before the glide starts
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(step);
      });
    },
    [items, settle],
  );

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const openBox = async () => {
    if (!canOpen || !box) return;
    setBanner(null);
    if (demo) {
      demoWallet.spend(price);
      spinTo(weightedPick(items), price);
      return;
    }
    const idem = operationKey.current ?? uid();
    operationKey.current = idem;
    const { data, error } = await supabase.rpc("tcg_loot_open", {
      p_box_id: box.id,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    if (error) {
      push(arcadeError(error, th), "error");
      sfx.error();
      return;
    }
    operationKey.current = null;
    const payload = data as {
      item: { id: string; name: string; image_url: string; rarity: string; value_points: number };
      balance?: number;
    };
    const wonItem: LootItem =
      items.find((i) => i.id === payload.item.id) ?? {
        id: payload.item.id,
        box_id: box.id,
        name: payload.item.name,
        image_url: payload.item.image_url,
        rarity: payload.item.rarity,
        weight: 0,
        value_points: Number(payload.item.value_points),
        sort_order: 0,
      };
    pendingBalance.current = typeof payload.balance === "number" ? payload.balance : undefined;
    spinTo(wonItem, price);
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
              {th ? "กล่องสุ่มสมบัติ" : "Loot boxes"}
            </h1>
            <p className="mt-0.5 text-sm text-white/40">
              {th ? "เปิดกล่องสไตล์เคส ไอเทมที่ได้แลกเป็นพอยต์คืนทันที" : "CS-style case opening — every drop pays its value back in points"}
            </p>
          </div>
        </div>
        <PlayModeToggle th={th} />
      </div>

      {/* box shelf */}
      <div className="mt-6 flex gap-3 overflow-x-auto pb-2">
        {boxes === null ? (
          <p className="py-4 text-sm text-white/40">{th ? "กำลังโหลดกล่อง…" : "Loading boxes…"}</p>
        ) : boxes.length === 0 ? (
          <Card className="flex w-full items-center gap-3 p-5 text-sm text-white/55">
            <PackageOpen className="h-5 w-5 shrink-0 text-white/35" />
            {th ? "ยังไม่มีกล่องเปิดขายตอนนี้ กลับมาเช็คอีกครั้งเร็ว ๆ นี้" : "No boxes are on sale right now — check back soon."}
          </Card>
        ) : (
          boxes.map((b) => (
            <button
              key={b.id}
              type="button"
              disabled={spinning}
              onClick={() => {
                sfx.click();
                setBoxId(b.id);
                setBanner(null);
              }}
              className={cn(
                "group relative w-44 shrink-0 overflow-hidden rounded-2xl border text-left transition sm:w-52",
                b.id === boxId ? "border-violet/70 shadow-[0_0_30px_-8px_rgba(124,92,255,0.6)]" : "border-white/[0.08] hover:border-white/25",
              )}
            >
              <div className="relative aspect-[16/9] bg-black/40">
                {b.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.image_url} alt={b.name} className="h-full w-full object-cover" draggable={false} />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <Gift className="h-10 w-10 text-white/25" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <span className="absolute bottom-2 left-2.5 font-display text-sm font-extrabold text-white drop-shadow">{b.name}</span>
              </div>
              <div className="flex items-center justify-between bg-black/30 px-2.5 py-2">
                <span className="flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-gold">
                  <Coins className="h-3.5 w-3.5" /> {fmt(Number(b.price_points))}
                </span>
                <span className="text-[10px] font-medium text-white/40">{th ? "ต่อกล่อง" : "/ box"}</span>
              </div>
            </button>
          ))
        )}
      </div>

      {box && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* opening board */}
          <Card className="relative overflow-hidden p-0">
            <div
              className="pointer-events-none absolute inset-0"
              style={{ background: "radial-gradient(circle at 50% 0%, rgba(124,92,255,0.16), transparent 55%), radial-gradient(circle at 50% 120%, rgba(245,194,75,0.08), transparent 55%)" }}
            />
            <ResultBanner won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />
            <div className="relative px-4 pt-5 sm:px-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-extrabold">{box.name}</h2>
                  {box.description && <p className="mt-1 max-w-xl text-xs leading-5 text-white/45">{box.description}</p>}
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">{th ? "ราคาเปิด" : "Price"}</div>
                  <div className="font-display text-2xl font-black tabular-nums text-gold">{fmt(price)}</div>
                </div>
              </div>
            </div>

            {/* the reel */}
            <div className="relative mt-5">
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

            {/* result plate */}
            <div className="relative flex min-h-[4.5rem] items-center justify-center px-4 pb-5">
              {result ? (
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
          </Card>

          {/* side panel */}
          <div className="flex flex-col gap-4">
            <Card className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/45">
                  {demo ? <FlaskConical className="h-3.5 w-3.5 text-gold" /> : <Coins className="h-3.5 w-3.5 text-gold" />}
                  {demo ? (th ? "ยอดทดลอง" : "Demo balance") : th ? "ยอดพอยต์" : "Balance"}
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-white">{balance === null ? "…" : fmt(balance)}</span>
              </div>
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
                  {spinning ? (th ? "กำลังเปิด…" : "Opening…") : `${th ? "เปิดกล่อง" : "Open"} · ${fmt(price)} ${th ? "พอยต์" : "pts"}`}
                </Button>
              )}
              {demo && (
                <p className="text-center text-[11px] text-white/35">
                  {th ? "โหมดทดลอง: สุ่มจากน้ำหนักจริงของกล่อง ไม่ใช้พอยต์จริง" : "Demo: drawn with the box's real weights, no real points"}
                </p>
              )}
              <ConfigWarning show={usingDefaults} th={th} />
            </Card>
            <ArcadeHistory
              rows={demo ? demoRounds : history}
              th={th}
              detail={(row) => {
                const d = row.detail as { box_name?: string; item?: { name?: string; value_points?: number } } | null;
                return d?.item?.name ? `${d.box_name ?? ""} → ${d.item.name}` : `${fmt(row.stake_value)} → ${fmt(row.payout_value)}`;
              }}
            />
          </div>
        </div>
      )}

      {/* contents */}
      {box && items.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-extrabold">{th ? "ไอเทมในกล่องนี้" : "What's inside"}</h3>
            <span className="text-[11px] text-white/30">
              {items.length} {th ? "ชิ้น · โอกาสคิดจากน้ำหนักจริงที่เซิร์ฟเวอร์ใช้สุ่ม" : "items · odds from the exact weights the server draws with"}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {[...items]
              .sort((a, b) => b.value_points - a.value_points)
              .map((item) => {
                const info = rarityInfo(item.rarity);
                const chance = totalWeight > 0 ? (item.weight / totalWeight) * 100 : 0;
                return (
                  <div key={item.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d1017]">
                    <div className="flex aspect-[4/3] items-center justify-center p-2">
                      {item.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.image_url} alt={item.name} className="max-h-full max-w-full object-contain" loading="lazy" draggable={false} />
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
  );
}
