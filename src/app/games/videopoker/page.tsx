import type { Metadata } from "next";
import { VideoPokerGame } from "@/components/games/videopoker-game";

export const metadata: Metadata = {
  title: "Video Poker",
  description: "วิดีโอโป๊กเกอร์ Jacks or Better เก็บไพ่และจั่วใหม่ 1 ครั้ง รอยัลฟลัชจ่าย 250 เท่า",
};

export default function Page() {
  return <VideoPokerGame />;
}