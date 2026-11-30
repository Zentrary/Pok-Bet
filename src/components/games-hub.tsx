"use client";

import Link from "next/link";
import { ArrowRight, Coins, Gamepad2, Layers, Target, Zap } from "lucide-react";
import { Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export function GamesHub() {
  const { t, lang } = useI18n();
  const th = lang === "th";

  const steps = [
    { icon: Layers, title: t("games.upgrade.inventory"), body: th ? "เลือกการ์ดจากคลังของคุณ" : "Pick cards from your vault" },
    { icon: Target, title: t("games.upgrade.target"), body: th ? "เลือกการ์ดเป้าหมายที่ต้องการ" : "Choose the card you want" },
    { icon: Coins, title: t("games.upgrade.chance"), body: th ? "ยิ่งส่งมูลค่ามาก ยิ่งมีโอกาสสูง" : "More value, better odds" },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
            <Gamepad2 className="h-3.5 w-3.5" /> {t("games.hub.kicker")}
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">{t("games.hub.title")}</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-6 text-white/45">{t("games.hub.sub")}</p>
        </div>
      </div>

      <Link
        href="/games/upgrade"
        className="group mt-6 block rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 transition hover:border-violet/40 hover:bg-white/[0.04] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-violet/25 bg-violet/10 text-violet-200">
              <Zap className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white">{t("games.upgrade.title")}</h2>
              <p className="mt-1 max-w-md text-xs leading-5 text-white/45">{t("games.upgrade.sub")}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-violet px-3.5 py-2 text-xs font-semibold text-white transition group-hover:brightness-110">
            {t("games.hub.play")} <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>

        <div className="mt-5 grid gap-2 border-t border-white/[0.06] pt-4 sm:grid-cols-3">
          {steps.map((step, index) => (
            <div key={step.title} className="flex items-center gap-2.5 rounded-lg bg-black/20 px-3 py-2.5">
              <step.icon className="h-3.5 w-3.5 shrink-0 text-white/30" />
              <div className="min-w-0">
                <div className="truncate text-[11px] font-semibold text-white/75">
                  <span className="mr-1 text-white/30">{index + 1}.</span>
                  {step.title}
                </div>
                <div className="truncate text-[10px] text-white/35">{step.body}</div>
              </div>
            </div>
          ))}
        </div>
      </Link>

      <Card className="mt-3 flex items-center gap-3 p-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-white/35">
          <Gamepad2 className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white/60">{t("games.hub.soon.title")}</div>
          <div className="truncate text-[11px] text-white/35">{t("games.hub.soon.body")}</div>
        </div>
        <span className="shrink-0 rounded-md bg-white/[0.06] px-2 py-1 text-[10px] font-medium text-white/40">{t("games.hub.soon")}</span>
      </Card>
    </div>
  );
}
