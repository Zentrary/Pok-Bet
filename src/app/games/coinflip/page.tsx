import type { Metadata } from "next";
import { CoinflipGame } from "@/components/coinflip-game";

export const metadata: Metadata = {
  title: "Coin flip",
  description: "ทายหัวก้อยโปเกบอลกับเหรียญดาว ทายถูกจ่าย ×1.96 ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <CoinflipGame />;
}
