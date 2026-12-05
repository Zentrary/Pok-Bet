import type { Metadata } from "next";
import { CaseBreakGame } from "@/components/games/casebreak-game";

export const metadata: Metadata = {
  title: "ทุบกองการ์ด · Case break",
  description: "รวมการ์ดทั้งกองแล้วเปิดออกมาเป็นการ์ดใบเดียว ใช้การ์ดหรือพอยต์ก็ได้",
};

export default function CaseBreakPage() {
  return <CaseBreakGame />;
}
