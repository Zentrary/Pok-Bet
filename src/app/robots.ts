import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/account", "/login", "/register"] }],
    sitemap: "https://tcg-bet.vercel.app/sitemap.xml",
  };
}
