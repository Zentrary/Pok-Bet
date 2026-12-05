import type { Metadata } from "next";
import { DiceGame } from "@/components/games/dice-game";

export const metadata: Metadata = {
  title: "Dice",
  description: "เลื่อนเลือกโอกาสชนะ ทอยลูกเต๋าให้ต่ำกว่าเส้น ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <DiceGame />;
}
