import type { Metadata } from "next";
import { MegaWheelGame } from "@/components/megawheel-game";

export const metadata: Metadata = { title: "Mega Wheel" };

export default function Page() {
  return <MegaWheelGame />;
}
