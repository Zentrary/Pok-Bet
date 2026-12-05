import type { Metadata } from "next";
import { WheelGame } from "@/components/games/wheel-game";

export const metadata: Metadata = {
  title: "Wheel",
  description: "หมุนวงล้อ 15 ช่อง แดง/ดำจ่าย ×2 ช่องเขียวจ่าย ×14 ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <WheelGame />;
}
