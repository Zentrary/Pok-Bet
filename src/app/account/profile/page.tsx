"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Save, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { ImageUpload } from "@/components/image-upload";

export default function ProfilePage() {
  const { profile, loading } = useAuth();
  const { lang } = useI18n();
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
      <div className="mx-auto max-w-lg px-4 py-16">
        <Skeleton className="h-96 w-full rounded-2xl" />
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
    <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
      <Link href="/account" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับหน้าบัญชี" : "Back to account"}
      </Link>

      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet to-cyan text-black">
          <UserRound className="h-5 w-5" />
        </div>
        <h1 className="font-display text-2xl font-extrabold">{label("โปรไฟล์ของฉัน", "My profile")}</h1>
      </div>

      <Card className="mt-5 p-5">
        <div className="flex items-center gap-4">
          <ImageUpload value={avatar} onChange={setAvatar} folder="avatars" label={th ? "รูปโปรไฟล์" : "Avatar"} previewClass="h-20 w-20" rounded="rounded-full" />
          <div className="min-w-0 text-sm">
            <div className="font-semibold text-white/90">{displayName || profile.username}</div>
            <div className="text-xs text-white/40">@{profile.username}</div>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <div>
            <label className="mb-1 block text-xs text-white/50">{label("ชื่อที่แสดง", "Display name")}</label>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={profile.username} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-white/50">{label("ชื่อจริง", "First name")}</label>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-white/50">{label("นามสกุล", "Last name")}</label>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-white/50">{label("ชื่อเล่น", "Nickname")}</label>
              <Input value={nickname} onChange={(e) => setNickname(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-white/50">{label("อายุ", "Age")}</label>
              <Input type="number" min={1} max={130} value={age} onChange={(e) => setAge(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-white/50">{label("เบอร์โทร (ไม่บังคับ)", "Phone (optional)")}</label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="08x-xxx-xxxx" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-white/50">{label("รหัสผ่านปัจจุบัน (ยืนยันเพื่อบันทึก)", "Current password (confirm to save)")}</label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder={th ? "••••••••" : "••••••••"}
            />
          </div>
          <Button onClick={save} loading={busy} className="w-full">
            <Save className="h-4 w-4" /> {th ? "ยืนยัน & บันทึกโปรไฟล์" : "Confirm & save profile"}
          </Button>
          <p className="text-[11px] text-white/35">
            {th ? "ชื่อผู้ใช้ (@username) แก้ไขไม่ได้ — ใช้ระบุตัวตนตอนแจ้งโอนเงิน" : "Username is permanent — used to match transfers."}
          </p>
        </div>
      </Card>
    </div>
  );
}
