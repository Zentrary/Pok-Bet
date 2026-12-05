import type { Metadata } from "next";
import { TreasureMapGame } from "@/components/games/treasuremap-game";

export const metadata: Metadata = { title: "Treasure Map" };

export default function Page() {
  return <TreasureMapGame />;
}
