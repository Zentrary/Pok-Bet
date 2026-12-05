import type { Metadata } from "next";
import { LootboxGame } from "@/components/games/lootbox-game";
import { boxOgImage } from "@/lib/og-images";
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
  const boxTitle = box.name_th?.trim() || box.name;
  const description =
    box.description?.trim() ||
    `เปิดกล่อง ${boxTitle} กล่องละ ${Number(box.price_points).toLocaleString("th-TH")} พอยต์ ลุ้นไอเทมแลกพอยต์คืนทันที`;
  // JPEG card rather than the .webp cover: LINE and Meta both drop WebP previews often
  // enough that a shared box link would unfurl blank (see src/lib/og-images.ts).
  const image = boxOgImage(box.slug, box.image_url);
  return {
    title: boxTitle,
    description,
    alternates: { canonical: `/games/lootbox/${box.slug}` },
    openGraph: {
      type: "website",
      title: `TCGBet | ${boxTitle}`,
      description,
      url: `/games/lootbox/${box.slug}`,
      images: image ? [{ url: image, width: 1200, height: 630, alt: boxTitle }] : undefined,
    },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const box = await getBoxBySlug(slug);
  // The name goes in as a prop so the server HTML already carries the real <h1>; without it
  // the first paint (and any crawler that does not run JS) saw a generic "กล่องสุ่ม".
  return <LootboxGame slug={slug} initialName={box?.name_th?.trim() || box?.name || null} />;
}
