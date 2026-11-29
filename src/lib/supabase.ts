import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(url, anon, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  realtime: { params: { eventsPerSecond: 5 } },
});

export type Profile = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  first_name: string | null;
  last_name: string | null;
  nickname: string | null;
  age: number | null;
  role: "customer" | "staff" | "admin";
  status: string;
  locale: string;
};

export type Wallet = { user_id: string; balance_points: number };

export type PullCard = {
  vault_item_id: string;
  card_id: string;
  name: string;
  rarity: string | null;
  tier: string;
  tier_name_th: string;
  tier_name_en: string;
  tier_color: string;
  vfx_level: number;
  image_small: string | null;
  image_large: string | null;
  set_id: string;
  buyback_points: number;
  market_price_thb: number | null;
  pack_no: number;
  slot: number;
};

export type OpenResult = {
  ok: boolean;
  open_id: string;
  pack_id: string;
  pack_name: string;
  quantity: number;
  cost_points: number;
  balance: number;
  seed: string;
  cards_per_pack: number;
  pulls: PullCard[];
};
