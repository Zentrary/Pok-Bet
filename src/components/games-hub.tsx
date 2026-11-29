"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronRight, CircleDashed, Gamepad2, Layers, Sparkles, Zap } from "lucide-react";
import { Card } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export function GamesHub() {
  const { t } = useI18n();

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-11">
      <section className="relative isolate overflow-hidden rounded-[30px] border border-violet-300/15 bg-[#0a0d13] px-5 py-8 shadow-[0_30px_90px_-55px_rgba(124,92,255,0.7)] sm:px-9 sm:py-11 lg:px-12">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(70%_100%_at_8%_0%,rgba(124,92,255,0.24),transparent_65%),radial-gradient(55%_95%_at_100%_10%,rgba(34,211,238,0.14),transparent_60%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-[44%] bg-[linear-gradient(115deg,transparent_0_18%,rgba(255,255,255,0.025)_18.2%_18.7%,transparent_19%_40%,rgba(255,255,255,0.02)_40.2%_40.7%,transparent_41%)] lg:block" />

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-violet-200/75">
          <Gamepad2 className="h-4 w-4 text-cyan" />
          <span>{t("games.hub.kicker")}</span>
          <span className="mx-1 h-1 w-1 rounded-full bg-gold/80" />
          <span className="text-white/35">{t("games.hub.strapline")}</span>
        </div>
        <div className="mt-5 grid items-end gap-7 lg:grid-cols-[minmax(0,1fr)_310px]">
          <div>
            <h1 className="max-w-3xl font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              {t("games.hub.title")}
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/55 sm:text-base">{t("games.hub.sub")}</p>
          </div>
          <div className="hidden rounded-2xl border border-white/10 bg-black/20 p-4 lg:block">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-white/35">
              <span>COLLECTION MODE</span>
              <span className="text-cyan">01 / 01</span>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/20 bg-gold/10 text-gold">
                <Layers className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white/85">TCGBet Arcade</div>
                <div className="mt-0.5 text-xs text-white/35">A new way to play your vault</div>
              </div>
              <Sparkles className="ml-auto h-4 w-4 text-violet-200/65" />
            </div>
          </div>
        </div>
      </section>

      <div className="mb-3 mt-9 flex items-end justify-between gap-3 sm:mt-11">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold/70">{t("games.hub.featured")}</div>
          <h2 className="mt-1 font-display text-xl font-bold text-white sm:text-2xl">{t("games.upgrade.title")}</h2>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/40 sm:inline-flex">
          <CircleDashed className="h-3.5 w-3.5 text-cyan/70" />
          CARD GAME · 01
        </span>
      </div>

      <Link
        href="/games/upgrade"
        className="group relative block overflow-hidden rounded-[26px] border border-white/10 bg-[#10141d] transition duration-300 hover:-translate-y-0.5 hover:border-violet-300/35 hover:shadow-[0_25px_80px_-45px_rgba(124,92,255,0.65)]"
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_100%_at_90%_20%,rgba(124,92,255,0.15),transparent_70%),linear-gradient(120deg,rgba(255,255,255,0.035),transparent_45%)]" />
        <div className="relative grid items-center gap-7 px-5 py-6 sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,1fr)_280px] lg:px-10">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan/20 bg-cyan/5 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.16em] text-cyan/85">
              <Zap className="h-3 w-3" />
              GAME 01 · THE FORGE
            </div>
            <h3 className="mt-4 font-display text-2xl font-extrabold text-white sm:text-3xl">{t("games.upgrade.title")}</h3>
            <p className="mt-2 max-w-xl text-sm leading-6 text-white/50">{t("games.upgrade.sub")}</p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet to-[#9d7bff] px-4 py-3 text-sm font-bold text-white shadow-[0_12px_30px_-14px_rgba(124,92,255,0.85)] transition group-hover:brightness-110">
              {t("games.hub.play")}
              <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </div>
          </div>

          <div aria-hidden className="relative mx-auto hidden h-48 w-56 sm:block">
            <div className="absolute left-7 top-7 h-36 w-24 rotate-[-15deg] rounded-2xl border border-cyan/20 bg-[#0c1520] shadow-xl">
              <div className="absolute inset-2 rounded-xl border border-white/5 bg-[radial-gradient(circle_at_50%_38%,rgba(34,211,238,0.2),transparent_45%),linear-gradient(160deg,#152538,#0a0c12)]" />
            </div>
            <div className="absolute right-6 top-2 h-40 w-28 rotate-[11deg] rounded-2xl border border-violet-200/25 bg-[#17152a] shadow-2xl shadow-violet-950/70">
              <div className="absolute inset-2 rounded-xl border border-gold/20 bg-[radial-gradient(circle_at_50%_36%,rgba(245,194,75,0.18),transparent_46%),linear-gradient(160deg,#211b37,#0b0d14)]" />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-[9px] font-black tracking-[0.22em] text-gold/75">TCGBET</span>
                <span className="mt-2 flex h-11 w-11 items-center justify-center rounded-full border border-violet-200/25 bg-violet/15 text-violet-100 shadow-[0_0_34px_-10px_rgba(124,92,255,0.9)]">
                  <Sparkles className="h-5 w-5" />
                </span>
                <span className="mt-2 text-[9px] font-bold uppercase tracking-[0.17em] text-white/50">UPGRADE</span>
              </div>
            </div>
            <div className="absolute bottom-3 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-gold/25 bg-[#18140b] text-gold shadow-lg">
              <Zap className="h-4 w-4" />
            </div>
          </div>
        </div>
      </Link>

      <section className="mt-5 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(260px,0.65fr)]">
        <Card className="relative overflow-hidden p-5 sm:p-6">
          <div aria-hidden className="absolute -right-8 -top-10 h-40 w-40 rounded-full bg-cyan/5 blur-3xl" />
          <div className="relative flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/50">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.17em] text-white/35">{t("games.hub.soon")}</div>
              <h3 className="mt-1 font-display text-lg font-bold text-white/85">{t("games.hub.soon.title")}</h3>
              <p className="mt-2 max-w-xl text-sm leading-6 text-white/45">{t("games.hub.soon.body")}</p>
            </div>
          </div>
        </Card>
        <div className="flex items-center gap-3 rounded-2xl border border-white/7 bg-white/[0.025] px-5 py-4 text-sm text-white/40">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-violet-200/65"><CircleDashed className="h-4 w-4" /></span>
          <span className="flex-1">{t("games.hub.soon.extra")}</span>
          <ChevronRight className="h-4 w-4 text-white/20" />
        </div>
      </section>
    </div>
  );
}
