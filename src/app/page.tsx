import HomeView from "@/components/home-view";
import { getHomePacks, getPublicStats } from "@/lib/server-data";

export const revalidate = 60;

export default async function HomePage() {
  const [packs, stats] = await Promise.all([getHomePacks(), getPublicStats()]);
  return (
    <HomeView
      initialPacks={packs}
      initialStats={stats ? { packs: stats.packs, cards: stats.cards, sets: stats.sets } : null}
    />
  );
}
