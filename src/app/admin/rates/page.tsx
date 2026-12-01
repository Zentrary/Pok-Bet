"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FlaskConical, RotateCcw, Save, Search, Wand2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useConfirm } from "@/components/confirm";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, Card, Skeleton, Stat } from "@/components/ui";
import { fmt } from "@/lib/utils";

type Pack = { id: string; name: string; name_en: string | null; price_points: number; cards_per_pack: number };
type Tier = { code: string; name_th: string; name_en: string; color: string; sort_order: number };

type Sim = {
  expected_value: number;
  rtp_pct: number;
  margin_pct: number;
  tier_counts: Record<string, number>;
  ultra_plus_pct: number;
  secret_hits: number;
  runs: number;
};

function RatesInner() {
  const params = useSearchParams();
  const { t, lang } = useI18n();
  const { push } = useToast();
  const confirm = useConfirm();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [packId, setPackId] = useState(params.get("pack") ?? "");
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [original, setOriginal] = useState<Record<string, number>>({});
  const [sim, setSim] = useState<Sim | null>(null);
  const [busy, setBusy] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [packPicker, setPackPicker] = useState("");
  const [packPickerOpen, setPackPickerOpen] = useState(false);

  const selectedPack = packs.find((x) => x.id === packId) ?? null;
  // Empty search box falls back to showing the currently selected pack's name.
  const pickerValue =
    packPicker ||
    (selectedPack ? (lang === "th" ? selectedPack.name : selectedPack.name_en || selectedPack.name) : "");

  const matches = useMemo(() => {
    const needle = packPicker.trim().toLowerCase();
    if (!needle) return packs;
    return packs.filter((p) =>
      `${p.name} ${p.name_en ?? ""}`.toLowerCase().includes(needle),
    );
  }, [packs, packPicker]);

  useEffect(() => {
    void supabase
      .from("tcg_v_packs")
      .select("id,name,name_en,price_points,cards_per_pack")
      .order("name")
      .limit(400)
      .then(({ data }) => {
        const list = (data as Pack[]) ?? [];
        setPacks(list);
        if (!packId && list[0]) setPackId(list[0].id);
      });
  }, [packId]);

  const loadRates = useCallback(async () => {
    if (!packId) return;
    const [{ data: meta }, { data: rows }] = await Promise.all([
      supabase.from("tcg_rarity_tiers").select("code,name_th,name_en,color,sort_order").order("sort_order"),
      supabase.from("tcg_pack_tiers").select("tier,weight").eq("pack_id", packId),
    ]);
    setTiers((meta as Tier[]) ?? []);
    const w: Record<string, number> = {};
    (rows ?? []).forEach((r) => (w[r.tier] = Number(r.weight)));
    (meta as Tier[] ?? []).forEach((m) => {
      if (w[m.code] === undefined) w[m.code] = 0;
    });
    setWeights(w);
    setOriginal(w);
    setSim(null);
  }, [packId]);

  useDeferredEffect(() => loadRates(), [loadRates]);

  const total = useMemo(() => Object.values(weights).reduce((s, x) => s + (Number(x) || 0), 0), [weights]);
  const pack = packs.find((p) => p.id === packId);

  const save = async () => {
    if (Math.abs(total - 100) > 0.01) {
      push(t("admin.sum.warning") + ` (${total})`, "error");
      return;
    }
    const payload = Object.entries(weights)
      .filter(([, w]) => w > 0)
      .map(([tier, w]) => ({ tier, weight: w, min: 0 }));

    const diff = tiers
      .filter((tr) => Number(original[tr.code] ?? 0) !== Number(weights[tr.code] ?? 0))
      .map((tr) => ({
        label: lang === "th" ? tr.name_th : tr.name_en,
        from: `${Number(original[tr.code] ?? 0).toFixed(2)}%`,
        to: `${Number(weights[tr.code] ?? 0).toFixed(2)}%`,
      }));

    const ok = await confirm({
      title: lang === "th" ? "ยืนยันการเปลี่ยนเรตดรอป?" : "Apply these drop rates?",
      body:
        lang === "th"
          ? `มีผลกับการเปิดซองจริงทันทีหลังยืนยัน (${payload.length} ระดับ · รวม ${total.toFixed(2)}%)`
          : `Takes effect on real opens immediately (${payload.length} tiers · ${total.toFixed(2)}% total).`,
      details: diff.length ? diff : undefined,
      confirmText: lang === "th" ? "ยืนยันบันทึก" : "Apply",
      tone: "gold",
    });
    if (!ok) return;

    setBusy(true);
    const { error } = await supabase.rpc("tcg_admin_set_pack_rates", { p_pack: packId, p_tiers: payload });
    setBusy(false);
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    push(t("common.save"), "success");
    setOriginal({ ...weights });
  };

  const autoBalance = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_admin_rebalance_pack", { p_pack: packId, p_target: 0.75 });
    setBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    push(lang === "th" ? `ปรับอัตโนมัติแล้ว · RTP ${data?.rtp_pct}%` : `Rebalanced · RTP ${data?.rtp_pct}%`, "success");
    await loadRates();
    void simulate();
  };

  const resetDefaults = async () => {
    const ok = await confirm({
      title: lang === "th" ? "คืนค่าเรตซองนี้?" : "Reset this pack's rates?",
      body:
        lang === "th"
          ? "น้ำหนักดรอปทั้งหมดของซองนี้จะกลับไปเป็นค่าเริ่มต้นจากระบบ"
          : "All tier weights for this pack go back to the system defaults.",
      confirmText: lang === "th" ? "คืนค่า" : "Reset",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_admin_reset_pack_rates", { p_pack: packId });
    setBusy(false);
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    push(lang === "th" ? `คืนค่าเริ่มต้นแล้ว · ${data?.packs ?? 1} ซอง` : `Default rates restored`, "success");
    await loadRates();
    void simulate();
  };

  const resetAll = async () => {
    const ok = await confirm({
      title: lang === "th" ? "คืนค่าเรตทุกซอง?" : "Reset every pack's rates?",
      body:
        lang === "th"
          ? "การกระทำนี้มีผลกับทุกซองที่เปิดขายอยู่ ไม่สามารถย้อนกลับได้"
          : "This affects every live pack and cannot be undone.",
      confirmText: lang === "th" ? "คืนค่าทุกซอง" : "Reset all packs",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("tcg_admin_reset_pack_rates");
    setBusy(false);
    if (error) {
      push(error.message.replace(/_/g, " "), "error");
      return;
    }
    push(lang === "th" ? `คืนค่าทุกซองแล้ว · ${data?.packs ?? 0} ซอง` : `Restored defaults for ${data?.packs ?? 0} packs`, "success");
    await loadRates();
    void simulate();
  };

  const simulate = async () => {
    setSimBusy(true);
    const { data, error } = await supabase.rpc("tcg_admin_simulate_pack", { p_pack: packId, p_runs: 1000 });
    setSimBusy(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    setSim(data as Sim);
  };

  const dirty = JSON.stringify(weights) !== JSON.stringify(original);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{t("admin.rates")}</h1>
        </div>
        <div className="relative w-full sm:w-80">
          <input
            type="text"
            className="h-10 w-full rounded-lg border border-white/12 bg-white/5 px-3 pr-8 text-sm text-white placeholder:text-white/30 focus:border-violet/60 focus:outline-none"
            placeholder={lang === "th" ? "ค้นหาซองที่ต้องการปรับ…" : "Search a pack…"}
            value={pickerValue}
            onChange={(e) => {
              setPackPicker(e.target.value);
              setPackPickerOpen(true);
            }}
            onFocus={() => setPackPickerOpen(true)}
          />
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          {packPickerOpen && (
            <>
              <button type="button" className="fixed inset-0 z-30 cursor-default" onClick={() => setPackPickerOpen(false)} aria-hidden />
              <div className="absolute left-0 right-0 top-11 z-40 max-h-80 overflow-y-auto rounded-lg border border-white/12 bg-[#12151d] shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
                {matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPackId(p.id);
                      setPackPicker("");
                      setPackPickerOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                      p.id === packId ? "bg-violet/20 text-white" : "text-white/70 hover:bg-white/8 hover:text-white"
                    }`}
                  >
                    <span className="min-w-0 truncate">{lang === "th" ? p.name : p.name_en || p.name}</span>
                    <span className="shrink-0 text-xs text-white/35">{p.price_points} pts</span>
                  </button>
                ))}
                {matches.length === 0 && (
                  <div className="px-3 py-4 text-center text-xs text-white/35">{lang === "th" ? "ไม่พบซองที่ค้นหา" : "No packs found"}</div>
                )}
                {matches.length > 0 && (
                  <div className="sticky bottom-0 bg-[#12151d] px-3 py-2 text-center text-[11px] text-white/30">
                    {lang === "th" ? `ทั้งหมด ${matches.length} ซอง — เลื่อนเลือกได้เลย หรือพิมพ์เพื่อกรอง` : `${matches.length} packs — scroll to browse or type to filter`}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div className="font-display text-sm font-semibold">{lang === "th" ? "สัดส่วนน้ำหนัก (%)" : "Tier weights (%)"}</div>
            <Badge className={Math.abs(total - 100) < 0.01 ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-red-400/30 bg-red-500/10 text-red-300"}>
              {lang === "th" ? "รวม" : "Sum"} {total.toFixed(2)}%
            </Badge>
          </div>
          <div className="mt-4 space-y-3">
            {tiers.map((tr) => {
              const val = weights[tr.code] ?? 0;
              const orig = original[tr.code] ?? 0;
              return (
                <div key={tr.code}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-white/70">
                      <span className="h-2 w-2 rounded-full" style={{ background: tr.color }} />
                      {lang === "th" ? tr.name_th : tr.name_en}
                    </span>
                    <div className="flex items-center gap-2">
                      {orig !== val && (
                        <span className={val > orig ? "text-emerald-400" : "text-red-300"}>
                          {val > orig ? "▲" : "▼"} {Math.abs(val - orig).toFixed(1)}
                        </span>
                      )}
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        max={100}
                        value={val}
                        onChange={(e) => setWeights((w) => ({ ...w, [tr.code]: Math.max(0, Number(e.target.value)) }))}
                        className="w-20 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-right font-mono text-xs"
                      />
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={0.5}
                    value={Math.min(50, val)}
                    onChange={(e) => setWeights((w) => ({ ...w, [tr.code]: Number(e.target.value) }))}
                    className="h-1.5 w-full accent-violet"
                    style={{ accentColor: tr.color }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-4 border-t border-white/8 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button className="whitespace-nowrap" onClick={save} loading={busy} disabled={!dirty || Math.abs(total - 100) > 0.01}>
                <Save className="h-4 w-4" /> {t("admin.save.rates")}
              </Button>
              <Button variant="ghost" className="whitespace-nowrap" onClick={() => setWeights({ ...original })} disabled={!dirty}>
                {lang === "th" ? "ย้อนกลับ" : "Revert"}
              </Button>
              <span className="mx-1 h-5 w-px bg-white/10" />
              <Button variant="ghost" className="whitespace-nowrap" onClick={simulate} loading={simBusy}>
                <FlaskConical className="h-4 w-4" /> {lang === "th" ? "จำลอง 1,000 ซอง" : "Simulate 1,000"}
              </Button>
              <Button variant="gold" className="whitespace-nowrap" onClick={autoBalance} loading={busy} disabled={!packId}>
                <Wand2 className="h-4 w-4" /> {lang === "th" ? "ปรับอัตโนมัติ" : "Auto-balance"}
              </Button>
            </div>
            <div className="mt-3 rounded-xl border border-red-400/15 bg-red-500/[0.04] p-3">
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-red-300/70">{lang === "th" ? "โซนรีเซ็ต — ใช้ด้วยความระวัง" : "Reset zone — use with care"}</div>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" onClick={resetDefaults} loading={busy} disabled={!packId} className="whitespace-nowrap text-red-300/80 hover:text-red-200">
                  <RotateCcw className="h-4 w-4" /> {lang === "th" ? "คืนค่าเริ่มต้นซองนี้" : "Reset this pack"}
                </Button>
                <Button variant="ghost" onClick={resetAll} loading={busy} className="whitespace-nowrap text-red-300/80 hover:text-red-200">
                  <RotateCcw className="h-4 w-4" /> {lang === "th" ? "คืนค่าทุกซอง" : "Reset all packs"}
                </Button>
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-white/30">
            {lang === "th"
              ? "ระบบต้องบันทึกได้เฉพาะเมื่อน้ำหนักรวม = 100% ทุกครั้งจะถูกบันทึกใน Audit Log"
              : "Saving requires weights to total 100%. Every change is audit-logged."}
          </p>
        </Card>

        <div className="space-y-3">
          {sim ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Stat label={t("admin.ev")} value={fmt(Math.round(sim.expected_value))} hint={`${pack?.price_points ?? 0} pts / pack`} />
                <Stat label={t("admin.rtp")} value={`${sim.rtp_pct}%`} accent={sim.rtp_pct > 85 ? "text-red-400" : sim.rtp_pct > 65 ? "text-amber-400" : "text-emerald-400"} />
                <Stat label={t("admin.margin")} value={`${sim.margin_pct}%`} accent="text-gold" />
                <Stat label="Ultra+" value={`${sim.ultra_plus_pct}%`} hint={`secret ${sim.secret_hits}/${sim.runs}`} />
              </div>
              <Card className="p-4">
                <div className="mb-2 text-xs font-semibold text-white/70">{lang === "th" ? "การกระจายที่ได้ (1,000 ซอง)" : "Distribution (1,000 packs)"}</div>
                <div className="space-y-1.5">
                  {Object.entries(sim.tier_counts).map(([tier, count]) => {
                    const meta = tiers.find((x) => x.code === tier);
                    const maxCount = Math.max(...Object.values(sim.tier_counts));
                    return (
                      <div key={tier} className="flex items-center gap-2 text-[11px]">
                        <span className="w-20 text-white/55">{meta ? (lang === "th" ? meta.name_th : meta.name_en) : tier}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                          <div className="h-full rounded-full" style={{ width: `${(count / maxCount) * 100}%`, background: meta?.color ?? "#888" }} />
                        </div>
                        <span className="w-10 text-right font-mono text-white/40">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </>
          ) : (
            <Card className="p-6 text-center">
              <Wand2 className="mx-auto h-8 w-8 text-white/20" />
              <p className="mt-2 text-sm text-white/40">
                {lang === "th" ? "กดจำลองเพื่อดู EV, RTP และการกระจายการ์ดก่อนบันทึกจริง" : "Run a simulation to preview EV, RTP and distribution."}
              </p>
            </Card>
          )}
          <Card className="p-4 text-[11px] leading-relaxed text-white/40">
            <div className="mb-1 font-semibold text-white/60">{lang === "th" ? "อ่านค่านี้ยังไง" : "How to read this"}</div>
            {lang === "th"
              ? "RTP = มูลค่าขายคืนที่จ่ายให้ผู้เล่นหารด้วยราคาซอง ถ้า RTP 70% ร้านเหลือ margin 30% ของทุกพอยต์ที่ถูกใช้ แนะนำช่วง 60–80%"
              : "RTP = buyback value paid ÷ pack price. 70% RTP leaves ~30% margin. 60–80% is the healthy range."}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function AdminRates() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <RatesInner />
    </Suspense>
  );
}
