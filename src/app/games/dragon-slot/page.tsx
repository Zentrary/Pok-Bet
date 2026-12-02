import type { Metadata } from "next";
import { DragonSlot } from "@/components/dragon-slot";

export const metadata: Metadata = {
  title: "มังกรทองคำ — สล็อต",
  description:
    "สล็อต 5×3 ธีมมังกรจีน 20 เพย์ไลน์ RTP 96% ฟรีสปินคูณ ×3 พร้อมโหมดซื้อฟรีสปิน แลกด้วยพอยต์ในเกม",
  alternates: { canonical: "/games/dragon-slot" },
};

export default function Page() {
  return <DragonSlot />;
}
