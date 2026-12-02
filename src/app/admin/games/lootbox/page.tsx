import type { Metadata } from "next";
import { LootboxAdminList } from "@/components/lootbox-admin-list";

export const metadata: Metadata = { title: "จัดการกล่องสุ่ม", robots: { index: false } };

export default function AdminLootboxIndex() {
  return <LootboxAdminList />;
}
