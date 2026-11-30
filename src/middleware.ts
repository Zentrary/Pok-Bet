import { NextResponse, type NextRequest } from "next/server";

/**
 * Real 404 for unknown pack slugs.
 *
 * `notFound()` inside a server component can only *render* the not-found UI once Next has
 * started streaming the response, so the status line is already 200 — search engines index a
 * "not found" pack as a live page. Deciding here, before the page renders, gives a real 404.
 *
 * Failure policy: if the catalogue cannot be fetched we let the page render and decide for
 * itself. A network hiccup must never 404 a pack that exists.
 */
const CATALOG_TTL_MS = 60_000;
let cachedSlugs: { at: number; slugs: Set<string> } | null = null;

async function knownSlugs(): Promise<Set<string> | null> {
  if (cachedSlugs && Date.now() - cachedSlugs.at < CATALOG_TTL_MS) return cachedSlugs.slugs;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/rest/v1/tcg_v_packs?select=slug&limit=5000`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { slug: string }[];
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const slugs = new Set(rows.map((r) => r.slug));
    cachedSlugs = { at: Date.now(), slugs };
    return slugs;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const match = /^\/packs\/([^/]+)\/?$/.exec(request.nextUrl.pathname);
  if (!match) return NextResponse.next();

  const slug = decodeURIComponent(match[1]);
  // the rewrite target itself must pass straight through (it is never a real pack)
  if (slug === "not-found") return NextResponse.next();
  const slugs = await knownSlugs();
  if (slugs && !slugs.has(slug)) {
    return NextResponse.rewrite(new URL("/packs/not-found", request.url), { status: 404 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/packs/:slug*"] };
