import type { Metadata } from "next";
import { RouletteGame } from "@/components/games/roulette-game";

export const metadata: Metadata = {
  title: "Roulette",
  description: "รูเล็ตยุโรปศูนย์เดียว วางเดิมพันได้หลายช่อง เลขเดี่ยวจ่าย 35:1 ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <RouletteGame />;
}