import type { Metadata } from "next";
import { PlinkoGame } from "@/components/games/plinko-game";

export const metadata: Metadata = {
  title: "Plinko",
  description: "ปล่อยลูกบอลผ่านตะปู 8–16 แถว ลุ้นช่องตัวคูณสูงสุด ×1,000 ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <PlinkoGame />;
}
