import type { Metadata } from "next";
import { GamesHub } from "@/components/games-hub";

export const metadata: Metadata = {
  title: "Games",
  description: "Card games built around your TCGBet collection.",
};

export default function GamesPage() {
  return <GamesHub />;
}
