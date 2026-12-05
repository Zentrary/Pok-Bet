import type { Metadata } from "next";
import { PokDengGame } from "@/components/games/pokdeng-game";

export const metadata: Metadata = {
  title: "Pok Deng",
  description: "เกมไพ่ป๊อกเด้ง 2 ใบ จั่วเพิ่มได้ 1 ใบ ป็อก 8/9 ตอง เด้ง สเตรท คูณพอยต์สูงสุด 15 เท่า",
};

export default function Page() {
  return <PokDengGame />;
}