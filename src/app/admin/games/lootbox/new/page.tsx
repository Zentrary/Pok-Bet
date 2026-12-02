import type { Metadata } from "next";
import { LootboxCreate } from "@/components/lootbox-admin-editor";

export const metadata: Metadata = { title: "สร้างกล่องใหม่", robots: { index: false } };

export default function AdminLootboxNew() {
  return <LootboxCreate />;
}
