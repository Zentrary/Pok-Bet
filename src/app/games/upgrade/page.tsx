import type { Metadata } from "next";
import { CardUpgradeGame } from "@/components/games/card-upgrade-game";

export const metadata: Metadata = {
  title: "Card Upgrade",
  description: "Trade cards from your vault for a chance to add a higher-value target card.",
};

export default function CardUpgradePage() {
  return <CardUpgradeGame />;
}
