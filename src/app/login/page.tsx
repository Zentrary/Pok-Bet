"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";
import { Button, Card, Input } from "@/components/ui";
import { Sparkles } from "lucide-react";

export default function LoginPage() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      push(lang === "th" ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : "Invalid email or password", "error");
      return;
    }
    push(lang === "th" ? "เข้าสู่ระบบสำเร็จ" : "Signed in", "success");
    router.push("/");
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet to-cyan text-black">
          <Sparkles className="h-6 w-6" />
        </div>
        <h1 className="mt-3 font-display text-2xl font-extrabold">{t("nav.login")}</h1>
        <p className="mt-1 text-sm text-white/45">{t("auth.welcome")}</p>
      </div>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-white/50">{t("auth.email")}</label>
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" autoComplete="email" />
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
      <div className="mt-4 rounded-xl border border-white/8 bg-white/[0.03] p-3 text-center text-[11px] leading-relaxed text-white/40">
        {lang === "th" ? "บัญชีทดสอบ" : "Demo accounts"}
        <br />
        player@tcg.bet / Player1234!
        <br />
        admin@tcg.bet / Admin1234!
      </div>
    </div>
  );
}
