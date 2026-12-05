import type { Metadata } from "next";
import { BingoGame } from "@/components/games/bingo-game";

export const metadata: Metadata = {
  title: "Bingo 75",
  description: "บิงโก 75 ลูก ซื้อการ์ด 1–4 ใบ จั่ว 40 ลูก ครบเส้นเร็วสูงสุด 17 เท่า",
};

export default function Page() {
  return <BingoGame />;
}