import type { Metadata } from "next";
import { FishingGame } from "@/components/games/fishing-game";

export const metadata: Metadata = {
  title: "Fish Hunter",
  description: "ยิงปลา 8 ชนิด ตัวคูณสูงสุด 100 เท่า · จ่ายตามโอกาสจับที่ชัดเจน",
};

export default function Page() {
  return <FishingGame />;
}