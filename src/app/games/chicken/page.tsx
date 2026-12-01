import type { Metadata } from "next";
import { ChickenGame } from "@/components/chicken-game";

export const metadata: Metadata = {
  title: "Chicken Road",
  description: "พาไก่น้อยข้ามถนน 20 ก้าว ตัวคูณโตทุกก้าว หยุดเก็บได้ตลอด ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <ChickenGame />;
}
