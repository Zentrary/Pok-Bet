import type { Metadata } from "next";
import PacksView from "@/components/packs-view";
import { getCatalogPacks } from "@/lib/server-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "ซองการ์ดทั้งหมด",
  description: "เลือกซองการ์ดจากทุกยุค ทุกซีรีส์ พร้อมอัตราดรอปและราคาโปร่งใส",
};

export default async function PacksPage() {
  const packs = await getCatalogPacks();
  return <PacksView initialPacks={packs} />;
}
