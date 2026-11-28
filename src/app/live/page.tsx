import type { Metadata } from "next";
import LiveView from "@/components/live-view";
import { getRecentHits, type RecentHit } from "@/lib/server-data";

export const revalidate = 20;

export const metadata: Metadata = {
  title: "เปิดล่าสุดทั้งระบบ — TCGBet",
  description: "การ์ดที่ผู้เล่นเปิดได้แบบเรียลไทม์ จากทุกซองในระบบ",
};

export default async function LivePage() {
  const rows = await getRecentHits<RecentHit>(60);
  return <LiveView initialRows={rows} />;
}
