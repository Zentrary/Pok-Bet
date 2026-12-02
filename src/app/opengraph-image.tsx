import { ImageResponse } from "next/og";
import { SITE_HOST } from "@/lib/site";

export const alt = "TCGBet | card pack opening platform";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #0b0c14 0%, #141225 45%, #07080b 100%)",
          padding: "72px",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: "linear-gradient(135deg, #7C5CFF, #22D3EE)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 30,
              fontWeight: 700,
            }}
          >
            T
          </div>
          <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: 1 }}>TCGBet</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 74, fontWeight: 800, lineHeight: 1.1, maxWidth: 900 }}>
            Rip packs. Keep the cards.
          </div>
          <div style={{ fontSize: 30, color: "rgba(255,255,255,0.62)", maxWidth: 860 }}>
            Real card catalog · 1999 to today · instant point buyback · physical shipping
          </div>
        </div>

        <div style={{ display: "flex", gap: 14, fontSize: 22, color: "rgba(255,255,255,0.5)" }}>
          <span style={{ color: "#F5C24B" }}>{SITE_HOST}</span>
          <span>·</span>
          <span>Server-verified rolls</span>
          <span>·</span>
          <span>18+</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
