import type { Metadata } from "next";
import { SicBoGame } from "@/components/games/sicbo-game";

export const metadata: Metadata = {
  title: "Sic Bo",
  description: "สิกโบลูกเต๋า 3 ลูก วางเดิมพันเล็ก/ใหญ่ ผลรวม ตอง คู่ และคอมโบ ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <SicBoGame />;
}