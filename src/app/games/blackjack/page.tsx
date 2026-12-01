import type { Metadata } from "next";
import { BlackjackGame } from "@/components/blackjack-game";

export const metadata: Metadata = {
  title: "Blackjack",
  description: "แบล็คแจ็ค 21 แต้มกับเจ้ามือ แบล็คแจ็คจ่าย 3:2 ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <BlackjackGame />;
}
