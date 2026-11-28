"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";
import { Button, Card, Input } from "@/components/ui";
import { Check, Sparkles, X } from "lucide-react";

export default function RegisterPage() {
  const { t, lang } = useI18n();
  const { push } = useToast();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [nameOk, setNameOk] = useState<boolean | null>(null);

  const checkName = async (v: string) => {
    setUsername(v);
    setNameOk(null);
    if (!/^[a-zA-Z0-9_.]{3,24}$/.test(v)) return;
    const { data } = await supabase.rpc("tcg_username_available", { p_username: v });
    setNameOk(Boolean(data));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) {
      push(lang === "th" ? "ชื่อผู้ใช้ 3-24 ตัว ใช้ a-z 0-9 _ . เท่านั้น" : "Username must be 3-24 chars (a-z 0-9 _ .)", "error");
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username, display_name: username } },
    });
    setBusy(false);
    if (error) {
      push(error.message.includes("already") ? (lang === "th" ? "อีเมลนี้ถูกใช้แล้ว" : "Email already registered") : error.message, "error");
      return;
    }
    if (!data.session) {
      push(lang === "th" ? "สมัครสำเร็จ กรุณายืนยันอีเมลแล้วเข้าสู่ระบบ" : "Check your email to confirm, then sign in.", "success");
      router.push("/login");
      return;
    }
    push(lang === "th" ? "สมัครสมาชิกสำเร็จ!" : "Account created!", "success");
    router.push("/account/topup");
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet to-cyan text-black">
          <Sparkles className="h-6 w-6" />
        </div>
        <h1 className="mt-3 font-display text-2xl font-extrabold">{t("auth.register")}</h1>
        <p className="mt-1 text-sm text-white/45">{t("auth.welcome")}</p>
      </div>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-white/50">{t("auth.username")}</label>
            <div className="relative">
              <Input required value={username} onChange={(e) => void checkName(e.target.value)} placeholder="collector01" autoComplete="username" />
              {nameOk !== null && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2">
                  {nameOk ? <Check className="h-4 w-4 text-emerald-400" /> : <X className="h-4 w-4 text-red-400" />}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-white/35">
              {nameOk === false
                ? lang === "th" ? "ชื่อนี้ถูกใช้แล้ว" : "Username taken"
                : lang === "th" ? "ชื่อนี้จะใช้ระบุตัวตนตอนแจ้งโอนเงิน" : "Used to match your transfers."}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs text-white/50">{t("auth.email")}</label>
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" autoComplete="email" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-white/50">{t("auth.password")}</label>
            <Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="อย่างน้อย 8 ตัวอักษร" autoComplete="new-password" />
          </div>
          <Button type="submit" className="w-full" loading={busy}>
            {t("auth.register")}
          </Button>
        </form>
        <div className="mt-4 text-center text-xs text-white/40">
          {t("auth.have")}{" "}
          <Link href="/login" className="text-violet-300 underline">
            {t("nav.login")}
          </Link>
        </div>
      </Card>
    </div>
  );
}
