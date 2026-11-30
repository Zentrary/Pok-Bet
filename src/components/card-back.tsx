"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

let cached: string | null | undefined;

export function useCardBackImage() {
  const [url, setUrl] = useState<string | null>(cached ?? null);
  useEffect(() => {
    if (cached !== undefined) return;
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .eq("key", "card_back_url")
      .maybeSingle()
      .then(({ data }) => {
        const raw = data?.value;
        const value = raw ? String(raw).replace(/^"|"$/g, "") : "";
        cached = value || null;
        setUrl(cached);
      });
  }, []);
  return url;
}

export const DEFAULT_CARD_BACK = "/card-back.jpg";

/**
 * Premium card back. If the admin has set `card_back_url` we use that image,
 * otherwise we paint a self-contained design (no network request, so it can
 * never fall back to an empty card on a slow phone connection).
 */
export function CardBack({ className, glow }: { className?: string; glow?: string }) {
  const settingsUrl = useCardBackImage();
  /** 0 = admin url (or the shipped pokemon back when unset), 1 = shipped back, 2 = css design */
  const [stage, setStage] = useState(0);
  useDeferredEffect(() => setStage(0), [settingsUrl]);
  const primary = settingsUrl || DEFAULT_CARD_BACK;
  const effective = stage === 0 ? primary : stage === 1 ? DEFAULT_CARD_BACK : null;
  const showImage = effective !== null;

  return (
    <div
      className={cn(
        "relative h-full w-full overflow-hidden rounded-[14px] border border-white/12 bg-[#070d1d]",
        className,
      )}
      style={{
        boxShadow: glow
          ? `0 24px 70px -34px ${glow}, inset 0 0 40px -18px ${glow}88`
          : "0 18px 44px -30px #000",
      }}
    >
      {showImage ? (
        <img
          src={effective as string}
          alt=""
          aria-hidden
          draggable={false}
          onError={() => setStage(effective !== DEFAULT_CARD_BACK ? 1 : 2)}
          className="h-full w-full select-none object-cover"
        />
      ) : (
        <>
          {/* deep navy vignette */}
          <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_10%,#182a56_0%,#0d1836_38%,#060a16_100%)]" />
          {/* animated vortex */}
          <div
            className="card-back-vortex absolute left-1/2 top-1/2 aspect-square w-[132%] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-90"
            style={{
              background:
                "conic-gradient(from 0deg, rgba(59,130,246,0) 0deg, rgba(56,189,248,0.55) 60deg, rgba(37,99,235,0.15) 120deg, rgba(125,211,252,0.5) 190deg, rgba(30,64,175,0) 260deg, rgba(56,189,248,0.35) 320deg, rgba(59,130,246,0) 360deg)",
              filter: "blur(6px)",
              maskImage: "radial-gradient(circle, #000 18%, rgba(0,0,0,0.85) 52%, transparent 76%)",
              WebkitMaskImage: "radial-gradient(circle, #000 18%, rgba(0,0,0,0.85) 52%, transparent 76%)",
            }}
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(8,14,32,0.92)_0%,rgba(8,14,32,0.35)_26%,transparent_44%)]" />
          {/* gold filigree frame */}
          <div className="absolute inset-[5%] rounded-[10px] border border-gold/45" />
          <div className="absolute inset-[7.5%] rounded-[8px] border border-gold/20" />
          <div className="pointer-events-none absolute inset-[5%] rounded-[10px] shadow-[inset_0_0_26px_rgba(245,194,75,0.18)]" />
          {/* corner flourishes */}
          {[
            "left-[6.5%] top-[6.5%]",
            "right-[6.5%] top-[6.5%] rotate-90",
            "right-[6.5%] bottom-[6.5%] rotate-180",
            "left-[6.5%] bottom-[6.5%] -rotate-90",
          ].map((pos) => (
            <svg key={pos} viewBox="0 0 40 40" className={cn("absolute h-[13%] w-[13%] text-gold/50", pos)} fill="none">
              <path d="M2 20c0-10 8-18 18-18" stroke="currentColor" strokeWidth="1.4" />
              <path d="M6 20c0-8 6-14 14-14" stroke="currentColor" strokeWidth="1" opacity="0.7" />
              <circle cx="8" cy="8" r="1.6" fill="currentColor" />
            </svg>
          ))}
          {/* red emblem */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <div className="relative flex h-[19%] min-h-[52px] w-[19%] min-w-[52px] items-center justify-center rounded-full bg-[radial-gradient(circle_at_38%_32%,#ff7a59,#d1341f_58%,#8f1b0d)] shadow-[0_10px_30px_-8px_rgba(0,0,0,0.9),inset_0_0_0_3px_rgba(255,255,255,0.35)] ring-2 ring-gold/70">
              <svg viewBox="0 0 40 40" className="h-[58%] w-[58%] text-white/95" fill="currentColor">
                <path d="M20 6c3.6 2.6 6 6.4 6 10.4 0 1.5-.3 2.8-.9 4l4.4 2.4-1.9 4.2-4.6-1.6c-1.2 1.3-2.7 2-4.4 2s-3.2-.7-4.4-2l-4.6 1.6L7.7 23l4.4-2.4c-.6-1.2-.9-2.5-.9-4C11.2 12.4 13.6 8.6 20 6z" />
                <circle cx="17" cy="15.5" r="1.2" fill="#0b1020" />
                <circle cx="23" cy="15.5" r="1.2" fill="#0b1020" />
              </svg>
            </div>
          </div>
          {/* texture + sparkles */}
          <div className="pointer-events-none absolute inset-0 opacity-[0.22] mix-blend-overlay [background-image:repeating-linear-gradient(45deg,rgba(255,255,255,0.35)_0_1px,transparent_1px_7px)]" />
          <div className="card-back-sparkle pointer-events-none absolute inset-0" />
        </>
      )}

      {glow && (
        <span
          className="pointer-events-none absolute inset-0 rounded-[14px]"
          style={{ boxShadow: `inset 0 0 30px -8px ${glow}aa` }}
        />
      )}
    </div>
  );
}
