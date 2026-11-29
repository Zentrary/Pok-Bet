"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

let cachedLogo: string | null | undefined;

/**
 * The site's own logo: the admin-configured `logo_url` image when set,
 * otherwise the standard TCGBet wordmark used in the header.
 */
export function SiteBrand({ className, imgClass }: { className?: string; imgClass?: string }) {
  const [logo, setLogo] = useState<string | null>(cachedLogo ?? null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (cachedLogo !== undefined) return;
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .eq("key", "logo_url")
      .maybeSingle()
      .then(({ data }) => {
        const raw = data?.value;
        const value = raw ? String(raw).replace(/^"|"$/g, "").trim() : "";
        cachedLogo = value || null;
        setLogo(cachedLogo);
      });
  }, []);

  const showImg = Boolean(logo) && !broken;

  return (
    <span className={cn("inline-flex items-center justify-center", className)}>
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo as string}
          alt="TCGBet"
          onError={() => setBroken(true)}
          className={cn("h-12 w-12 rounded-2xl object-contain", imgClass)}
        />
      ) : (
        <span className="font-display text-3xl font-black tracking-tight">
          TCG<span className="gold-text">Bet</span>
        </span>
      )}
    </span>
  );
}
