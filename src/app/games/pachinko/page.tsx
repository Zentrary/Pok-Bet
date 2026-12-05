import type { Metadata } from "next";
import { PachinkoGame } from "@/components/games/pachinko-game";

export const metadata: Metadata = { title: "Pachinko" };

export default function Page() {
  return <PachinkoGame />;
}
