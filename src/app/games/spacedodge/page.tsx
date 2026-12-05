import type { Metadata } from "next";
import { SpaceDodgeGame } from "@/components/games/spacedodge-game";

export const metadata: Metadata = { title: "Space Dodge" };

export default function Page() {
  return <SpaceDodgeGame />;
}
