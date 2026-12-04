"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, useBodyScrollLock } from "@/components/ui";

export type ConfirmDetail = { label: string; from?: string; to?: string } | string;

export type ConfirmOptions = {
  title: string;
  body?: string;
  details?: ConfirmDetail[];
  confirmText?: string;
  cancelText?: string;
  tone?: "default" | "danger" | "gold";
};

type Pending = ConfirmOptions & { id: number; resolve: (ok: boolean) => void };

const ConfirmContext = createContext<(opts: ConfirmOptions) => Promise<boolean>>(async () => false);

/** Thai/English aware confirm dialog that replaces window.confirm(). */
export function useConfirm() {
  return useContext(ConfirmContext);
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  // CHANGED: confirmation dialogs participate in the shared, nested scroll lock.
  useBodyScrollLock(Boolean(pending));
  const seq = useRef(0);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      seq.current += 1;
      setPending({ ...opts, id: seq.current, resolve });
    });
  }, []);

  const close = useCallback(
    (ok: boolean) => {
      setPending((p) => {
        p?.resolve(ok);
        return null;
      });
    },
    [],
  );

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
      if (e.key === "Enter") close(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, close]);

  const tone = pending?.tone ?? "default";
  const iconTone =
    tone === "danger"
      ? "border-red-400/40 bg-red-500/15 text-red-200"
      : tone === "gold"
        ? "border-gold/40 bg-gold/15 text-gold"
        : "border-violet/40 bg-violet/15 text-violet-200";

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <div
          className="mobile-safe-overlay fixed inset-0 z-[110] flex items-end justify-center bg-black/70 p-0 backdrop-blur-md sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={pending.title}
          onClick={() => close(false)}
        >
          <div
            className="mobile-dialog-panel animate-up glass max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom rounded-t-3xl border border-white/12 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)] sm:max-h-[min(92dvh,calc(100dvh-3rem))] sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 p-5 pb-0 sm:p-6 sm:pb-0">
              <span className={cn("mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border", iconTone)}>
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-lg font-bold leading-snug text-white">{pending.title}</h3>
                {pending.body && <p className="mt-1 text-[13px] leading-relaxed text-white/60">{pending.body}</p>}
              </div>
              <button
                onClick={() => close(false)}
                aria-label="close"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/50 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!!pending.details?.length && (
              <div className="mx-5 mt-3 max-h-52 space-y-1.5 overflow-y-auto rounded-2xl border border-white/8 bg-black/30 p-3 sm:mx-6">
                {pending.details.map((d, i) =>
                  typeof d === "string" ? (
                    <div key={i} className="text-[12px] leading-relaxed text-white/65">
                      {d}
                    </div>
                  ) : (
                    <div key={i} className="flex items-center justify-between gap-3 text-[12px]">
                      <span className="truncate text-white/65">{d.label}</span>
                      <span className="shrink-0 font-mono tabular-nums text-white/85">
                        {d.from !== undefined && <span className="text-white/35 line-through">{d.from}</span>}
                        {d.from !== undefined && d.to !== undefined && <span className="mx-1 text-white/25">→</span>}
                        {d.to && <span className={tone === "danger" ? "text-red-200" : "text-gold"}>{d.to}</span>}
                      </span>
                    </div>
                  ),
                )}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end sm:p-6">
              <Button variant="ghost" className="w-full sm:w-auto" onClick={() => close(false)}>
                <X className="h-4 w-4" /> {pending.cancelText ?? "ยกเลิก"}
              </Button>
              <Button
                variant={tone === "danger" ? "danger" : tone === "gold" ? "gold" : "primary"}
                className="w-full sm:w-auto"
                onClick={() => close(true)}
                autoFocus
              >
                <Check className="h-4 w-4" /> {pending.confirmText ?? "ยืนยัน"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
