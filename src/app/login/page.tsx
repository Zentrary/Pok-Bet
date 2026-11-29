"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";
import { Button, Card, Input } from "@/components/ui";
import { SiteBrand } from "@/components/site-brand";

export default function LoginPage() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const raw = identifier.trim();
    let email = raw;
    if (!raw.includes("@")) {
      // username login — resolve it to the account email first
      const { data } = await supabase.rpc("tcg_resolve_email", { p_identifier: raw });
      email = typeof data === "string" ? data : "";
      if (!email) {
        setBusy(false);
        push(lang === "th" ? "ไม่พบบัญชีนี้ — ตรวจสอบชื่อผู้ใช้หรืออีเมล" : "No account found — check the username or email", "error");
        return;
      }
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      push(lang === "th" ? "รหัสผ่านไม่ถูกต้องหรือบัญชีนี้ไม่ได้ใช้งาน" : "Incorrect password or account not active", "error");
      return;
    }
    push(lang === "th" ? "เข้าสู่ระบบสำเร็จ" : "Signed in", "success");
    router.push("/");
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="mb-6 text-center">
        <SiteBrand />
        <h1 className="mt-3 font-display text-2xl font-extrabold">{t("nav.login")}</h1>
      </div>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-white/50">
              {lang === "th" ? "อีเมลหรือชื่อผู้ใช้" : "Email or username"}
            </label>
            <Input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={lang === "th" ? "you@email.com หรือ collector01" : "you@email.com or collector01"}
              autoComplete="username"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-white/50">{t("auth.password")}</label>
            <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
          </div>
          <Button type="submit" className="w-full" loading={busy}>
            {t("auth.login")}
          </Button>
        </form>
        <div className="mt-4 text-center text-xs text-white/40">
          {t("auth.none")}{" "}
          <Link href="/register" className="text-violet-300 underline">
            {t("nav.register")}
          </Link>
        </div>
      </Card>
      <p className="mt-4 text-center text-[11px] leading-relaxed text-white/35">
        {lang === "th" ? "หากเข้าสู่ระบบไม่ได้ ติดต่อทีมงานได้ที่ support@tcg.bet" : "Trouble signing in? Contact support@tcg.bet"}
      </p>
    </div>
  );
}
