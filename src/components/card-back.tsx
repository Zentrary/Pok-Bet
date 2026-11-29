"use client";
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

export function CardBack({ className, glow }: { className?: string; glow?: string }) {
  const url = useCardBackImage();
  const src = url || DEFAULT_CARD_BACK;
  const [broken, setBroken] = useState(false);

  if (src && !broken) {
    return (
      <div
        className={cn("relative h-full w-full overflow-hidden rounded-[14px] bg-[#0b1020]", className)}
        style={glow ? { boxShadow: `0 20px 60px -34px ${glow}` } : undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          aria-hidden
          draggable={false}
          onError={() => setBroken(true)}
          className="h-full w-full select-none object-cover"
        />
        {glow && (
          <span
            className="pointer-events-none absolute inset-0 rounded-[14px] ring-1 ring-inset"
            style={{ boxShadow: `inset 0 0 26px -6px ${glow}88` }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={cn("relative h-full w-full overflow-hidden rounded-[14px] border border-white/12", className)}
      style={{
        background: "radial-gradient(120% 90% at 50% 8%, #1b2140 0%, #10131f 42%, #080a11 100%)",
        boxShadow: glow ? `0 20px 70px -36px ${glow}` : "0 18px 44px -30px #000",
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(45deg, rgba(255,255,255,0.07) 0 1px, transparent 1px 9px), repeating-linear-gradient(-45deg, rgba(255,255,255,0.05) 0 1px, transparent 1px 9px)",
        }}
      />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,#7c5cff33,transparent_58%),radial-gradient(circle_at_50%_100%,#22d3ee1f,transparent_52%)]" />
      <div className="absolute inset-[7%] rounded-[10px] border border-white/14" />
      <div className="absolute inset-[9%] rounded-[8px] border border-white/6" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
        <div
          className="relative flex h-[34%] w-[58%] items-center justify-center"
          style={{ filter: "drop-shadow(0 6px 18px rgba(124,92,255,0.45))" }}
        >
          <svg viewBox="0 0 100 100" className="h-full w-full">
            <defs>
              <linearGradient id="cbstroke" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#c4b5fd" />
                <stop offset="55%" stopColor="#7c5cff" />
                <stop offset="100%" stopColor="#22d3ee" />
              </linearGradient>
            </defs>
            <polygon
              points="50,4 90,26 90,74 50,96 10,74 10,26"
              fill="rgba(8,10,18,0.55)"
              stroke="url(#cbstroke)"
              strokeWidth="2.4"
            />
            <polygon points="50,16 79,32 79,68 50,84 21,68 21,32" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
            <circle cx="50" cy="50" r="17" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
            <text
              x="50"
              y="57"
              textAnchor="middle"
              fontSize="21"
              fontWeight="800"
              fill="rgba(255,255,255,0.9)"
              fontFamily="Sora, sans-serif"
            >
              TCG
            </text>
          </svg>
        </div>
        <div className="text-center">
          <div className="font-display text-[10px] font-extrabold uppercase tracking-[0.42em] text-white/55">TCGBet</div>
          <div className="mt-1 text-[7px] uppercase tracking-[0.3em] text-white/22">Premium Card Packs</div>
        </div>
      </div>

      <div className="pointer-events-none absolute -inset-x-10 -top-20 h-44 rotate-[14deg] bg-[linear-gradient(180deg,rgba(255,255,255,0.16),transparent)] blur-xl" />
    </div>
  );
}
