"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ExternalLink, Scale, ShieldCheck, X } from "lucide-react";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { fmt } from "@/lib/utils";

/**
 * Fairness / verification page.
 *
 * Every upgrade result is stored with the chance it was played at, the roll that decided it
 * and the vault values involved, so a player can check the history themselves instead of
 * taking our word for it. The page also states the exact odds formula and gives the role of
 * each number, so the numbers on the game screen can be re-derived by hand.
 */

type Item = {
  created_at: string;
  success: boolean;
  chance: number;
  roll: number;
  submitted_value: number;
  target_value: number;
  reward_name: string | null;
  reward_image: string | null;
};

type History = {
  me: {
    attempts: number;
    wins: number;
    chance_sum: number;
    submitted_sum: number;
    won_sum: number;
    best_multiplier: number;
  } | null;
  items: Item[];
};

const PROJECT_REF = "mzspbgebttteegyvztmf";

export default function UpgradeFairnessPage() {
  const { profile, loading } = useAuth();
  const { t, lang } = useI18n();
  const th = lang === "th";
  const [history, setHistory] = useState<History | null>(null);
  const [config, setConfig] = useState<{ max_chance: number; difficulty_percent: number } | null>(null);

  const load = useCallback(async () => {
    const [h, c] = await Promise.all([
      supabase.rpc("tcg_upgrade_history", { p_limit: 50 }),
      supabase.rpc("tcg_upgrade_public_config"),
    ]);
    setHistory((h.data as History | null) ?? null);
    setConfig((c.data as { max_chance: number; difficulty_percent: number } | null) ?? null);
  }, []);

  useEffect(() => {
    if (!profile) return;
    void Promise.resolve().then(load);
  }, [load, profile]);

  const me = history?.me ?? null;
  const winRate = me && me.attempts > 0 ? (me.wins / me.attempts) * 100 : 0;
  const expected = me && me.attempts > 0 ? me.chance_sum / me.attempts : 0;

  // How far the observed win rate sits from the average chance played: the headline fairness check.
  const delta = useMemo(() => {
    if (!me || me.attempts < 5) return null;
    const sd = Math.sqrt(Math.max(1, me.attempts)) * 0.5;
    return Math.abs(winRate - expected) / Math.max(1, sd);
  }, [expected, me, winRate]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Link href="/games/upgrade" className="inline-flex items-center gap-1.5 text-xs text-white/45 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("games.upgrade.title")}
      </Link>

      <div className="mt-3 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/25 bg-gold/10">
          <Scale className="h-5 w-5 text-gold" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-black tracking-tight">
            {th ? "ตรวจสอบความโปร่งใส" : "Verify fairness"}
          </h1>
          <p className="mt-1 text-xs leading-5 text-white/45">
            {th
              ? "ทุกครั้งที่ตีบวก ระบบจะบันทึกโอกาสที่คุณเล่น ทอยที่ตัดสินผล และมูลค่าการ์ดที่ใช้ไว้ในฐานข้อมูล — คุณตรวจย้อนหลังได้เองทั้งหมด"
              : "Every upgrade stores the chance you played, the roll that decided it and the values involved — you can check all of it yourself."}
          </p>
        </div>
      </div>

      {/* ── formula ─────────────────────────────────────────────── */}
      <Card className="mt-5 p-4">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/35">
          {th ? "สูตรที่ใช้จริงบนเซิร์ฟเวอร์" : "The exact formula, server-side"}
        </div>
        <pre className="mt-2 overflow-x-auto rounded-lg border border-white/[0.07] bg-black/40 p-3 text-[11px] leading-5 text-emerald-200/80">
{`chance = floor(submitted_value / target_value × difficulty)
chance = clamp(chance, 1, max_chance)     -- cap ${config?.max_chance ?? 70}%
roll   = 1..100                            -- crypto random per attempt
win    = roll <= chance`}
        </pre>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2">
            <div className="text-[9px] uppercase tracking-wider text-white/30">{th ? "ตัวคูณความยาก" : "Difficulty"}</div>
            <div className="font-display text-sm font-bold text-white/85">{config?.difficulty_percent ?? 100}%</div>
          </div>
          <div className="rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2">
            <div className="text-[9px] uppercase tracking-wider text-white/30">{th ? "เพดานโอกาส" : "Chance cap"}</div>
            <div className="font-display text-sm font-bold text-white/85">{config?.max_chance ?? 70}%</div>
          </div>
        </div>
        <p className="mt-2 text-[10px] leading-4 text-white/35">
          {th
            ? "โอกาสถูกคำนวณจากมูลค่าซื้อคืนของการ์ดที่ใส่เข้าไป เทียบกับมูลค่าการ์ดเป้าหมาย แล้วจึงถูกจำกัดเพดาน · ทอยถูกสร้างด้วย crypto random ไม่ขึ้นกับเบราว์เซอร์หรือตัวเลขก่อนหน้า"
            : "The chance comes from the buyback value of the cards you submit against the target value, then capped. The roll is generated with a crypto random source and depends on nothing in your browser or on past results."}
        </p>
      </Card>

      {/* ── my stats ────────────────────────────────────────────── */}
      {loading ? (
        <Skeleton className="mt-4 h-32" />
      ) : !profile ? (
        <Card className="mt-4 p-8 text-center text-sm text-white/45">
          {th ? "เข้าสู่ระบบเพื่อดูประวัติการเล่นของคุณ" : "Sign in to see your own record."}
          <div className="mt-3">
            <Link href="/login">
              <Button variant="gold" size="sm">{t("games.upgrade.signin")}</Button>
            </Link>
          </div>
        </Card>
      ) : (
        <Card className="mt-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white/85">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              {th ? "ผลของคุณ" : "Your record"}
            </div>
            {delta !== null && (
              <Badge className={delta <= 2 ? "border-emerald-400/30 bg-emerald-500/10 text-[9px] text-emerald-300" : "border-amber-400/30 bg-amber-400/10 text-[9px] text-amber-200"}>
                {delta <= 2 ? (th ? "อยู่ในเกณฑ์ปกติ" : "within expected range") : th ? "ต่างจากค่าเฉลี่ย" : "outside expected range"}
              </Badge>
            )}
          </div>

          {history === null ? (
            <Skeleton className="mt-3 h-20" />
          ) : !me || me.attempts === 0 ? (
            <p className="mt-3 text-xs text-white/40">
              {th ? "ยังไม่มีประวัติ — ลองตีบวกสักครั้งแล้วกลับมาดู" : "No attempts yet — play one and come back."}
            </p>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: th ? "ครั้งที่เล่น" : "Attempts", value: fmt(me.attempts) },
                  { label: th ? "อัตราชนะจริง" : "Actual win rate", value: `${winRate.toFixed(1)}%` },
                  { label: th ? "โอกาสเฉลี่ยที่เล่น" : "Avg chance played", value: `${expected.toFixed(1)}%` },
                  { label: th ? "กำไรสุทธิ (พอยต์)" : "Net points", value: `${me.won_sum - me.submitted_sum > 0 ? "+" : ""}${fmt(me.won_sum - me.submitted_sum)}` },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-lg border border-white/[0.07] bg-black/25 px-2.5 py-2">
                    <div className="text-[9px] uppercase leading-3 tracking-wider text-white/30">{stat.label}</div>
                    <div className="mt-0.5 font-display text-sm font-bold tabular-nums text-white/85">{stat.value}</div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10px] leading-4 text-white/35">
                {th
                  ? "ถ้าอัตราชนะจริงใกล้เคียงกับโอกาสเฉลี่ยที่คุณเล่น แปลว่าผลลัพธ์เป็นไปตามความน่าจะเป็นปกติ (เล่นน้อยครั้งอาจแกว่งได้)"
                  : "If your real win rate sits close to the average chance you played, the results follow plain probability (small samples swing a lot)."}
              </p>
            </>
          )}
        </Card>
      )}

      {/* ── log ─────────────────────────────────────────────────── */}
      <Card className="mt-4 p-4">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/35">
          {th ? "บันทึกล่าสุด (ตรวจย้อนหลังได้)" : "Recent log (auditable)"}
        </div>
        {history === null ? (
          <Skeleton className="mt-3 h-24" />
        ) : history.items.length === 0 ? (
          <p className="mt-3 text-xs text-white/40">{th ? "ยังไม่มีบันทึก" : "No entries yet."}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[11px]">
              <thead className="text-[9px] uppercase tracking-wider text-white/30">
                <tr>
                  <th className="pb-1.5 font-medium">{th ? "เวลา" : "Time"}</th>
                  <th className="pb-1.5 font-medium">{th ? "ทอย / โอกาส" : "Roll / chance"}</th>
                  <th className="pb-1.5 font-medium">{th ? "ใช้ไป" : "Submitted"}</th>
                  <th className="pb-1.5 font-medium">{th ? "เป้าหมาย" : "Target"}</th>
                  <th className="pb-1.5 text-right font-medium">{th ? "ผล" : "Result"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {history.items.map((item) => (
                  <tr key={`${item.created_at}-${item.roll}`} className="tabular-nums text-white/65">
                    <td className="py-1.5 text-white/35">
                      {new Date(item.created_at).toLocaleString(th ? "th-TH" : "en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="py-1.5">
                      <span className={item.success ? "text-emerald-300" : "text-red-300"}>{item.roll}</span>
                      <span className="text-white/25"> / {item.chance}</span>
                    </td>
                    <td className="py-1.5">{fmt(item.submitted_value)}</td>
                    <td className="py-1.5">{fmt(item.target_value)}</td>
                    <td className="py-1.5 text-right">
                      {item.success ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300"><Check className="h-3 w-3" />win</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-300"><X className="h-3 w-3" />miss</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <a
          href={`https://supabase.com/dashboard/project/${PROJECT_REF}/sql/new`}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1 text-[10px] text-white/30 underline decoration-white/15 underline-offset-2 transition hover:text-white/70"
        >
          <ExternalLink className="h-3 w-3" /> {th ? "ดูตารางดิบ tcg_upgrade_attempts" : "Inspect the tcg_upgrade_attempts table"}
        </a>
      </Card>

      <p className="mt-6 text-center text-[10px] leading-4 text-white/25">
        {th
          ? "ทุกรายการถูกบันทึกพร้อมกันกับการตัดสินผลในฐานข้อมูลเดียวกัน จึงแก้ย้อนหลังไม่ได้โดยไม่ทิ้งร่องรอย"
          : "Every row is written in the same transaction that settles the attempt, so results cannot be rewritten without a trace."}
      </p>
    </div>
  );
}
