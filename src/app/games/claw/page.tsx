import type { Metadata } from "next";
import { ClawGame } from "@/components/games/claw-game";

export const metadata: Metadata = { title: "Gacha Claw" };

export default function Page() {
  return <ClawGame />;
}
