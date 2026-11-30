import type { Metadata } from "next";
import { ExchangeGame } from "@/components/exchange-game";

export const metadata: Metadata = {
  title: "แลกการ์ด ↔ พอยต์ · Card ⇄ point exchange",
  description: "แปลงการ์ดที่ไม่ใช้เป็นพอยต์ หรือใช้พอยต์แลกการ์ดใบใหม่",
};

export default function ExchangePage() {
  return <ExchangeGame />;
}
