import type { Metadata } from "next";
import { UpDownGame } from "@/components/games/updown-game";

export const metadata: Metadata = {
  title: "7 Up 7 Down",
  description: "เกมลูกเต๋า 2 ลูก ทายผลรวมต่ำกว่า 7 เซเว่น 7 พอดี หรือสูงกว่า 7 เซเว่นจ่าย 5.7 เท่า",
};

export default function Page() {
  return <UpDownGame />;
}