import type { Metadata } from "next";
import { ScratchGame } from "@/components/games/scratch-game";

export const metadata: Metadata = { title: "Scratch Card" };

export default function Page() {
  return <ScratchGame />;
}
