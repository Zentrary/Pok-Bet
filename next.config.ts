import type { NextConfig } from "next";

// The sandbox preview is embedded in the editor; keep production's anti-framing policy intact.
const sandboxPreview = process.env.NODE_ENV === "development" && Boolean(process.env.E2B_SANDBOX_ID);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.supabase.co",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      // Allow the inline silent WAV used to unlock the media channel on mobile.
      "media-src 'self' data:",
      // card scans live on several mirrors: tcgdex (primary), pokemontcg.io,
      // the PocketDecks raw mirror and scrydex — all must pass img-src or the
      // browser silently swaps every repaired card back to the fallback plate
      "img-src 'self' data: blob: https://assets.tcgdex.net https://*.supabase.co https://images.pokemontcg.io https://raw.githubusercontent.com https://images.scrydex.com",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      sandboxPreview ? "frame-ancestors *" : "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Allow the remote development preview host to load Next's client and HMR resources.
  allowedDevOrigins: ["*.e2b.app"],
  devIndicators: sandboxPreview ? false : undefined,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "assets.tcgdex.net" },
      { protocol: "https", hostname: "images.pokemontcg.io" },
      { protocol: "https", hostname: "raw.githubusercontent.com" },
      { protocol: "https", hostname: "images.scrydex.com" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
