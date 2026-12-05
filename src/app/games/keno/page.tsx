import type { Metadata } from "next";
import { KenoGame } from "@/components/games/keno-game";

export const metadata: Metadata = {
  title: "Keno",
  description: "เลือกเลข 1–10 ตัวจาก 40 ลุ้นเลขออก 10 ตัวตามตารางจ่าย ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <KenoGame />;
}
