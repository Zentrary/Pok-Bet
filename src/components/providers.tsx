"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, type Profile } from "@/lib/supabase";
import { I18nProvider } from "@/lib/i18n";
import { ConfirmProvider } from "@/components/confirm";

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
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      await load(data.session?.user.id);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_e, s) => {
      setSession(s);
      await load(s?.user.id);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [load]);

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
        await supabase.auth.signOut();
        setProfile(null);
        setBalance(0);
      },
    }),
    [session, profile, balance, loading, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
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
