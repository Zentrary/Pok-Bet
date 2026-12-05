import type { Metadata } from "next";
import { GoldMinerGame } from "@/components/games/goldminer-game";

export const metadata: Metadata = { title: "Gold Miner" };

export default function Page() {
  return <GoldMinerGame />;
}
