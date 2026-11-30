"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Coins, Gauge, RefreshCw, Sparkles, TrendingDown, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Skeleton, Stat } from "@/components/ui";
import { fmt } from "@/lib/utils";

/**
 * Admin → economy health panel (used on /admin/games).
 *
 * Every number here comes from `tcg_economy_report`, which raises pack EV with the real drop
 * weights against the real card prices — the same maths `tcg_open_pack` pays out. That keeps the
 * house edge honest: if a pack ever pays more than the target, the table shows it in red and the
 * operator can re-price every pack in one click.
 */

type HotPack = { name: string; price: number; ev: number; payout_pct: number };

type Report = {
  packs: number;
  avg_payout_pct: number;
  min_payout_pct: number;
  max_payout_pct: number;
  over_target: number;
  cheapest: number;
  priciest: number;
  avg_price: number;
  active_packs: number;
  draft_packs: number;
  pack_target_percent: number | string | null;
  upgrade_difficulty: number | string | null;
  upgrade_max_chance: number | string | null;
  upgrade_enabled: string | null;
  card_avg_buyback: number;
  card_max_buyback: number;
  cards_20k_plus: number;
  buyback_fee_percent: { enabled?: boolean; percent?: number } | null;
  hot_packs: HotPack[];
};

const num = (value: number | string | null | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export function AdminEconomyPanel() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { push } = useToast();
  const confirm = useConfirm();

  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"" | "tune" | "cards">("");

  const [target, setTarget] = useState("70");
  const [cap, setCap] = useState("25");
  const [difficulty, setDifficulty] = useState("50");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("tcg_economy_report", { p_limit: 8 });
    setLoading(false);
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    const next = data as Report;
    setReport(next);
    setTarget(String(Math.round(num(next.pack_target_percent, 70))));
    setCap(String(Math.round(num(next.upgrade_max_chance, 25))));
    setDifficulty(String(Math.round(num(next.upgrade_difficulty, 50))));
  }, [push]);

  useEffect(() => {
    // Deferred one microtask so the first fetch never cascades a render inside the effect.
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const tune = async () => {
    const packTarget = Number(target);
    const upgradeCap = Number(cap);
    const upgradeDifficulty = Number(difficulty);
    if (!Number.isInteger(packTarget) || packTarget < 40 || packTarget > 95) {
      push(th ? "เปอร์เซ็นต์จ่ายคืนของซองต้องอยู่ 40–95" : "Pack payout must be 40–95%", "error");
      return;
    }
    if (!Number.isInteger(upgradeCap) || upgradeCap < 1 || upgradeCap > 70) {
      push(th ? "เพดานโอกาสต้องอยู่ 1–70" : "Odds cap must be 1–70%", "error");
      return;
    }
    if (!Number.isInteger(upgradeDifficulty) || upgradeDifficulty < 25 || upgradeDifficulty > 200) {
      push(th ? "ตัวปรับความยากต้องอยู่ 25–200" : "Difficulty must be 25–200", "error");
      return;
    }

    const ok = await confirm({
      title: th ? "ใช้การตั้งค่าเศรษฐศาสตร์ชุดนี้?" : "Apply this economy setting?",
      body: th
        ? `ซองทุกซองจะถูกคำนวณราคาใหม่ให้จ่ายคืนเฉลี่ย ${packTarget}% และกติกาตีบวกจะเปลี่ยนเป็นเพดาน ${upgradeCap}% / ตัวปรับ ${upgradeDifficulty}% มีผลกับผู้เล่นทันที`
        : `Every pack is re-priced to pay back ${packTarget}% on average, and upgrades move to a ${upgradeCap}% cap at ${upgradeDifficulty}% difficulty. Takes effect immediately.`,
      confirmText: th ? "ยืนยัน" : "Apply",
      tone: "gold",
    });
    if (!ok) return;

    setBusy("tune");
    const { data, error } = await supabase.rpc("tcg_admin_economy_tune", {
      p_pack_target: packTarget,
      p_upgrade_cap: upgradeCap,
      p_upgrade_difficulty: upgradeDifficulty,
    });
    setBusy("");
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    const repriced = (data as { repriced?: { packs?: number; drafted?: number } } | null)?.repriced;
    push(
      th
        ? `ปรับแล้ว · ${repriced?.packs ?? 0} ซอง${repriced?.drafted ? ` · พักขาย ${repriced.drafted} ซอง` : ""}`
        : `Applied · ${repriced?.packs ?? 0} packs${repriced?.drafted ? ` · ${repriced.drafted} drafted` : ""}`,
      "success",
    );
    await load();
  };

  const repriceCards = async () => {
    const ok = await confirm({
      title: th ? "คำนวณราคาการ์ดใหม่ทั้งชุด?" : "Re-price every card?",
      body: th
        ? "การ์ดทั้ง 23,912 ใบจะถูกตั้งราคาตามเส้นโค้งมาตรฐาน (การ์ดที่แอดมินตั้งราคาเองจะไม่ถูกแตะ) ราคาซองจะยังไม่เปลี่ยนจนกว่าจะกดปุ่มเศรษฐศาสตร์"
        : "All 23,912 cards are re-priced on the standard curve (cards you priced by hand are skipped). Pack prices stay as they are until you apply the economy setting.",
      confirmText: th ? "คำนวณราคาใหม่" : "Re-price cards",
      tone: "danger",
    });
    if (!ok) return;
    setBusy("cards");
    const { error } = await supabase.rpc("tcg_reprice_cards", { p_seed: 20261130 });
    setBusy("");
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    push(th ? "ตั้งราคาการ์ดใหม่แล้ว" : "Cards re-priced", "success");
    await load();
  };

  if (loading && !report) return <Skeleton className="h-64 w-full" />;
  if (!report) return null;

  const payout = num(report.avg_payout_pct, 0);
  const targetNow = num(report.pack_target_percent, 70);
  const edge = Math.max(0, 100 - payout);
  const healthy = payout <= targetNow + 8;
  const feePercent = num(report.buyback_fee_percent?.percent, 0);
  const upgradeOn = ["1", "true", "on"].includes(String(report.upgrade_enabled ?? "").toLowerCase());

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/25 bg-gold/10 text-gold">
            <Gauge className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-display text-sm font-bold text-white/85">
              {th ? "เศรษฐศาสตร์ร้าน · ความได้เปรียบของบ้าน" : "Store economy · house edge"}
              <Badge
                className={
                  healthy
                    ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                    : "border-red-400/30 bg-red-500/10 text-red-300"
                }
              >
                {th ? "จ่ายคืนเฉลี่ย" : "Avg payout"} {payout.toFixed(1)}%
              </Badge>
            </div>
            <p className="mt-1 max-w-2xl text-[11px] leading-4 text-white/40">
              {th
                ? "คำนวณจากน้ำหนักดรอปจริงคูณราคาการ์ดจริง — ตัวเลขเดียวกับที่ระบบจ่ายให้ผู้เล่น ถ้าจ่ายคืนเกินเป้า ที่นี่จะขึ้นสีแดง"
                : "Computed from real drop weights against real card prices — the same maths the game pays out. Anything above target turns red here."}
            </p>
          </div>
        </div>
        <Button variant="ghost" onClick={() => void load()} loading={loading}>
          <RefreshCw className="h-4 w-4" /> {th ? "รีเฟรช" : "Refresh"}
        </Button>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label={th ? "ส่วนต่างของบ้าน (ซอง)" : "House edge (packs)"}
          value={`${edge.toFixed(1)}%`}
          hint={th ? `เป้า ${targetNow}% · จ่ายคืน ${payout.toFixed(1)}%` : `Target ${targetNow}% · pays ${payout.toFixed(1)}%`}
          accent={healthy ? "text-emerald-400" : "text-red-400"}
        />
        <Stat
          label={th ? "ช่วงราคาซอง" : "Pack price range"}
          value={`${fmt(report.cheapest)}–${fmt(report.priciest)}`}
          hint={th ? `เฉลี่ย ${fmt(Math.round(num(report.avg_price, 0)))} · ${report.active_packs} ซองเปิดขาย` : `Avg ${fmt(Math.round(num(report.avg_price, 0)))} · ${report.active_packs} live`}
        />
        <Stat
          label={th ? "การ์ดมูลค่าสูงสุด" : "Top card value"}
          value={fmt(report.card_max_buyback)}
          hint={th ? `${report.cards_20k_plus} ใบ ≥ 20,000 พอยต์` : `${report.cards_20k_plus} cards ≥ 20,000 pts`}
          accent="text-gold"
        />
        <Stat
          label={th ? "ตีบวกการ์ด" : "Card upgrade"}
          value={upgradeOn ? `${num(report.upgrade_max_chance, 0)}%` : th ? "ปิด" : "Off"}
          hint={th ? `ตัวปรับ ${num(report.upgrade_difficulty, 100)}% · เพดานโอกาส` : `Difficulty ${num(report.upgrade_difficulty, 100)}% · odds cap`}
          accent={upgradeOn ? "text-cyan" : "text-white/40"}
        />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_1.05fr]">
        <div className="rounded-xl border border-white/8 bg-black/25 p-3">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/45">
            <Wand2 className="h-3.5 w-3.5" /> {th ? "ปรับทั้งระบบในครั้งเดียว" : "Tune the whole economy"}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[10px] text-white/40">{th ? "ซองจ่ายคืน (%)" : "Pack payout (%)"}</span>
              <input
                type="number"
                min={40}
                max={95}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="h-9 w-full rounded-lg border border-white/10 bg-black/40 px-2 text-right font-mono text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-white/40">{th ? "เพดานโอกาสตีบวก (%)" : "Upgrade cap (%)"}</span>
              <input
                type="number"
                min={1}
                max={70}
                value={cap}
                onChange={(e) => setCap(e.target.value)}
                className="h-9 w-full rounded-lg border border-white/10 bg-black/40 px-2 text-right font-mono text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-white/40">{th ? "ตัวปรับความยาก (%)" : "Difficulty (%)"}</span>
              <input
                type="number"
                min={25}
                max={200}
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="h-9 w-full rounded-lg border border-white/10 bg-black/40 px-2 text-right font-mono text-xs text-white"
              />
            </label>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="gold" onClick={() => void tune()} loading={busy === "tune"} disabled={busy !== ""}>
              <Sparkles className="h-4 w-4" /> {th ? "ใช้การตั้งค่านี้" : "Apply setting"}
            </Button>
            <Button variant="ghost" onClick={() => void repriceCards()} loading={busy === "cards"} disabled={busy !== ""}>
              <Coins className="h-4 w-4" /> {th ? "ตั้งราคาการ์ดใหม่" : "Re-price cards"}
            </Button>
          </div>
          <p className="mt-2 text-[10px] leading-4 text-white/30">
            {th
              ? `กำไรของบ้านในแต่ละรอบ = ราคาซอง − มูลค่าที่จ่ายจริง (${edge.toFixed(0)}%) แล้วหักค่าธรรมเนียมขายคืน ${feePercent}% อีกชั้น`
              : `House keeps price − payout (${edge.toFixed(0)}%) per pack, then the ${feePercent}% resale fee applies again on the way out.`}
          </p>
        </div>

        <div className="rounded-xl border border-white/8 bg-black/25 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/45">
              <TrendingDown className="h-3.5 w-3.5" /> {th ? "ซองที่จ่ายคืนสูงสุด" : "Highest-paying packs"}
            </div>
            <span className="text-[10px] text-white/30">{report.packs} {th ? "ซอง" : "packs"}</span>
          </div>
          <div className="space-y-1">
            {report.hot_packs.slice(0, 6).map((pack) => {
              const over = pack.payout_pct > 90;
              return (
                <div key={`${pack.name}-${pack.price}`} className="flex items-center gap-2 text-[11px]">
                  <span className="min-w-0 flex-1 truncate text-white/60">{pack.name}</span>
                  <span className="shrink-0 font-mono text-white/35">{fmt(pack.price)}</span>
                  <span className={`flex w-16 shrink-0 items-center justify-end gap-0.5 font-mono ${over ? "text-red-400" : "text-emerald-300"}`}>
                    {over ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                    {pack.payout_pct.toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>
          {report.over_target > 0 && (
            <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/20 bg-amber-500/[0.06] p-2 text-[10px] leading-4 text-amber-200/80">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {th
                ? `มี ${report.over_target} ซองที่จ่ายคืนเกิน 90% — แนะนำกด "ใช้การตั้งค่านี้" เพื่อคำนวณราคาใหม่`
                : `${report.over_target} pack(s) pay back over 90% — apply the economy setting to re-price them.`}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
