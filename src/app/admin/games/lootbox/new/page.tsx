import type { Metadata } from "next";
import { LootboxCreate } from "@/components/admin/lootbox-editor";

export const metadata: Metadata = { title: "สร้างกล่องใหม่", robots: { index: false } };

export default function AdminLootboxNew() {
  return <LootboxCreate />;
}
