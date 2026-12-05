import type { Metadata } from "next";
import { LootboxIndexRedirect } from "@/components/games/lootbox-game";

export const metadata: Metadata = {
  title: "Loot boxes",
  description: "เปิดกล่องสุ่มสไตล์เคสด้วยพอยต์ ลุ้นไอเทมระดับตำนาน แลกพอยต์คืนทันทีตามมูลค่าไอเทม",
};

export default function Page() {
  return <LootboxIndexRedirect />;
}
