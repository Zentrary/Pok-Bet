"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Banknote, CreditCard, Database, Gamepad2, Gauge, Package, Receipt, Settings, ShieldAlert, Ticket, Truck, Users } from "lucide-react";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";

const items = [
  { href: "/admin", icon: BarChart3, key: "admin.dash" },
  { href: "/admin/topups", icon: Receipt, key: "admin.topups" },
  { href: "/admin/withdrawals", icon: Banknote, key: "admin.withdrawals" },
  { href: "/admin/packs", icon: Package, key: "admin.packs" },
  { href: "/admin/cards", icon: CreditCard, key: "admin.cards" },
  { href: "/admin/rates", icon: Gauge, key: "admin.rates" },
  { href: "/admin/codes", icon: Ticket, key: "admin.codes" },
  { href: "/admin/shipping", icon: Truck, key: "admin.shipping" },
  { href: "/admin/users", icon: Users, key: "admin.users" },
  { href: "/admin/sync", icon: Database, key: "admin.sync" },
  { href: "/admin/games", icon: Gamepad2, key: "admin.games" },
] as const;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { isStaff, loading, profile } = useAuth();
  const { t, lang } = useI18n();
  const pathname = usePathname();

  if (loading) return <div className="p-10 text-sm text-white/40">{t("common.loading")}</div>;

  if (!isStaff)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-400/60" />
        <h1 className="mt-3 font-display text-xl font-bold">{lang === "th" ? "ไม่มีสิทธิ์เข้าถึง" : "Access denied"}</h1>
        <p className="mt-2 text-sm text-white/45">
          {lang === "th" ? "หน้านี้สำหรับแอดมินเท่านั้น กรุณาเข้าสู่ระบบด้วยบัญชีแอดมิน" : "Admin only. Sign in with an admin account."}
        </p>
        <Link href="/login" className="mt-4 inline-block text-sm text-violet-300 underline">
          {t("nav.login")}
        </Link>
      </div>
    );

  return (
    <div className="mx-auto flex max-w-7xl gap-6 px-4 py-8 sm:px-6">
      <aside className="hidden w-52 shrink-0 lg:block">
        <Card className="sticky top-20 p-2">
          <div className="px-3 py-2 text-[10px] uppercase tracking-widest text-white/35">
            {lang === "th" ? "หลังบ้าน" : "Backoffice"} · {profile?.role}
          </div>
          {items.map((i) => {
            const active = pathname === i.href;
            return (
              <Link
                key={i.href}
                href={i.href}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition ${
                  active ? "bg-white/10 text-white" : "text-white/55 hover:bg-white/5 hover:text-white"
                }`}
              >
                <i.icon className="h-4 w-4" />
                {t(i.key)}
              </Link>
            );
          })}
          <Link
            href="/admin/settings"
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm transition ${
              pathname === "/admin/settings" ? "bg-white/10 text-white" : "text-white/55 hover:bg-white/5 hover:text-white"
            }`}
          >
            <Settings className="h-4 w-4" />
            {t("admin.settings")}
          </Link>
        </Card>
      </aside>

      <div className="min-w-0 flex-1">
        <div className="no-scrollbar mb-4 flex gap-1 overflow-x-auto lg:hidden">
          {[...items, { href: "/admin/settings", icon: Settings, key: "admin.settings" as const }].map((i) => (
            <Link
              key={i.href}
              href={i.href}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs ${
                pathname === i.href ? "bg-white/12 text-white" : "bg-white/5 text-white/55"
              }`}
            >
              <i.icon className="h-3.5 w-3.5" />
              {t(i.key)}
            </Link>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}
