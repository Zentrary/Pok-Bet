"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/**
 * Demo (practice) mode — Round 50.
 *
 * Every game in the games hub can be played two ways: for real (server RPCs, real points
 * and cards) or as a demo. Demo rounds are simulated entirely in the browser with the
 * same mathematics the server uses (same crash curve and edge, same mines multiplier
 * formula, same trade-up/case-break/upgrade odds), against a pretend balance that lives
 * in localStorage. Nothing in demo mode touches the real wallet, the vault, or any RPC:
 * no points are spent, no cards move, and demo "rewards" are catalog cards shown for
 * display only. Pack opening has a separate free preview without a demo wallet.
 */

export type PlayMode = "real" | "demo";

const MODE_KEY = "pokbet_play_mode";
const BALANCE_KEY = "pokbet_demo_points";
export const DEMO_START_BALANCE = 10_000;

function readMode(): PlayMode {
  try {
    return localStorage.getItem(MODE_KEY) === "demo" ? "demo" : "real";
  } catch {
    return "real";
  }
}

function readBalance(): number {
  try {
    const raw = localStorage.getItem(BALANCE_KEY);
    // Number(null) is 0, not NaN — without this a first-time demo player
    // would start on 0 points and every start button would sit disabled.
    if (raw === null) return DEMO_START_BALANCE;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEMO_START_BALANCE;
  } catch {
    return DEMO_START_BALANCE;
  }
}

function emit(event: string) {
  window.dispatchEvent(new Event(event));
}

/** The shared real/demo switch. Persists across pages, so the choice follows the player. */
export function usePlayMode() {
  const [mode, setModeState] = useState<PlayMode>("real");

  useEffect(() => {
    void Promise.resolve().then(() => setModeState(readMode()));
    const on = () => setModeState(readMode());
    window.addEventListener("pokbet-mode", on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener("pokbet-mode", on);
      window.removeEventListener("storage", on);
    };
  }, []);

  const setMode = useCallback((next: PlayMode) => {
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* private mode — the in-memory state still applies */
    }
    emit("pokbet-mode");
    setModeState(next);
  }, []);

  return { mode, setMode, demo: mode === "demo" };
}

/** The pretend balance. Every demo game reads and writes this one wallet. */
export function useDemoWallet() {
  const [balance, setBalance] = useState(DEMO_START_BALANCE);

  useEffect(() => {
    void Promise.resolve().then(() => setBalance(readBalance()));
    const on = () => setBalance(readBalance());
    window.addEventListener("pokbet-demo-balance", on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener("pokbet-demo-balance", on);
      window.removeEventListener("storage", on);
    };
  }, []);

  const write = useCallback((next: number) => {
    const value = Math.max(0, Math.floor(next));
    try {
      localStorage.setItem(BALANCE_KEY, String(value));
    } catch {
      /* ignore */
    }
    emit("pokbet-demo-balance");
    setBalance(value);
  }, []);

  const spend = useCallback((amount: number) => write(readBalance() - amount), [write]);
  const gain = useCallback((amount: number) => write(readBalance() + amount), [write]);
  /** Top the pretend balance back up to the starting amount (never lowers it). */
  const refill = useCallback(() => write(Math.max(readBalance(), DEMO_START_BALANCE)), [write]);

  return { balance, spend, gain, refill };
}

export type DemoCard = {
  id: string;
  name: string;
  image_small: string | null;
  image_large: string | null;
  buyback_points: number;
  rarity_tier: string | null;
};

/**
 * A random real catalog card for a demo reward display. The catalog is public-read, so
 * this works signed out too. Display only — the card is never granted.
 */
export async function randomDemoCard(
  tier: string | null,
  minValue = 0,
  maxValue = Number.MAX_SAFE_INTEGER,
): Promise<DemoCard | null> {
  let query = supabase
    .from("tcg_cards")
    .select("id,name,image_small,image_large,buyback_points,rarity_tier", { count: "exact", head: true })
    .gt("buyback_points", 0)
    .gte("buyback_points", Math.max(0, Math.floor(minValue)))
    .lte("buyback_points", Math.floor(maxValue));
  if (tier) query = query.eq("rarity_tier", tier);
  const { count } = await query;
  if (!count) return null;

  const offset = Math.floor(Math.random() * count);
  let page = supabase
    .from("tcg_cards")
    .select("id,name,image_small,image_large,buyback_points,rarity_tier")
    .gt("buyback_points", 0)
    .gte("buyback_points", Math.max(0, Math.floor(minValue)))
    .lte("buyback_points", Math.floor(maxValue));
  if (tier) page = page.eq("rarity_tier", tier);
  const { data } = await page.order("id", { ascending: true }).range(offset, offset);
  const row = (data as DemoCard[] | null)?.[0];
  return row ?? null;
}
