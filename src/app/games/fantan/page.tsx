import type { Metadata } from "next";
import { FanTanGame } from "@/components/fantan-game";

export const metadata: Metadata = { title: "Fan Tan" };

export default function Page() {
  return <FanTanGame />;
}
