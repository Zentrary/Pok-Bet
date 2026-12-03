import type { Metadata } from "next";
import { FruitReelsGame } from "@/components/fruit-reels-game";

export const metadata: Metadata = {
  title: "ฟรุต รีลส์ — สล็อตคลาสสิก",
  description:
    "สล็อตคลาสสิก 3×3 จำนวน 5 เพย์ไลน์ BAR ไวลด์และเชอร์รี เดิมพันด้วยพอยต์ ผลทุกหมุนตัดสินบนเซิร์ฟเวอร์",
  alternates: { canonical: "/games/fruit-reels" },
};

export default function Page() {
  return <FruitReelsGame />;
}