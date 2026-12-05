import type { Metadata } from "next";
import { FanTanGame } from "@/components/games/fantan-game";

export const metadata: Metadata = { title: "Fan Tan" };

export default function Page() {
  return <FanTanGame />;
}
