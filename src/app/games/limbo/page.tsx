import type { Metadata } from "next";
import { LimboGame } from "@/components/games/limbo-game";

export const metadata: Metadata = {
  title: "Limbo",
  description: "ตั้งเป้าตัวคูณแล้วสุ่มครั้งเดียว เป้าสูงจ่ายหนัก ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <LimboGame />;
}
