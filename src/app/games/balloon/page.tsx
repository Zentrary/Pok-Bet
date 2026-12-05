import type { Metadata } from "next";
import { BalloonGame } from "@/components/games/balloon-game";

export const metadata: Metadata = { title: "Balloon Pop" };

export default function Page() {
  return <BalloonGame />;
}
