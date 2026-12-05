import type { Metadata } from "next";
import { TowerGame } from "@/components/games/tower-game";

export const metadata: Metadata = {
  title: "Gym Tower",
  description: "ปีนหอคอย 9 ชั้นเลี่ยงระเบิด ยิ่งสูงยิ่งจ่ายหนัก ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <TowerGame />;
}
