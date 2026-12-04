"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { LogOut, ShieldAlert, UserX } from "lucide-react";
import { supabase, type Profile } from "@/lib/supabase";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { ConfirmProvider } from "@/components/confirm";
import { Button, useBodyScrollLock } from "@/components/ui";

type Toast = { id: string; message: string; kind: "success" | "error" | "info" };

type AuthCtx = {
  session: Session | null;
  profile: Profile | null;
  balance: number;
  loading: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  refresh: () => Promise<void>;
  setBalance: (n: number) => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx>({
  session: null,
  profile: null,
  balance: 0,
  loading: true,
  isAdmin: false,
  isStaff: false,
  refresh: async () => {},
  setBalance: () => {},
  signOut: async () => {},
});

const ToastContext = createContext<{ push: (m: string, k?: Toast["kind"]) => void }>({ push: () => {} });

export function useAuth() {
  return useContext(AuthContext);
}
export function useToast() {
  return useContext(ToastContext);
}

function ToastHost({ toasts, remove }: { toasts: Toast[]; remove: (id: string) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-8">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => remove(t.id)}
          className={`pointer-events-auto animate-up max-w-sm rounded-2xl px-4 py-3 text-sm shadow-2xl backdrop-blur ${
            t.kind === "error"
              ? "border border-red-400/30 bg-red-500/15 text-red-100"
              : t.kind === "success"
                ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-100"
                : "border border-white/15 bg-white/10 text-white"
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

type GuardMsg = { kind: "intruder" | "victim" | "kicked"; at: string | null };

/**
 * One-account-one-machine enforcement.
 * Every signed-in browser claims a server-side session row and heartbeats it.
 * A second machine trying to sign in while the first heartbeat is fresh is
 * rejected (and the first machine is told someone tried to get in).
 */
function SessionGuard({ uid }: { uid: string | null }) {
  const { lang } = useI18n();
  const [msg, setMsg] = useState<GuardMsg | null>(null);
  // CHANGED: session alerts lock the page just like other modal dialogs.
  useBodyScrollLock(Boolean(msg));
  const shownIntrusion = useRef<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let stopped = false;
    let timer: number | undefined;
    let token = localStorage.getItem("tcg_device_token");
    if (!token) {
      token =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem("tcg_device_token", token);
    }
    const device = `${navigator.platform || "web"} · ${(navigator.userAgent.match(/(Chrome|Edg|Firefox|Safari)\/[\d.]+/) || ["browser"])[0]}`;
    (async () => {
      const { data } = await supabase.rpc("tcg_session_claim", { p_token: token, p_device: device });
      if (stopped) return;
      if ((data as { status?: string } | null)?.status === "in_use") {
        setMsg({ kind: "intruder", at: null });
        await supabase.auth.signOut();
        return;
      }
      timer = window.setInterval(async () => {
        const { data: d } = await supabase.rpc("tcg_session_ping", { p_token: token });
        if (stopped) return;
        const res = d as { ok: boolean; intrusion: string | null } | null;
        if (!res?.ok) {
          window.clearInterval(timer);
          setMsg({ kind: "kicked", at: null });
          await supabase.auth.signOut();
          return;
        }
        if (res.intrusion && res.intrusion !== shownIntrusion.current) {
          shownIntrusion.current = res.intrusion;
          setMsg({ kind: "victim", at: res.intrusion });
        }
      }, 20000);
    })();
    return () => {
      stopped = true;
      if (timer) window.clearInterval(timer);
    };
  }, [uid]);

  if (!msg) return null;
  const th = lang === "th";
  const copy =
    msg.kind === "intruder"
      ? {
          icon: UserX,
          tone: "border-red-400/40 bg-red-500/15 text-red-200",
          title: th ? "บัญชีนี้มีการใช้งานอยู่" : "Account already in use",
          body: th
            ? "บัญชีที่คุณกำลังจะเข้าใช้งานถูกใช้งานอยู่บนอีกอุปกรณ์หนึ่งอยู่ตอนนี้ กรุณารอสักครู่แล้วลองใหม่อีกครั้ง หรือติดต่อแอดมินหากต้องการความช่วยเหลือ"
            : "This account is currently active on another device. Please wait a moment and try again, or contact an admin if you need help.",
          action: th ? "ตกลง" : "OK",
        }
      : msg.kind === "victim"
        ? {
            icon: ShieldAlert,
            tone: "border-amber-400/40 bg-amber-500/15 text-amber-200",
            title: th ? "มีผู้พยายามเข้าสู่บัญชีของคุณ" : "Sign-in attempt on your account",
            body: th
              ? `ตรวจพบการพยายามเข้าสู่ระบบบัญชีนี้จากอุปกรณ์อื่นเมื่อเวลา ${new Date(msg.at as string).toLocaleTimeString(th ? "th-TH" : "en-US", { hour: "2-digit", minute: "2-digit" })} ระบบปฏิเสธการเข้าใช้งานแล้ว — หากไม่ใช่คุณ โปรดเปลี่ยนรหัสผ่านและแจ้งแอดมิน`
              : `Someone tried to sign in to this account from another device at ${new Date(msg.at as string).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}. The attempt was blocked — if it wasn't you, change your password and tell an admin.`,
            action: th ? "รับทราบ" : "Got it",
          }
        : {
            icon: LogOut,
            tone: "border-violet/40 bg-violet/15 text-violet-200",
            title: th ? "บัญชีนี้เข้าสู่ระบบจากอุปกรณ์อื่น" : "Signed in on another device",
            body: th
              ? "เซสชันนี้ถูกสิ้นสุดลงเนื่องจากบัญชีของคุณมีการเข้าสู่ระบบจากอุปกรณ์อื่น หากคุณไม่ได้เป็นคนทำ กรุณาเปลี่ยนรหัสผ่านและติดต่อแอดมิน"
              : "This session ended because the account signed in on another device. If that wasn't you, change your password and contact an admin.",
            action: th ? "ตกลง" : "OK",
          };

  const dismiss = async () => {
    if (msg.kind === "victim") {
      const token = localStorage.getItem("tcg_device_token");
      if (token) await supabase.rpc("tcg_session_ack", { p_token: token });
    }
    setMsg(null);
  };

  return (
    <div className="mobile-safe-overlay fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur-md" role="alertdialog" aria-modal="true" aria-labelledby="session-alert-title" aria-describedby="session-alert-body">
      <div
        className="mobile-dialog-panel animate-up max-h-[92dvh] w-full max-w-sm overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom rounded-3xl border border-white/12 bg-[#0c0e14] p-6 text-center shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)]"
        style={{ maxHeight: "min(92dvh, calc(100dvh - max(1rem, env(safe-area-inset-top)) - max(1rem, env(safe-area-inset-bottom))))" }}
      >
        <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border ${copy.tone}`}>
          <copy.icon className="h-6 w-6" />
        </span>
        <h3 id="session-alert-title" className="mt-4 font-display text-lg font-extrabold text-white">{copy.title}</h3>
        <p id="session-alert-body" className="mt-2 text-[13px] leading-relaxed text-white/60">{copy.body}</p>
        <Button className="mt-5 w-full" onClick={() => void dismiss()}>
          {copy.action}
        </Button>
      </div>
    </div>
  );
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (uid?: string) => {
    if (!uid) {
      setProfile(null);
      setBalance(0);
      return;
    }
    const [{ data: p }, { data: w }] = await Promise.all([
      supabase.from("tcg_profiles").select("id,username,display_name,avatar_url,first_name,last_name,nickname,age,role,status,locale").eq("id", uid).maybeSingle(),
      supabase.from("tcg_wallets").select("balance_points").eq("user_id", uid).maybeSingle(),
    ]);
    setProfile((p as Profile) ?? null);
    setBalance(w?.balance_points ?? 0);
  }, []);

  useEffect(() => {
    let alive = true;
    // `loading` gates every game board. If this read rejects or hangs, the whole site sits on
    // skeletons forever and looks broken, so it always settles — and a profile lookup that
    // fails leaves the player signed in with an empty profile rather than on a dead spinner.
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!alive) return;
        setSession(data.session);
        await load(data.session?.user.id).catch(() => undefined);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_e, s) => {
      setSession(s);
      await load(s?.user.id).catch(() => undefined);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [load]);

  const router = useRouter();

  const value = useMemo<AuthCtx>(
    () => ({
      session,
      profile,
      balance,
      loading,
      isAdmin: profile?.role === "admin",
      isStaff: profile?.role === "admin" || profile?.role === "staff",
      refresh: async () => load(session?.user.id),
      setBalance,
      signOut: async () => {
        const token = localStorage.getItem("tcg_device_token");
        if (token) {
          try {
            await supabase.rpc("tcg_session_release", { p_token: token });
          } catch {
            /* best effort */
          }
        }
        await supabase.auth.signOut();
        setProfile(null);
        setBalance(0);
        // always land on the home page after signing out, from any page
        router.push("/");
        router.refresh();
      },
    }),
    [session, profile, balance, loading, load, router],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <SessionGuard uid={session?.user.id ?? null} />
    </AuthContext.Provider>
  );
}

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, kind: Toast["kind"] = "info") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const remove = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <ToastHost toasts={toasts} remove={remove} />
    </ToastContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>{children}</AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
