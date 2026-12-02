/**
 * Social cards for the loot boxes.
 *
 * CHANGED (Round 75 verification pass): the box pages pointed `og:image` straight at the
 * cover `.webp`. Meta's and LINE's link scrapers still refuse WebP on a large share of
 * requests, so a shared link could unfurl with no picture at all — which for a Thai audience
 * (LINE is the main share channel) costs every click. Each box that has a cover now also
 * ships a 1200×630 JPEG derivative under `/og/`; anything without one falls back to the
 * original cover URL.
 */
const BOXES_WITH_OG: ReadonlySet<string> = new Set([
  "bag-vault",
  "chain-vault",
  "console-vault",
  "art-toy-vault",
  "gaming-rig-vault",
  "hypercar-vault",
  "perfume-vault",
  "sneaker-vault",
  "watch-vault",
]);

export function boxOgImage(slug: string, fallback?: string | null): string | undefined {
  if (BOXES_WITH_OG.has(slug)) return `/og/lootbox-${slug}.jpg`;
  return fallback || undefined;
}
