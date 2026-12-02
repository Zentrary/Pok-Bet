import type { Metadata } from "next";
import { LootboxGame } from "@/components/lootbox-game";

export const metadata: Metadata = {
  title: "Loot box",
  description: "เปิดกล่องสุ่มสไตล์เคสด้วยพอยต์ ลุ้นไอเทมแลกพอยต์คืนทันทีตามมูลค่าไอเทม",
};

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <LootboxGame slug={slug} />;
}
