import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // private screens and the login wall add no value to a search result
        disallow: ["/admin", "/account", "/login", "/register", "/api/"],
      },
    ],
    sitemap: "https://tcg-bet.vercel.app/sitemap.xml",
    host: "https://tcg-bet.vercel.app",
  };
}
