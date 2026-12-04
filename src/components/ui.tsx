"use client";
import { cn } from "@/lib/utils";
import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

// Lock the scrolling root rather than moving the entire body off-screen. Fixed
// body + a negative top can clip viewport overlays when iOS browser chrome changes.
// Save both longhands because `overflow` is a shorthand, including !important.
const SCROLL_LOCK_PROPERTIES = ["overflow", "overflow-x", "overflow-y"] as const;
type ScrollLockProperty = (typeof SCROLL_LOCK_PROPERTIES)[number];
type ScrollStyle = { value: string; priority: string };
type SavedScrollStyles = Record<ScrollLockProperty, ScrollStyle>;

let bodyScrollLockCount = 0;
let bodyScrollRestoreY = 0;
let scrollLockElements: { body: HTMLElement; root: HTMLElement } | null = null;
let savedScrollStyles: { body: SavedScrollStyles; root: SavedScrollStyles } | null = null;

function saveScrollStyles(element: HTMLElement): SavedScrollStyles {
  return Object.fromEntries(SCROLL_LOCK_PROPERTIES.map((property) => [property, {
    value: element.style.getPropertyValue(property),
    priority: element.style.getPropertyPriority(property),
  }])) as SavedScrollStyles;
}

function restoreScrollStyles(element: HTMLElement, saved: SavedScrollStyles) {
  for (const property of SCROLL_LOCK_PROPERTIES) {
    const original = saved[property];
    if (original.value) element.style.setProperty(property, original.value, original.priority);
    else element.style.removeProperty(property);
  }
}

function acquireBodyScrollLock(restoreY?: number) {
  if (bodyScrollLockCount === 0) {
    const body = document.body;
    const root = document.documentElement;
    bodyScrollRestoreY = Math.max(0, restoreY ?? window.scrollY);
    scrollLockElements = { body, root };
    savedScrollStyles = { body: saveScrollStyles(body), root: saveScrollStyles(root) };
    // Setting both covers browsers where either element owns the document scrollport.
    root.style.setProperty("overflow", "hidden");
    body.style.setProperty("overflow", "hidden");
  }

  bodyScrollLockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    bodyScrollLockCount -= 1;
    if (bodyScrollLockCount > 0) return;

    if (scrollLockElements && savedScrollStyles) {
      restoreScrollStyles(scrollLockElements.body, savedScrollStyles.body);
      restoreScrollStyles(scrollLockElements.root, savedScrollStyles.root);
    }
    scrollLockElements = null;
    savedScrollStyles = null;
    // The mobile drawer can expand the header before its lock effect runs.
    window.scrollTo(0, bodyScrollRestoreY);
  };
}

/** Freeze the document while an overlay is open, optionally restoring its pre-open position. */
export function useBodyScrollLock(open: boolean, restoreY?: number) {
  useEffect(() => {
    if (!open) return;
    return acquireBodyScrollLock(restoreY);
  }, [open, restoreY]);
}

export function Button({
  className,
  variant = "primary",
  size = "md",
  loading,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "gold" | "danger" | "outline";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  const variants = {
    primary:
      "bg-gradient-to-r from-violet to-[#9d7bff] text-white shadow-[0_10px_30px_-12px_#7c5cffcc] hover:brightness-110",
    gold: "bg-gradient-to-r from-[#f5c24b] to-[#ffdf8a] text-[#1a1405] hover:brightness-105",
    ghost: "bg-white/5 text-white hover:bg-white/10 border border-white/10",
    outline: "border border-white/20 text-white hover:bg-white/10",
    danger: "bg-red-500/90 text-white hover:bg-red-500",
  };
  const sizes = { sm: "h-9 px-3 text-xs", md: "h-11 px-5 text-sm", lg: "h-13 px-7 text-base" };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-[10px] border border-white/12 bg-black/30 px-3.5 text-sm text-white placeholder:text-white/35 outline-none transition focus:border-violet/70 focus:ring-2 focus:ring-violet/25",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-11 w-full appearance-none rounded-[10px] border border-white/12 bg-black/30 px-3.5 text-sm text-white outline-none transition focus:border-violet/70",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("glass rounded-2xl", className)}>{children}</div>;
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/80", className)}>
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("shimmer rounded-xl", className)} />;
}

const subscribeToMount = () => () => {};
const mountedSnapshot = () => true;
const serverSnapshot = () => false;

/** Keep full-screen layers out of transformed, clipped or blurred page containers. */
export function ViewportPortal({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(subscribeToMount, mountedSnapshot, serverSnapshot);
  return mounted ? createPortal(children, document.body) : null;
}

export function Modal({
  open,
  onClose,
  children,
  wide,
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  label?: string;
}) {
  useBodyScrollLock(open);
  const panel = useRef<HTMLDivElement>(null);
  const mounted = useSyncExternalStore(subscribeToMount, mountedSnapshot, serverSnapshot);
  useEffect(() => {
    if (!open || !mounted) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, [open, mounted]);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="mobile-safe-overlay fixed inset-0 z-[90] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={label} onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }}>
      <div
        ref={panel}
        tabIndex={-1}
        className={cn(
          "relative max-h-[92dvh] w-full overflow-y-auto overscroll-contain touch-pan-y touch-pinch-zoom rounded-t-3xl border border-white/12 bg-[#141720] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)] sm:max-h-[min(92dvh,calc(100dvh-3rem))] sm:rounded-3xl",
          wide ? "sm:max-w-5xl" : "sm:max-w-lg",
        )}
      >
        <button
          onClick={onClose}
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white/70 hover:text-white"
          aria-label="close"
        >
          <X className="h-4 w-4" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <Card className="p-4">
      <div className="text-[11px] uppercase tracking-wide text-white/45">{label}</div>
      <div className={cn("mt-1 font-display text-2xl font-bold", accent)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-white/40">{hint}</div>}
    </Card>
  );
}
