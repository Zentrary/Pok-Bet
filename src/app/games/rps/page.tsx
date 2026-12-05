import type { Metadata } from "next";
import { RpsGame } from "@/components/games/rps-game";

export const metadata: Metadata = { title: "Rock Paper Scissors" };

export default function Page() {
  return <RpsGame />;
}
