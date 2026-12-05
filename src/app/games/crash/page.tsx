import type { Metadata } from "next";
import { CrashGame } from "@/components/games/crash-game";

export const metadata: Metadata = {
  title: "Crash",
  description: "ตัวคูณวิ่งขึ้นทุกวินาที ถอนให้ทันก่อนแตก ใช้พอยต์ในการเล่น",
};

export default function CrashPage() {
  return <CrashGame />;
}
