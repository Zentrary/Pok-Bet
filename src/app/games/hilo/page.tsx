import type { Metadata } from "next";
import { HiloGame } from "@/components/games/hilo-game";

export const metadata: Metadata = {
  title: "Hi-Lo",
  description: "ทายไพ่ใบต่อไปสูงหรือต่ำกว่า ถูกต่อเนื่องตัวคูณพุ่ง ถอนได้ทุกเมื่อ ใช้พอยต์ในการเล่น",
};

export default function Page() {
  return <HiloGame />;
}
