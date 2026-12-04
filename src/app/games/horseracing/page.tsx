import type { Metadata } from "next";
import { HorseRacingGame } from "@/components/horseracing-game";

export const metadata: Metadata = { title: "Horse Racing" };

export default function Page() {
  return <HorseRacingGame />;
}
