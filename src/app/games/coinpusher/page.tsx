import type { Metadata } from "next";
import { CoinPusherGame } from "@/components/games/coinpusher-game";

export const metadata: Metadata = { title: "Coin Pusher" };

export default function Page() {
  return <CoinPusherGame />;
}
