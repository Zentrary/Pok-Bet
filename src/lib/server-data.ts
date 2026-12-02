
import type { PackRow } from "@/components/pack-card";

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const PACK_FIELDS =
  "id,slug,name,name_en,price_points,cards_per_pack,status,cover_mode,cover_url,set_logo,set_symbol,hero_image,hero_name,series_name,release_date,is_featured,sort_order,set_id";

type FetchOpts = { revalidate?: number };

async function rest<T>(path: string, opts: FetchOpts = {}): Promise<T | null> {
  if (!URL_BASE || !KEY) return null;
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
      next: { revalidate: opts.revalidate ?? 60 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function rpc<T>(fn: string, body: unknown = {}, opts: FetchOpts = {}): Promise<T | null> {
  if (!URL_BASE || !KEY) return null;
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      next: { revalidate: opts.revalidate ?? 60 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getHomePacks(): Promise<PackRow[] | null> {
  const rows = await rest<PackRow[]>(
    `tcg_v_packs?select=${PACK_FIELDS}&status=eq.active&order=is_featured.desc,release_date.desc.nullslast&limit=60`,
  );
  return rows && rows.length ? rows : null;
}

/**
 * Every pack that can be browsed. Paged because PostgREST caps a response (1,000 rows by
 * default) and the catalogue is already >200 packs and still growing — a silent truncation here
 * would drop packs from the catalogue *and* make the slug guard 404 a pack that exists.
 */
export async function getCatalogPacks(): Promise<PackRow[] | null> {
  const PAGE = 500;
  const all: PackRow[] = [];
  for (let offset = 0; offset < 5000; offset += PAGE) {
    const rows = await rest<PackRow[]>(
      `tcg_v_packs?select=${PACK_FIELDS}&status=neq.archived&order=sort_order.asc&limit=${PAGE}&offset=${offset}`,
    );
    if (rows === null) return all.length ? all : null;
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all.length ? all : null;
}

export type PublicStats = { packs: number; cards: number; sets: number; series: number; members: number; pulls_today: number };

export async function getPublicStats(): Promise<PublicStats | null> {
  const s = await rpc<PublicStats>("tcg_public_stats");
  if (!s) return null;
  return {
    packs: Number(s.packs ?? 0),
    cards: Number(s.cards ?? 0),
    sets: Number(s.sets ?? 0),
    series: Number(s.series ?? 0),
    members: Number(s.members ?? 0),
    pulls_today: Number(s.pulls_today ?? 0),
  };
}

export type RecentHit = {
  id: number;
  created_at: string;
  card_name: string;
  image_small: string | null;
  image_large: string | null;
  buyback_points: number | null;
  tier_name_th: string | null;
  tier_name_en: string | null;
  tier_color: string | null;
  player_name: string | null;
  pack_name: string | null;
};

export async function getRecentHits<T>(limit = 60): Promise<T[] | null> {
  const rows = await rest<T[]>(
    `tcg_v_recent_hits?select=id,created_at,card_name,image_small,image_large,buyback_points,tier_name_th,tier_name_en,tier_color,player_name,pack_name&order=created_at.desc&limit=${limit}`,
    { revalidate: 20 },
  );
  return rows ?? null;
}

// ── loot boxes (Round 70: real metadata + sitemap entries for every live box) ──

export type PublicBox = {
  id: string;
  slug: string;
  name: string;
  name_th: string | null;
  name_en: string | null;
  image_url: string;
  description: string;
  price_points: number;
};

const BOX_FIELDS = "id,slug,name,name_th,name_en,image_url,description,price_points";

export async function getLiveBoxes(): Promise<PublicBox[] | null> {
  const rows = await rest<PublicBox[]>(
    `tcg_loot_boxes?select=${BOX_FIELDS}&is_active=eq.true&order=sort_order.asc&limit=200`,
  );
  return rows ?? null;
}

export async function getBoxBySlug(slug: string): Promise<PublicBox | null> {
  const rows = await rest<PublicBox[]>(
    `tcg_loot_boxes?select=${BOX_FIELDS}&slug=eq.${encodeURIComponent(slug)}&is_active=eq.true&limit=1`,
  );
  return rows?.[0] ?? null;
}
