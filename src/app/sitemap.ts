import type { MetadataRoute } from "next";
import { getCatalogPacks, getLiveBoxes } from "@/lib/server-data";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

const GAME_SLUGS = [
  "upgrade",
  "tradeup",
  "casebreak",
  "crash",
  "mines",
  "plinko",
  "limbo",
  "dice",
  "wheel",
  "keno",
  "coinflip",
  "hilo",
  "tower",
  "chicken",
  "blackjack",
  "baccarat",
  // CHANGED: casino pack — roulette, Sic Bo, 7 Up 7 Down, Pok Deng, Video Poker, Bingo and Fish Hunter.
  "roulette",
  "sicbo",
  "updown",
  "pokdeng",
  "videopoker",
  "bingo",
  "fishing",
  // CHANGED: both slot cabinets were removed at the owner's request.
];

/**
 * Every page a search engine is allowed to index.
 *
 * CHANGED (Round 70): the sitemap only listed six hand-written routes, so the 200+ pack pages
 * and every live loot box were invisible to crawlers. Packs and boxes are read from the same
 * cached catalogue the pages use; if the database is unreachable at build time the static routes
 * still ship, and the hourly revalidation picks the rest up later.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = SITE_URL;
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: base, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/packs`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/games`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/live`, lastModified: now, changeFrequency: "hourly", priority: 0.6 },
    { url: `${base}/leaderboard`, lastModified: now, changeFrequency: "hourly", priority: 0.5 },
    { url: `${base}/help`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/legal`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/status`, lastModified: now, changeFrequency: "hourly", priority: 0.2 },
    ...GAME_SLUGS.map((slug) => ({
      url: `${base}/games/${slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];

  const [packs, boxes] = await Promise.all([getCatalogPacks(), getLiveBoxes()]);

  const packRoutes: MetadataRoute.Sitemap = (packs ?? []).map((pack) => ({
    url: `${base}/packs/${pack.slug}`,
    lastModified: pack.release_date ? new Date(pack.release_date) : now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  const boxRoutes: MetadataRoute.Sitemap = (boxes ?? []).map((box) => ({
    url: `${base}/games/lootbox/${box.slug}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  return [...staticRoutes, ...boxRoutes, ...packRoutes];
}
