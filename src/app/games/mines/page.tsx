import type { Metadata } from "next";
import { MinesGame } from "@/components/games/mines-game";

export const metadata: Metadata = {
  title: "Card Mines",
  description: "เปิดการ์ดทีละใบ หลบระเบิด ถอนให้ทันก่อนพลาด ใช้พอยต์ในการเล่น",
};

export default function MinesPage() {
  return <MinesGame />;
}
