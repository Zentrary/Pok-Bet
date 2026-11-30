"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  Coins,
  Crown,
  Flame,
  Gem,
  Layers,
  Medal,
  Package,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Badge, Button } from "@/components/ui";
import { CardImage } from "@/components/card-image";
import { fmt, cn } from "@/lib/utils";

type Row = {
  rank: number;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  joined_at: string | null;
  cards: number;
  vault_value: number;
  secret_count: number;
  illustration_count: number;
  ultra_count: number;
  rare_count: number;
  sets_touched: number;
  opens: number;
  opens_30d: number;
  last_open_at: string | null;
  gained_30d: number;
  spent_30d: number;
  best_card_name: string | null;
  best_card_image: string | null;
  best_card_value: number | null;
  best_card_tier: string | null;
};

type Me = {
  me: { rank: number; username: string; cards: number; vault_value: number; secret_count: number } | null;
  players: number;
  total_value: number;
  total_cards: number;
  total_secrets: number;
  total_opens: number;
};

type TabId = "value" | "cards" | "secret" | "opens" | "hot";

const TABS: { id: TabId; th: string; en: string; icon: typeof Trophy }[] = [
  { id: "value", th: "มูลค่าคลัง", en: "Vault value", icon: Coins },
  { id: "cards", th: "จำนวนการ์ด", en: "Cards", icon: Layers },
  { id: "secret", th: "Secret / Illustration", en: "Secret hits", icon: Gem },
  { id: "opens", th: "ซองที่เปิด", en: "Packs opened", icon: Package },
  { id: "hot", th: "มาแรง 30 วัน", en: "Hot · 30 days", icon: Flame },
];

function Avatar({ row, size = 36 }: { row: Row; size?: number }) {
  const [ok, setOk] = useState(true);
  const initial = (row.display_name || row.username).charAt(0).toUpperCase();
  if (row.avatar_url && ok)
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={row.avatar_url}
        alt=""
        onError={() => setOk(false)}
        className="shrink-0 rounded-full border border-white/15 object-cover"
        style={{ height: size, width: size }}
      />
    );
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet to-cyan font-display font-bold text-black"
      style={{ height: size, width: size, fontSize: size * 0.42 }}
    >
      {initial}
    </span>
  );
}

export default function LeaderboardPage() {
  const { lang } = useI18n();
  const { profile } = useAuth();
  const th = lang === "th";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [meta, setMeta] = useState<Me | null>(null);
  const [tab, setTab] = useState<TabId>("value");
  // Ranks 4–10 are always visible; the next ones are revealed on demand.
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    void supabase.rpc("tcg_leaderboard", { p_limit: 50 }).then(({ data }) => setRows((data as Row[]) ?? []));
    if (profile) void supabase.rpc("tcg_leaderboard_me").then(({ data }) => setMeta((data as Me) ?? null));
  }, [profile]);

  const valueOf = (r: Row) =>
    tab === "value" ? r.vault_value : tab === "cards" ? r.cards : tab === "secret" ? r.secret_count : tab === "opens" ? r.opens : r.gained_30d;

  const sorted = useMemo(
    () => [...(rows ?? [])].sort((a, b) => valueOf(b) - valueOf(a) || b.vault_value - a.vault_value),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, tab],
  );

  const podium = sorted.slice(0, 3);
  const rest = sorted.slice(3);
  const restPrimary = rest.slice(0, 7); // ranks 4–10
  const restExtra = rest.slice(7, 17); // ranks 11–20, revealed on demand
  const restShown = showMore ? [...restPrimary, ...restExtra] : restPrimary;
  const podiumOrder = ["sm:order-2", "sm:order-1", "sm:order-3"];
  const me = meta?.me ?? null;
  const meInList = profile ? sorted.findIndex((r) => r.username === profile.username) : -1;

  const metricLabel = (r: Row) =>
    tab === "cards" ? `${fmt(r.cards)} ${th ? "ใบ" : "cards"}`
      : tab === "secret" ? `${fmt(r.secret_count)} ${th ? "ใบ" : "hits"}`
      : tab === "opens" ? `${fmt(r.opens)} ${th ? "ซอง" : "packs"}`
      : tab === "hot" ? `+${fmt(r.gained_30d)} ${th ? "พอยต์" : "pts"}`
      : `${fmt(r.vault_value)} ${th ? "พอยต์" : "pts"}`;

  const podiumTone = [
    "border-gold/45 bg-[linear-gradient(160deg,rgba(245,194,75,0.16),rgba(10,12,20,0.9))] shadow-[0_30px_70px_-40px_rgba(245,194,75,0.7)]",
    "border-white/25 bg-[linear-gradient(160deg,rgba(226,232,240,0.12),rgba(10,12,20,0.9))]",
    "border-amber-700/40 bg-[linear-gradient(160deg,rgba(180,110,40,0.14),rgba(10,12,20,0.9))]",
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      {/* ── header ─────────────────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(120%_120%_at_50%_0%,rgba(124,92,255,0.22),transparent_60%),linear-gradient(180deg,#12141d,#080a10)] px-5 py-7 text-center">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" />
        <Trophy className="mx-auto h-10 w-10 text-gold drop-shadow-[0_6px_18px_rgba(245,194,75,0.45)]" />
        <h1 className="mt-2 font-display text-3xl font-black tracking-tight">{th ? "กระดานผู้นำ" : "Leaderboard"}</h1>
        <p className="mx-auto mt-1.5 max-w-md text-xs text-white/45">
          {th
            ? "จัดอันดับนักสะสมจากมูลค่าคลังการ์ด เรียลไทม์จากทุกซองที่เปิดบนระบบ"
            : "Ranked by vault value, live from every pack opened on the platform."}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { icon: Users, label: th ? "นักสะสม" : "Collectors", value: fmt(meta?.players ?? 0) },
            { icon: Coins, label: th ? "มูลค่ารวม" : "Total value", value: fmt(meta?.total_value ?? 0) },
            { icon: Layers, label: th ? "การ์ดในระบบ" : "Cards held", value: fmt(meta?.total_cards ?? 0) },
            { icon: Package, label: th ? "ซองที่เปิดไป" : "Packs opened", value: fmt(meta?.total_opens ?? 0) },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-white/8 bg-black/30 px-3 py-2.5">
              <div className="flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40">
                <s.icon className="h-3 w-3" /> {s.label}
              </div>
              <div className="mt-0.5 font-display text-lg font-extrabold">{meta ? s.value : "—"}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── my rank ────────────────────────────────────────────── */}
      {profile && (
        <Card className="mt-4 flex flex-wrap items-center gap-3 border-gold/25 bg-gold/[0.05] p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gold/15 font-display text-base font-black text-gold">
            {me ? `#${fmt(me.rank)}` : "—"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">
              {th ? "อันดับของคุณ" : "Your rank"} · @{profile.username}
            </div>
            <div className="text-[11px] text-white/45">
              {me
                ? `${fmt(me.vault_value)} ${th ? "พอยต์มูลค่าคลัง" : "vault value"} · ${fmt(me.cards)} ${th ? "ใบ" : "cards"} · ${fmt(me.secret_count)} secret+`
                : th ? "ยังไม่มีข้อมูล — เปิดซองแรกเพื่อขึ้นกระดาน" : "No data yet — open your first pack"}
            </div>
          </div>
          {meInList < 0 && (
            <Link href="/packs"><Button variant="gold" size="sm">{th ? "ไปเปิดซอง" : "Open a pack"}</Button></Link>
          )}
          {me && (meta?.players ?? 0) > 0 && (
            <div className="w-full">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-gold to-amber-300"
                  style={{ width: `${Math.max(3, Math.min(100, (1 - (me.rank - 1) / Math.max(1, meta!.players)) * 100))}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] text-white/30">
                {th ? `ไต่จาก ${fmt(meta!.players)} คน → อันดับ ${fmt(me.rank)}` : `Out of ${fmt(meta!.players)} collectors`}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ── tabs ───────────────────────────────────────────────── */}
      <div className="mt-5 flex flex-wrap justify-center gap-1.5">
        {TABS.map((x) => (
          <button
            key={x.id}
            onClick={() => {
              setTab(x.id);
              setShowMore(false);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition",
              tab === x.id ? "border-violet/50 bg-violet/15 text-white" : "border-white/10 bg-white/5 text-white/55 hover:text-white",
            )}
          >
            <x.icon className="h-3.5 w-3.5" /> {th ? x.th : x.en}
          </button>
        ))}
      </div>

      {rows === null ? (
        <div className="mt-5 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : sorted.length === 0 ? (
        <Card className="mt-6 p-12 text-center text-sm text-white/40">
          {th ? "ยังไม่มีข้อมูลจัดอันดับ" : "No rankings yet."}
          <div className="mt-4"><Link href="/packs"><Button variant="gold">{th ? "ไปเปิดซอง" : "Open a pack"}</Button></Link></div>
        </Card>
      ) : (
        <>
          {/* ── podium ───────────────────────────────────────────── */}
          {/* DOM order is rank order (1,2,3) so phones read top-down; the sm+ order
              utilities rebuild the podium look (2 · 1 · 3). Only real ranks are rendered —
              an empty placeholder would shift everyone by one column. */}
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {podium.map((r, slot) => {
              const first = slot === 0;
              return (
                <Card
                  key={r.username}
                  className={cn(
                    "relative overflow-hidden p-4 text-center",
                    podiumOrder[slot],
                    podiumTone[slot],
                    first && "sm:-mt-3 sm:pb-6",
                    profile?.username === r.username && "ring-2 ring-gold/40",
                  )}
                >
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
                  <div className="flex items-center justify-center gap-1.5">
                    {first ? <Crown className="h-5 w-5 text-gold" /> : slot === 1 ? <Medal className="h-5 w-5 text-white/70" /> : <Medal className="h-5 w-5 text-amber-700" />}
                    <span className="font-display text-xs font-black uppercase tracking-[0.2em] text-white/50">
                      {th ? `อันดับ ${slot + 1}` : `Rank ${slot + 1}`}
                    </span>
                  </div>
                  <div className="mt-2.5 flex justify-center">
                    <div className={cn("relative", first && "scale-110")}>
                      <Avatar row={r} size={first ? 64 : 52} />
                      {first && <Sparkles className="absolute -right-1 -top-1 h-4 w-4 text-gold" />}
                    </div>
                  </div>
                  <div className="mt-2 truncate font-display text-sm font-bold">
                    {r.display_name || r.username}
                    {profile?.username === r.username && <span className="ml-1 text-[10px] text-gold">({th ? "คุณ" : "you"})</span>}
                  </div>
                  <div className="truncate text-[10px] text-white/35">@{r.username}</div>
                  <div className="mt-2 font-display text-xl font-black text-gold">{metricLabel(r)}</div>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-1 text-[9px] text-white/45">
                    <Badge className="border-white/10 px-1.5 py-0 text-[9px]">{fmt(r.cards)} {th ? "ใบ" : "cards"}</Badge>
                    <Badge className="border-white/10 px-1.5 py-0 text-[9px]">{fmt(r.opens)} {th ? "ซอง" : "packs"}</Badge>
                    <Badge className="border-white/10 px-1.5 py-0 text-[9px]">{fmt(r.sets_touched)} {th ? "ชุด" : "sets"}</Badge>
                  </div>
                  {r.best_card_image && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/8 bg-black/35 p-1.5 text-left">
                      <CardImage src={r.best_card_image} alt={r.best_card_name ?? ""} className="w-8 shrink-0 rounded" />
                      <div className="min-w-0">
                        <div className="truncate text-[10px] font-semibold text-white/70">{r.best_card_name}</div>
                        <div className="text-[9px] text-white/35">{th ? "ใบแพงสุดในคลัง" : "top card"} · {fmt(r.best_card_value ?? 0)}</div>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {/* ── rest of the board ────────────────────────────────── */}
          <div className="mt-4 space-y-2">
            {restShown.map((r, i) => {
              const isMe = profile?.username === r.username;
              return (
                <Card key={r.username} className={cn("p-3", isMe && "border-gold/40 bg-gold/[0.06]")}>
                  <div className="flex items-center gap-3">
                    <div className="flex w-9 shrink-0 flex-col items-center">
                      <span className="font-display text-sm font-black text-white/55">{r.rank ?? i + 4}</span>
                    </div>
                    <Avatar row={r} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                        {r.display_name || r.username}
                        <span className="truncate text-[11px] font-normal text-white/30">@{r.username}</span>
                        {isMe && <Badge className="border-gold/40 bg-gold/15 px-1.5 py-0 text-[9px] text-gold">{th ? "คุณ" : "you"}</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-white/40">
                        <span className="flex items-center gap-1"><Layers className="h-3 w-3" />{fmt(r.cards)}</span>
                        <span className="flex items-center gap-1"><Package className="h-3 w-3" />{fmt(r.opens)}</span>
                        {r.secret_count > 0 && <span className="flex items-center gap-1 text-violet-300"><Gem className="h-3 w-3" />{fmt(r.secret_count)}</span>}
                        {r.illustration_count > 0 && <span className="flex items-center gap-1 text-pink-300"><Sparkles className="h-3 w-3" />{fmt(r.illustration_count)}</span>}
                        {r.ultra_count > 0 && <span className="flex items-center gap-1 text-sky-300"><Award className="h-3 w-3" />{fmt(r.ultra_count)}</span>}
                        <span className="text-white/25">{fmt(r.sets_touched)} {th ? "ชุด" : "sets"}</span>
                        {r.gained_30d > 0 && <span className="flex items-center gap-1 text-emerald-300"><Flame className="h-3 w-3" />+{fmt(r.gained_30d)}</span>}
                      </div>
                    </div>
                    {r.best_card_image && (
                      <div className="hidden w-10 shrink-0 sm:block">
                        <CardImage src={r.best_card_image} alt={r.best_card_name ?? ""} className="rounded" />
                      </div>
                    )}
                    <div className="w-24 shrink-0 text-right">
                      <div className="font-display text-sm font-bold text-gold">{metricLabel(r)}</div>
                      <div className="text-[10px] text-white/30">
                        {tab === "value" ? `${fmt(r.cards)} ${th ? "ใบ" : "cards"}` : `${fmt(r.vault_value)} ${th ? "พอยต์" : "pts"}`}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {restExtra.length > 0 && (
            <div className="mt-3 flex justify-center">
              <Button variant="ghost" size="sm" onClick={() => setShowMore((v) => !v)}>
                {showMore
                  ? th ? "ย่อรายการ" : "Show less"
                  : th
                    ? `ดูอันดับ 4–${3 + restShown.length + restExtra.length} ต่อ`
                    : `Show ranks 4–${3 + restShown.length + restExtra.length}`}
              </Button>
            </div>
          )}

          <p className="mt-6 text-center text-[11px] text-white/30">
            {th
              ? "อันดับคำนวณจากมูลค่าซื้อคืนของการ์ดที่ยังอยู่ในคลัง (ไม่นับการ์ดที่ขายหรือขอจัดส่งแล้ว) · แสดง 50 อันดับแรก"
              : "Ranking uses the buyback value of cards still in the vault (sold or shipped cards excluded) · top 50 shown"}
          </p>
        </>
      )}
    </div>
  );
}
