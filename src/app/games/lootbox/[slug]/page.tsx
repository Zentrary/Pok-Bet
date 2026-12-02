import type { Metadata } from "next";
import { LootboxGame } from "@/components/lootbox-game";
import { getBoxBySlug } from "@/lib/server-data";

export const revalidate = 60;

/**
 * The box is resolved on the server so the tab, the search snippet and the link preview carry
 * the box's own name and price instead of a generic "Loot box" — the client page then keeps
 * `document.title` in sync while the player switches language.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const box = await getBoxBySlug(slug);
  if (!box) return { title: "กล่องสุ่ม" };
  const description =
    box.description?.trim() ||
    `เปิดกล่อง ${box.name} กล่องละ ${Number(box.price_points).toLocaleString("th-TH")} พอยต์ ลุ้นไอเทมแลกพอยต์คืนทันที`;
  return {
    title: box.name,
    description,
    alternates: { canonical: `/games/lootbox/${box.slug}` },
    openGraph: {
      title: `TCGBet | ${box.name}`,
      description,
      url: `/games/lootbox/${box.slug}`,
      images: box.image_url ? [box.image_url] : undefined,
    },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <LootboxGame slug={slug} />;
}
