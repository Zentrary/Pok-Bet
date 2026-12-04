import type { Metadata } from "next";
import { ScratchGame } from "@/components/scratch-game";

export const metadata: Metadata = { title: "Scratch Card" };

export default function Page() {
  return <ScratchGame />;
}
