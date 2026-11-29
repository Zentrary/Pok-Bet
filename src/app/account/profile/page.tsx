"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Coins, Lock, Phone, Save, ShieldCheck, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { ImageUpload } from "@/components/image-upload";
import { fmt } from "@/lib/utils";

function Field({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-white/55">
        {icon}
        {label}
      </label>
      {children}
    </div>
  );
}

export default function ProfilePage() {
  const { profile, loading } = useAuth();
  const { lang } = useI18n();
  const { balance } = useAuth();
  const { push } = useToast();
  const th = lang === "th";

  const [avatar, setAvatar] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nickname, setNickname] = useState("");
  const [age, setAge] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    void supabase
      .from("tcg_profiles")
      .select("display_name,avatar_url,first_name,last_name,nickname,age,phone")
      .eq("id", profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setAvatar(data.avatar_url ?? "");
        setDisplayName(data.display_name ?? "");
        setFirstName(data.first_name ?? "");
        setLastName(data.last_name ?? "");
        setNickname(data.nickname ?? "");
        setAge(data.age != null ? String(data.age) : "");
        setPhone(data.phone ?? "");
      });
  }, [profile]);

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center text-sm text-white/50">
        {th ? "กรุณาเข้าสู่ระบบก่อนใช้งาน" : "Please sign in first."}{" "}
        <Link href="/login" className="text-violet-300 underline">{th ? "เข้าสู่ระบบ" : "Sign in"}</Link>
      </div>
    );

  if (loading || !profile)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <Skeleton className="h-96 w-full rounded-3xl" />
      </div>
    );

  const save = async () => {
    const ageNum = age ? Number(age) : null;
    if (ageNum !== null && (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 130)) {
      push(th ? "อายุต้องเป็นตัวเลข 1-130" : "Age must be 1-130", "error");
      return;
    }
    if (!password) {
      push(th ? "กรอกรหัสผ่านเพื่อยืนยันการแก้ไข" : "Enter your password to confirm changes", "error");
      return;
    }
    setBusy(true);
    // Re-authenticate: profile edits require the current password.
    const { data: session } = await supabase.auth.getUser();
    const email = session.user?.email;
    if (!email) {
      setBusy(false);
      push(th ? "ไม่พบอีเมลของบัญชี กรุณาเข้าสู่ระบบใหม่" : "Account email not found — please sign in again", "error");
      return;
    }
    const { error: pwError } = await supabase.auth.signInWithPassword({ email, password });
    if (pwError) {
      setBusy(false);
      push(th ? "รหัสผ่านไม่ถูกต้อง" : "Incorrect password", "error");
      return;
    }
    const { error } = await supabase
      .from("tcg_profiles")
      .update({
        avatar_url: avatar || null,
        display_name: displayName.trim() || profile.username,
        first_name: firstName.trim() || null,
        last_name: lastName.trim() || null,
        nickname: nickname.trim() || null,
        age: ageNum,
        phone: phone.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", profile.id);
    setBusy(false);
    if (error) {
      push(th ? "บันทึกไม่สำเร็จ: " + error.message : "Save failed: " + error.message, "error");
      return;
    }
    setPassword("");
    push(th ? "บันทึกโปรไฟล์แล้ว" : "Profile saved", "success");
    setTimeout(() => window.location.reload(), 600);
  };

  const label = (v: string, en: string) => (th ? v : en);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-10">
      <Link href="/account" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/45 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {label("กลับหน้าบัญชี", "Back to account")}
      </Link>

      {/* identity hero */}
      <Card className="overflow-hidden p-0">
        <div className="relative bg-[radial-gradient(120%_100%_at_20%_0%,rgba(124,92,255,0.28),transparent_60%),radial-gradient(90%_80%_at_95%_10%,rgba(34,211,238,0.16),transparent_55%)] px-5 pb-5 pt-6 sm:px-7 sm:pb-6 sm:pt-8">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-5 sm:text-left">
            <ImageUpload
              value={avatar}
              onChange={setAvatar}
              folder="avatars"
              label={th ? "รูปโปรไฟล์" : "Avatar"}
              previewClass="h-24 w-24 sm:h-28 sm:w-28"
              rounded="rounded-full"
            />
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="break-words font-display text-xl font-extrabold leading-snug sm:text-2xl">
                {displayName || profile.username}
              </h1>
              <div className="mt-1 text-sm text-white/45">@{profile.username}</div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold/25 bg-gold/10 px-2.5 py-1 text-xs font-semibold text-gold">
                  <Coins className="h-3.5 w-3.5" /> {fmt(balance)} {th ? "พอยต์" : "pts"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/60">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                  {th ? "ยืนยันตัวตนด้วยรหัสผ่านทุกครั้ง" : "Password-confirmed edits"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* personal info */}
      <Card className="mt-4 p-5 sm:mt-5 sm:p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet/15 text-violet-300">
            <UserRound className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold uppercase tracking-wide text-white/85">
            {label("ข้อมูลส่วนตัว", "Personal details")}
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
          <div className="sm:col-span-2">
            <Field label={label("ชื่อที่แสดง", "Display name")}>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={profile.username} />
            </Field>
          </div>
          <Field label={label("ชื่อจริง", "First name")}>
            <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
          </Field>
          <Field label={label("นามสกุล", "Last name")}>
            <Input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" />
          </Field>
          <Field label={label("ชื่อเล่น", "Nickname")}>
            <Input value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </Field>
          <Field label={label("อายุ", "Age")}>
            <Input type="number" min={1} max={130} value={age} onChange={(e) => setAge(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
      </Card>

      {/* contact */}
      <Card className="mt-4 p-5 sm:mt-5 sm:p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan/15 text-cyan-300">
            <Phone className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold uppercase tracking-wide text-white/85">
            {label("ช่องทางติดต่อ", "Contact")}
          </h2>
        </div>
        <div className="mt-4">
          <Field label={label("เบอร์โทร (ไม่บังคับ)", "Phone (optional)")}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="08x-xxx-xxxx" autoComplete="tel" />
          </Field>
          <p className="mt-2 text-[11px] text-white/35">
            {th
              ? "ใช้เพื่อติดต่อเรื่องการจัดส่งการ์ดเท่านั้น — ไม่มีการโทรหาคุณเพื่อขอข้อมูลส่วนตัว"
              : "Only used for card shipping matters — we will never call asking for personal data."}
          </p>
        </div>
      </Card>

      {/* confirm & save */}
      <Card className="mt-4 p-5 sm:mt-5 sm:p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold/15 text-gold">
            <Lock className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold uppercase tracking-wide text-white/85">
            {label("ยืนยัน & บันทึก", "Confirm & save")}
          </h2>
        </div>
        <div className="mt-4">
          <Field label={label("รหัสผ่านปัจจุบัน (ยืนยันเพื่อบันทึก)", "Current password (confirm to save)")}>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </Field>
          <Button onClick={save} loading={busy} className="mt-4 w-full" size="lg">
            <Save className="h-4 w-4" /> {label("ยืนยัน & บันทึกโปรไฟล์", "Confirm & save profile")}
          </Button>
          <p className="mt-3 text-[11px] leading-relaxed text-white/35">
            {th
              ? "ชื่อผู้ใช้ (@username) แก้ไขไม่ได้ — ใช้ระบุตัวตนตอนแจ้งโอนเงิน"
              : "Username is permanent — used to match transfers."}
          </p>
        </div>
      </Card>
    </div>
  );
}
