"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useEffect, useRef, useState } from "react";
import { Banknote, BookOpen, ChevronRight, Coins, History, Layers, LayoutDashboard, LogOut, Mail, Menu, Shield, UserRound, Volume2, VolumeX, Wallet, X } from "lucide-react";
import { FacebookIcon, InstagramIcon, TikTokIcon } from "@/components/social-icons";
import { useAuth } from "@/components/providers";
import { supabase } from "@/lib/supabase";
import { useI18n, type Lang } from "@/lib/i18n";
import { isSoundEnabled, setSoundEnabled, sfx, unlockAudio } from "@/lib/sound";
import { fmt } from "@/lib/utils";
import { Button, useBodyScrollLock } from "@/components/ui";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { profile, balance, isStaff, signOut } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [drawerScrollY, setDrawerScrollY] = useState<number | undefined>();
  const [sound, setSound] = useState(true);
  useBodyScrollLock(open, drawerScrollY);
  const [maintenance, setMaintenance] = useState<{ active: boolean; message: string | null }>({ active: false, message: null });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoBroken, setLogoBroken] = useState(false);
  const [contacts, setContacts] = useState<{ key: string; label: string; url: string }[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);

  useDeferredEffect(() => setSound(isSoundEnabled()), []);
  // The drawer is keyed by route. Closing it when the route changes is derived state, so it is
  // applied once per navigation through a guard ref inside the effect (no render-time write).
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    setOpen(false);
    setMenuOpen(false);
  }, [pathname]);
  // CHANGED: a hidden mobile drawer must not leave the desktop page locked.
  useEffect(() => {
    const closeOnDesktop = () => {
      if (window.matchMedia("(min-width: 64rem)").matches) setOpen(false);
    };
    window.addEventListener("resize", closeOnDesktop);
    return () => window.removeEventListener("resize", closeOnDesktop);
  }, []);
  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .in("key", ["store_status", "maintenance_message", "logo_url", "contact_facebook", "contact_tiktok", "contact_instagram", "contact_email"])
      .then(({ data }) => {
        const map = new Map((data ?? []).map((r) => [r.key, r.value]));
        const status = String(map.get("store_status") ?? "open").replace(/"/g, "");
        setMaintenance({
          active: status !== "open",
          message: map.get("maintenance_message") ? String(map.get("maintenance_message")).replace(/"/g, "") : null,
        });
        const logo = map.get("logo_url");
        setLogoUrl(logo ? String(logo).replace(/^"|"$/g, "").trim() || null : null);
        const clean = (k: string) => (map.get(k) ? String(map.get(k)).replace(/^"|"$/g, "").trim() : "");
        const list = [
          { key: "facebook", label: "Facebook", url: clean("contact_facebook") },
          { key: "tiktok", label: "TikTok", url: clean("contact_tiktok") },
          { key: "instagram", label: "Instagram", url: clean("contact_instagram") },
          { key: "email", label: "Email", url: clean("contact_email") },
        ].filter((c) => c.url);
        setContacts(list);
      });
  }, []);

  const links = [
    { href: "/", label: t("nav.home") },
    { href: "/packs", label: t("nav.packs") },
    { href: "/games", label: t("nav.games") },
    { href: "/live", label: t("nav.live") },
    { href: "/leaderboard", label: t("nav.leaderboard") },
  ];
  const isLinkActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  // CHANGED: the dragon-slot kiosk shell was removed with the slot cabinets.
  return (
    <div className="flex min-h-dvh flex-col">
      {maintenance.active && (
        <div className="bg-amber-500 px-4 py-2 text-center text-xs font-semibold text-black">
          {maintenance.message || (lang === "th" ? "ขณะนี้ร้านปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่ภายหลัง" : "We are temporarily under maintenance. Please check back soon.")}
        </div>
      )}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#07080b]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            {logoUrl && !logoBroken && (
              <img
                src={logoUrl}
                alt=""
                aria-hidden
                onError={() => setLogoBroken(true)}
                className="h-9 w-9 shrink-0 rounded-[10px] object-contain"
              />
            )}
            <span className="font-display text-lg font-extrabold tracking-tight">
              TCG<span className="gold-text">Bet</span>
            </span>
          </Link>

          <nav className="ml-4 hidden items-center gap-1 lg:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={`relative rounded-md pl-5 pr-3 py-2 text-[13px] font-medium tracking-tight transition ${
                  isLinkActive(l.href)
                    ? "text-white before:absolute before:left-1 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-gold"
                    : "text-white/55 hover:text-white"
                }`}
              >
                {l.label}
              </Link>
            ))}
            {isStaff && (
              <Link
                href="/admin"
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition ${
                  pathname.startsWith("/admin") ? "bg-gold/15 text-gold" : "text-gold/70 hover:bg-gold/10 hover:text-gold"
                }`}
              >
                <Shield className="h-4 w-4" /> {t("nav.admin")}
              </Link>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {/* CHANGED: phones had no balance in the bar at all — a gold chip keeps the point
                count visible on every page without opening the drawer. */}
            {profile && (
              <Link
                href="/account"
                className="flex items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1.5 text-xs font-bold text-gold sm:hidden"
                aria-label={`${t("common.points")} ${fmt(balance)}`}
              >
                <Coins className="h-4 w-4" />
                <span className="font-mono tabular-nums">{fmt(balance)}</span>
              </Link>
            )}
            <button
              aria-label="sound"
              onClick={() => {
                const v = !sound;
                setSound(v);
                setSoundEnabled(v);
                if (v) {
                  unlockAudio();
                  sfx.coin();
                }
              }}
              // CHANGED (Round 70): on a 320px screen the balance chip plus four controls no
              // longer fit; the sound toggle is the one control a phone can live without.
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/5 hover:text-white max-[359px]:hidden"
            >
              {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <div className="flex overflow-hidden rounded-lg border border-white/12 text-xs">
              {(["th", "en"] as Lang[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLang(l)}
                  className={`px-2.5 py-1.5 uppercase ${lang === l ? "bg-white/15 text-white" : "text-white/50 hover:text-white"}`}
                >
                  {l}
                </button>
              ))}
            </div>

            {profile ? (
              <>
                <Link
                  href="/account"
                  className="hidden items-center gap-1.5 rounded-lg border border-gold/25 bg-gold/10 px-3 py-2 text-sm font-semibold text-gold sm:flex"
                >
                  <Coins className="h-4 w-4" /> {fmt(balance)}
                </Link>
                <div className="relative hidden items-center gap-2 sm:flex">
                  <button
                    onClick={() => setMenuOpen((v) => !v)}
                    className="flex items-center gap-2 rounded-lg px-1.5 py-1 transition hover:bg-white/5"
                    aria-label="profile menu"
                  >
                    {profile.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt=""
                        className="h-8 w-8 rounded-full border border-white/15 object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-violet to-cyan text-sm font-bold text-black">
                        {(profile.display_name || profile.username).charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="max-w-24 truncate text-sm text-white/70">{profile.display_name || profile.username}</span>
                  </button>
                  {menuOpen && (
                    <>
                      <button className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} aria-hidden />
                      <div className="absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-xl border border-white/12 bg-[#141720] py-1.5 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]">
                        <div className="px-3.5 pb-1.5 pt-1 text-[11px] text-white/35">@{profile.username}</div>
                        {[
                          { href: "/account/profile", label: lang === "th" ? "โปรไฟล์ของฉัน" : "My profile", icon: UserRound },
                          { href: "/account/game-guide", label: lang === "th" ? "คู่มือเกม" : "Game guide", icon: BookOpen },
                          { href: "/account/topup", label: t("wallet.topup"), icon: Wallet },
                          { href: "/account/withdraw", label: t("wallet.withdraw"), icon: Banknote },
                          { href: "/account/vault", label: t("nav.vault"), icon: Layers },
                          { href: "/account/history", label: t("wallet.historyAll"), icon: History },
                          { href: "/account", label: t("nav.wallet"), icon: Coins },
                        ].map((m) => (
                          <Link
                            key={m.href}
                            href={m.href}
                            className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-white/70 transition hover:bg-white/6 hover:text-white"
                          >
                            <m.icon className="h-4 w-4" /> {m.label}
                          </Link>
                        ))}
                        <button
                          onClick={() => void signOut()}
                          className="flex w-full items-center gap-2.5 border-t border-white/8 px-3.5 py-2 text-sm text-red-300/80 transition hover:bg-white/6 hover:text-red-300"
                        >
                          <LogOut className="h-4 w-4" /> {lang === "th" ? "ออกจากระบบ" : "Sign out"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <Link href="/login">
                  <Button variant="ghost" size="sm">
                    {t("nav.login")}
                  </Button>
                </Link>
                <Link href="/register">
                  <Button size="sm">{t("nav.register")}</Button>
                </Link>
              </div>
            )}

            <button
              onClick={() => {
                // CHANGED: capture before expanding the header changes scroll anchoring.
                if (!open) setDrawerScrollY(window.scrollY);
                setOpen((o) => !o);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/5 lg:hidden"
              aria-label="menu"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {open && (
          <div
            className="max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain touch-pan-y border-t border-white/8 bg-[#07080b] px-4 pb-4 lg:hidden"
            onClickCapture={(event) => {
              // CHANGED: unlock before a drawer link navigates so the new page can scroll normally.
              if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
            }}
          >
            <nav className="grid gap-1 py-2">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`flex items-center justify-between rounded-md px-3 py-2.5 text-sm transition ${
                    isLinkActive(l.href) ? "bg-white/10 text-white" : "text-white/75 hover:bg-white/5"
                  }`}
                >
                  {l.label}
                  <ChevronRight className="h-4 w-4 text-white/25" />
                </Link>
              ))}
              {isStaff && (
                <Link href="/admin" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-gold">
                  <LayoutDashboard className="h-4 w-4" /> {t("nav.admin")}
                </Link>
              )}
            </nav>

            {/* account section — same destinations as the desktop dropdown, sized for thumbs */}
            {profile && (
              <div className="mt-1 rounded-xl border border-white/8 bg-white/[0.03] p-2">
                <div className="flex items-center gap-2.5 px-2 pb-2 pt-1">
                  {profile.avatar_url ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={profile.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full border border-white/15 object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet to-cyan text-sm font-bold text-black">
                      {(profile.display_name || profile.username).charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{profile.display_name || profile.username}</div>
                    {/* CHANGED: "1,680 pts" in grey read like part of the handle — the balance now
                        sits on its own gold pill with the word "points" spelled out. */}
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="flex items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/10 px-2 py-1 text-xs font-bold text-gold">
                        <Coins className="h-3.5 w-3.5" />
                        <span className="font-mono tabular-nums">{fmt(balance)}</span>
                        <span className="font-sans text-[11px] font-semibold text-gold/80">{t("common.points")}</span>
                      </span>
                      <span className="truncate text-[11px] text-white/30">@{profile.username}</span>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { href: "/account/profile", label: lang === "th" ? "โปรไฟล์ของฉัน" : "My profile", icon: UserRound },
                    { href: "/account/game-guide", label: lang === "th" ? "คู่มือเกม" : "Game guide", icon: BookOpen },
                    { href: "/account", label: t("nav.wallet"), icon: Coins },
                    { href: "/account/topup", label: t("wallet.topup"), icon: Wallet },
                    { href: "/account/withdraw", label: t("wallet.withdraw"), icon: Banknote },
                    { href: "/account/vault", label: t("nav.vault"), icon: Layers },
                    { href: "/account/history", label: t("wallet.historyAll"), icon: History },
                  ].map((m) => {
                    const active = m.href === "/account" ? pathname === m.href : pathname.startsWith(m.href);
                    return (
                      <Link
                        key={m.href}
                        href={m.href}
                        className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] font-medium transition ${
                          active ? "border-gold/40 bg-gold/10 text-gold" : "border-white/8 bg-white/[0.04] text-white/70 hover:bg-white/8 hover:text-white"
                        }`}
                      >
                        <m.icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{m.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-2 flex items-center gap-2">
              {profile ? (
                // CHANGED: red like the desktop exit row, so it never reads as just another tab.
                <Button
                  variant="outline"
                  className="w-full border-red-400/30 text-red-300 hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-200"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-4 w-4" /> {t("nav.logout")}
                </Button>
              ) : (
                <>
                  <Link href="/login" className="flex-1">
                    <Button variant="ghost" className="w-full">
                      {t("nav.login")}
                    </Button>
                  </Link>
                  <Link href="/register" className="flex-1">
                    <Button className="w-full">{t("nav.register")}</Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="mt-16 border-t border-white/8 bg-black/40">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-5 gap-y-7 px-4 py-8 sm:px-6 md:grid-cols-4 md:gap-8 md:py-10">
          <div className="col-span-2 min-w-0 md:col-span-1">
            <div className="font-display text-lg font-extrabold">
              TCG<span className="gold-text">Bet</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-white/55 md:hidden">
              {lang === "th" ? "พื้นที่สำหรับคนรักการ์ดและการสะสม" : "A place for card lovers and collectors."}
            </p>
          </div>
          <div className="min-w-0 text-sm">
            <div className="mb-2 font-semibold text-white/90 md:text-white/80">{lang === "th" ? "แพลตฟอร์ม" : "Platform"}</div>
            <ul className="space-y-1.5 text-white/65 md:text-white/45">
              <li><Link href="/packs" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{t("nav.packs")}</Link></li>
              <li><Link href="/games" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{t("nav.games")}</Link></li>
              <li><Link href="/account/vault" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{t("nav.vault")}</Link></li>
              <li><Link href="/account/pokedex" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{t("pokedex.title")}</Link></li>
              <li><Link href="/leaderboard" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{t("nav.leaderboard")}</Link></li>
            </ul>
          </div>
          <div className="min-w-0 text-sm">
            <div className="mb-2 font-semibold text-white/90 md:text-white/80">{lang === "th" ? "ช่วยเหลือ" : "Support"}</div>
            <ul className="space-y-1.5 text-white/65 md:text-white/45">
              <li><Link href="/help" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">FAQ</Link></li>
              <li><Link href="/legal" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{lang === "th" ? "กติกา & เงื่อนไข" : "Terms & odds"}</Link></li>
              <li><Link href="/status" className="inline-flex min-h-9 items-center leading-snug hover:text-white md:inline md:min-h-0 md:leading-5">{lang === "th" ? "สถานะระบบ" : "System status"}</Link></li>
              {contacts.length > 0 && (
                <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1.5">
                  {contacts.map((c) => {
                    const href = c.key === "email" ? `mailto:${c.url}` : c.url.startsWith("http") ? c.url : `https://${c.url}`;
                    const Icon = c.key === "facebook" ? FacebookIcon : c.key === "instagram" ? InstagramIcon : c.key === "tiktok" ? TikTokIcon : Mail;
                    return (
                      <a key={c.key} href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-9 items-center gap-1 hover:text-white md:min-h-0" aria-label={c.label}>
                        <Icon className="h-3.5 w-3.5" /> <span className="text-xs">{c.label}</span>
                      </a>
                    );
                  })}
                </li>
              )}
            </ul>
          </div>
          <div className="col-span-2 min-w-0 rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-sm text-white/65 md:col-span-1 md:text-white/45 md:rounded-none md:border-0 md:bg-transparent md:p-0">
            <div className="mb-2 font-semibold text-white/90 md:text-white/80">{lang === "th" ? "ความโปร่งใส" : "Transparency"}</div>
            <p className="break-words leading-relaxed">
              {lang === "th"
                ? "การสุ่มจริงทำงานบนเซิร์ฟเวอร์ ตรวจสอบย้อนหลังได้ และแสดงอัตราดรอปทุกซอง"
                : "Real rolls run server-side with auditable seeds and published drop rates."}
            </p>
          </div>
        </div>
        <div className="border-t border-white/6 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 text-center text-xs leading-relaxed text-white/45 md:text-white/30 md:px-0 md:py-4 md:leading-4">
          © 2026 TCGBet · {lang === "th" ? "สงวนลิขสิทธิ์ · เล่นอย่างมีสติ · 18+" : "All rights reserved · Play responsibly · 18+"}
        </div>
      </footer>
    </div>
  );
}
