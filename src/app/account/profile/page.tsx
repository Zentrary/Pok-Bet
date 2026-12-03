"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Coins, ImagePlus, Link2, Phone, Save, ShieldCheck, Trash2, Upload, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Skeleton } from "@/components/ui";
import { uploadSiteImage } from "@/components/image-upload";
import { AvatarCropModal } from "@/components/avatar-crop";
import { fmt } from "@/lib/utils";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="mb-1.5 block text-xs font-medium text-white/55">{label}</label>
      {children}
    </div>
  );
}

export default function ProfilePage() {
  const { profile, loading, balance } = useAuth();
  const { lang } = useI18n();
  const { push } = useToast();
  const th = lang === "th";
  const fileRef = useRef<HTMLInputElement>(null);

  const [avatar, setAvatar] = useState("");
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [nickname, setNickname] = useState("");
  const [age, setAge] = useState("");
  const [phone, setPhone] = useState("");
  const [memberSince, setMemberSince] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useDeferredEffect(() => {
    if (!profile) return;
    void supabase
      .from("tcg_profiles")
      .select("display_name,avatar_url,first_name,last_name,nickname,age,phone,created_at")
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
        setMemberSince(data.created_at ? String(data.created_at).slice(0, 10) : null);
      });
  }, [profile]);

  useDeferredEffect(() => setAvatarBroken(false), [avatar]);

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center text-sm text-white/50">
        {th ? "กรุณาเข้าสู่ระบบก่อนใช้งาน" : "Please sign in first."}{" "}
        <Link href="/login" className="text-violet-300 underline underline-offset-2">
          {th ? "เข้าสู่ระบบ" : "Sign in"}
        </Link>
      </div>
    );

  if (loading || !profile)
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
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

  const onCropConfirm = async (blob: Blob) => {
    setUploading(true);
    try {
      const url = await uploadSiteImage(new File([blob], "avatar.webp", { type: "image/webp" }), "avatars");
      setAvatar(url);
      setCropFile(null);
      push(th ? "ตัดรูปเรียบร้อย — อย่าลืมกดบันทึก" : "Crop ready — remember to save", "success");
    } catch (e) {
      push(e instanceof Error ? e.message : "UPLOAD_FAILED", "error");
    } finally {
      setUploading(false);
    }
  };

  const label = (v: string, en: string) => (th ? v : en);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <Link href="/account" className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/45 transition hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> {label("กลับหน้าบัญชี", "Back to account")}
      </Link>

      <Link href="/account/game-guide" className="mb-5 flex min-h-[4.5rem] items-center justify-between gap-4 rounded-2xl border border-gold/20 bg-[linear-gradient(100deg,rgba(245,158,11,0.10),rgba(124,92,255,0.08))] px-4 py-3 transition hover:border-gold/40 hover:bg-gold/[0.12] sm:px-5">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/20 bg-gold/10 text-gold"><BookOpen className="h-5 w-5" /></span>
          <span className="min-w-0"><span className="block font-display text-sm font-bold text-white">{label("คู่มือการเล่นเกม", "Game guide")}</span><span className="mt-0.5 block text-xs text-white/45">{label("วิธีเริ่มเล่นเกมทั้งหมดแบบสั้น ๆ", "Quick-start tips for all games")}</span></span>
        </span>
        <span className="shrink-0 text-xs font-bold text-gold">{label("เปิดอ่าน →", "Read →")}</span>
      </Link>

      <div className="grid items-start gap-4 lg:grid-cols-[330px_1fr] lg:gap-5">
        {/* ── identity column ─────────────────────────────── */}
        <Card className="overflow-hidden p-0 lg:sticky lg:top-24">
          <div className="relative bg-[radial-gradient(120%_100%_at_20%_0%,rgba(124,92,255,0.30),transparent_60%),radial-gradient(90%_80%_at_95%_10%,rgba(34,211,238,0.18),transparent_55%)] px-5 pb-5 pt-7 text-center">
            <div className="relative mx-auto h-28 w-28">
              <div className="h-28 w-28 overflow-hidden rounded-full border-2 border-white/15 bg-black/40 shadow-[0_18px_50px_-20px_rgba(124,92,255,0.8)]">
                {avatar && !avatarBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatar} alt="" className="h-full w-full object-cover" onError={() => setAvatarBroken(true)} />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-3xl font-black text-white/25">
                    {(displayName || profile.username).slice(0, 1).toUpperCase()}
                  </div>
                )}
              </div>
              <span className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-[#14161d] text-violet-300 shadow-lg">
                <ImagePlus className="h-4 w-4" />
              </span>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setCropFile(f);
                e.target.value = "";
              }}
            />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-violet to-[#9d7bff] px-3 text-[11px] font-semibold text-white shadow-[0_10px_26px_-14px_#7c5cffcc] disabled:opacity-60"
              >
                <Upload className="h-3 w-3" /> {uploading ? label("กำลังอัปโหลด…", "Uploading…") : label("เปลี่ยนรูป", "Change photo")}
              </button>
              <button
                type="button"
                onClick={() => setLinkMode((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-[11px] font-medium ${
                  linkMode ? "border-violet/50 bg-violet/15 text-white" : "border-white/10 bg-white/5 text-white/70"
                }`}
              >
                <Link2 className="h-3 w-3" /> {label("วางลิงก์", "Paste link")}
              </button>
              {avatar && (
                <button
                  type="button"
                  onClick={() => setAvatar("")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-white/10 bg-white/5 px-3 text-[11px] text-white/50 hover:text-red-200"
                >
                  <Trash2 className="h-3 w-3" /> {label("ลบ", "Remove")}
                </button>
              )}
            </div>
            {linkMode && (
              <Input className="mt-2 font-mono text-[11px]" value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="https://…" />
            )}
            <p className="mt-2 text-[10px] text-white/35">{label("เลือกรูปแล้วจัดกรอบ / ซูมได้ก่อนบันทึก", "Pick a photo, then crop & zoom before saving")}</p>

            <h1 className="mt-4 break-words font-display text-xl font-extrabold leading-snug sm:text-2xl">
              {displayName || profile.username}
            </h1>
            <div className="mt-0.5 text-sm text-white/45">@{profile.username}</div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold/25 bg-gold/10 px-2.5 py-1 text-xs font-semibold text-gold">
                <Coins className="h-3.5 w-3.5" /> {fmt(balance)} {th ? "พอยต์" : "pts"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/60">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                {th ? "ยืนยันด้วยรหัสผ่านทุกครั้ง" : "Password-confirmed edits"}
              </span>
            </div>
            {memberSince && (
              <div className="mt-2 text-[11px] text-white/35">
                {label("สมาชิกตั้งแต่", "Member since")} {memberSince}
              </div>
            )}
          </div>
        </Card>

        {/* ── forms column ─────────────────────────────── */}
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="p-5 sm:p-6">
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

          <Card className="flex flex-col p-5 sm:p-6">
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
              <p className="mt-2 text-[11px] leading-relaxed text-white/35">
                {th
                  ? "ใช้เพื่อติดต่อเรื่องการจัดส่งการ์ดเท่านั้น — ไม่มีการโทรหาคุณเพื่อขอข้อมูลส่วนตัว"
                  : "Only used for card shipping matters — we will never call asking for personal data."}
              </p>
            </div>
            <div className="mt-auto pt-4 text-[11px] text-white/35">
              {th ? "ชื่อผู้ใช้ (@username) แก้ไขไม่ได้ — ใช้ระบุตัวตนตอนแจ้งโอนเงิน" : "Username is permanent — used to match transfers."}
            </div>
          </Card>

          <Card className="p-5 sm:p-6 xl:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <Field label={label("รหัสผ่านปัจจุบัน (ยืนยันเพื่อบันทึก)", "Current password (confirm to save)")}>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="••••••••"
                  />
                </Field>
              </div>
              <Button onClick={save} loading={busy} size="lg" className="sm:w-auto">
                <Save className="h-4 w-4" /> {label("บันทึกโปรไฟล์", "Save profile")}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {cropFile && <AvatarCropModal file={cropFile} onCancel={() => setCropFile(null)} onConfirm={onCropConfirm} />}
    </div>
  );
}
