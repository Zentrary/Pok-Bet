import HomeView from "@/components/home-view";
import { getHomePacks, getPublicStats, getRecentHits } from "@/lib/server-data";
import type { Hit } from "@/components/ticker";

export const revalidate = 60;

export default async function HomePage() {
  const [packs, stats, hits] = await Promise.all([getHomePacks(), getPublicStats(), getRecentHits<Hit>(16)]);
  return (
    <HomeView
      initialPacks={packs}
      initialHits={hits}
      initialStats={stats ? { packs: stats.packs, cards: stats.cards, sets: stats.sets } : null}
    />
  );
}
