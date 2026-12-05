import type { Metadata } from "next";
import { BaccaratGame } from "@/components/games/baccarat-game";

export const metadata: Metadata = {
  title: "Baccarat",
  description: "บาคาร่าเต็มรูปแบบด้วยพอยต์ ผู้เล่นจ่าย 1:1 เจ้ามือ 0.95:1 เสมอ 8:1 กติกาไพ่ใบที่สามตามโต๊ะคาสิโนจริง",
};

export default function Page() {
  return <BaccaratGame />;
}
