import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://tcg-bet.vercel.app";
  const now = new Date();
  return [
    { url: base, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/packs`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/live`, lastModified: now, changeFrequency: "hourly", priority: 0.6 },
    { url: `${base}/leaderboard`, lastModified: now, changeFrequency: "hourly", priority: 0.5 },
    { url: `${base}/help`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/legal`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/status`, lastModified: now, changeFrequency: "hourly", priority: 0.2 },
  ];
}
