import type { Metadata } from "next";
import { GamesHub } from "@/components/games-hub";

export const metadata: Metadata = {
  title: "Games",
  description: "Card games built around your TCGBet collection.",
};

export default function GamesPage() {
  return (
    <>
      {/* the featured banner is the LCP element on this route: fetch it with the document */}
      <link rel="preload" as="image" href="/games/upgrade.webp" fetchPriority="high" />
      <GamesHub />
    </>
  );
}
