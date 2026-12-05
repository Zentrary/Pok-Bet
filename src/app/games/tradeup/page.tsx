import type { Metadata } from "next";
import { TradeUpGame } from "@/components/games/tradeup-game";

export const metadata: Metadata = {
  title: "แลกขั้นการ์ด · Card trade-up",
  description: "5 การ์ดระดับเดียวกันแลกเป็น 1 ใบระดับถัดไป ใช้การ์ดหรือพอยต์ก็ได้",
};

export default function TradeUpPage() {
  return <TradeUpGame />;
}
