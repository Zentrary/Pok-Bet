import type { Metadata } from "next";
import { PenaltyGame } from "@/components/games/penalty-game";

export const metadata: Metadata = { title: "Penalty Shootout" };

export default function Page() {
  return <PenaltyGame />;
}
