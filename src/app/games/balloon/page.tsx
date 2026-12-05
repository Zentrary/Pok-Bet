import type { Metadata } from "next";
import { BalloonGame } from "@/components/balloon-game";

export const metadata: Metadata = { title: "Balloon Pop" };

export default function Page() {
  return <BalloonGame />;
}
