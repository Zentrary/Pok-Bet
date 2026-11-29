"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronRight, Coins, LayoutDashboard, LogOut, Menu, Shield, Volume2, VolumeX, Wallet, X } from "lucide-react";
import { useAuth } from "@/components/providers";
import { supabase } from "@/lib/supabase";
import { useI18n, type Lang } from "@/lib/i18n";
import { isSoundEnabled, setSoundEnabled } from "@/lib/sound";
import { fmt } from "@/lib/utils";
import { Button } from "@/components/ui";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { profile, balance, isAdmin, isStaff, signOut, loading } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(true);
  const [maintenance, setMaintenance] = useState<{ active: boolean; message: string | null }>({ active: false, message: null });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoBroken, setLogoBroken] = useState(false);

  useEffect(() => setSound(isSoundEnabled()), []);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .in("key", ["store_status", "maintenance_message", "logo_url"])
      .then(({ data }) => {
        const map = new Map((data ?? []).map((r) => [r.key, r.value]));
        const status = String(map.get("store_status") ?? "open").replace(/"/g, "");
        setMaintenance({
          active: status !== "open",
          message: map.get("maintenance_message") ? String(map.get("maintenance_message")).replace(/"/g, "") : null,
        });
        const logo = map.get("logo_url");
        setLogoUrl(logo ? String(logo).replace(/^"|"$/g, "").trim() || null : null);
      });
  }, []);

  const links = [
    { href: "/", label: t("nav.home") },
    { href: "/packs", label: t("nav.packs") },
    { href: "/live", label: t("nav.live") },
    { href: "/leaderboard", label: t("nav.leaderboard") },
    { href: "/account/vault", label: t("nav.vault") },
    { href: "/account", label: t("nav.wallet") },
  ];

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
                className={`relative rounded-md px-3 py-2 text-[13px] font-medium tracking-tight transition ${
                  pathname === l.href
                    ? "text-white after:absolute after:inset-x-3 after:-bottom-[9px] after:h-[2px] after:rounded-full after:bg-gold"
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
            <button
              aria-label="sound"
              onClick={() => {
                const v = !sound;
                setSound(v);
                setSoundEnabled(v);
              }}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/5 hover:text-white sm:flex"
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
                <div className="hidden items-center gap-2 sm:flex">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt=""
                      className="h-8 w-8 rounded-full border border-white/15 object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  ) : null}
                  <span className="max-w-24 truncate text-sm text-white/70">{profile.display_name || profile.username}</span>
                  <button
                    onClick={() => void signOut()}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-white/50 hover:bg-white/5 hover:text-white"
                    aria-label="signout"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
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
              onClick={() => setOpen((o) => !o)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/5 lg:hidden"
              aria-label="menu"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {open && (
          <div className="border-t border-white/8 bg-[#07080b] px-4 pb-4 lg:hidden">
            <nav className="grid gap-1 py-2">
              {links.map((l) => (
                <Link key={l.href} href={l.href} className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-white/75 hover:bg-white/5">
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
            <div className="mt-2 flex items-center gap-2">
              {profile ? (
                <>
                  <Link href="/account" className="flex-1">
                    <Button variant="ghost" className="w-full">
                      <Wallet className="h-4 w-4" /> {fmt(balance)} {t("common.points")}
                    </Button>
                  </Link>
                  <Button variant="outline" onClick={() => void signOut()}>
                    {t("nav.logout")}
                  </Button>
                </>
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
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
          <div className="min-w-0">
            <div className="font-display text-lg font-extrabold">
              TCG<span className="gold-text">Bet</span>
            </div>
          </div>
          <div className="text-sm">
            <div className="mb-2 font-semibold text-white/80">{lang === "th" ? "แพลตฟอร์ม" : "Platform"}</div>
            <ul className="space-y-1.5 text-white/45">
              <li><Link href="/packs" className="hover:text-white">{t("nav.packs")}</Link></li>
              <li><Link href="/account/vault" className="hover:text-white">{t("nav.vault")}</Link></li>
              <li><Link href="/account/pokedex" className="hover:text-white">{t("pokedex.title")}</Link></li>
              <li><Link href="/leaderboard" className="hover:text-white">{t("nav.leaderboard")}</Link></li>
            </ul>
          </div>
          <div className="text-sm">
            <div className="mb-2 font-semibold text-white/80">{lang === "th" ? "ช่วยเหลือ" : "Support"}</div>
            <ul className="space-y-1.5 text-white/45">
              <li><Link href="/help" className="hover:text-white">FAQ</Link></li>
              <li><Link href="/legal" className="hover:text-white">{lang === "th" ? "กติกา & เงื่อนไข" : "Terms & odds"}</Link></li>
              <li><Link href="/status" className="hover:text-white">{lang === "th" ? "สถานะระบบ" : "System status"}</Link></li>
            </ul>
          </div>
          <div className="min-w-0 text-sm text-white/45">
            <div className="mb-2 font-semibold text-white/80">{lang === "th" ? "ความโปร่งใส" : "Transparency"}</div>
            <p className="break-words leading-relaxed">
              {lang === "th"
                ? "ทุกการสุ่มทำงานบนเซิร์ฟเวอร์ ตรวจสอบย้อนหลังได้ และแสดงอัตราดรอปทุกซอง"
                : "Every roll runs server-side with auditable seeds and published drop rates."}
            </p>
          </div>
        </div>
        <div className="border-t border-white/6 py-4 text-center text-xs text-white/30">
          © 2026 TCGBet · {lang === "th" ? "สงวนลิขสิทธิ์ · เล่นอย่างมีสติ · 18+" : "All rights reserved · Play responsibly · 18+"}
        </div>
      </footer>
    </div>
  );
}
