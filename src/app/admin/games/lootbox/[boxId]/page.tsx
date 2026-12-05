import type { Metadata } from "next";
import { LootboxEditor } from "@/components/admin/lootbox-editor";

export const metadata: Metadata = { title: "แก้ไขกล่องสุ่ม", robots: { index: false } };

export default async function AdminLootboxBox({ params }: { params: Promise<{ boxId: string }> }) {
  const { boxId } = await params;
  return <LootboxEditor boxId={boxId} />;
}
