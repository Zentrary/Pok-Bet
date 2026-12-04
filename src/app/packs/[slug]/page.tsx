import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PackDetailView from "@/components/pack-detail-view";
import { getCatalogPacks } from "@/lib/server-data";

/**
 * Pack page.
 *
 * The slug is resolved on the server so an unknown pack answers with a real HTTP 404 — the
 * previous client-only page returned 200 and rendered an in-page "not found" card, which
 * search engines index as a valid page. When the database is unreachable we still render the
 * client page (it retries in the browser) instead of 404-ing a pack that does exist.
 */
export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const packs = await getCatalogPacks();
  const pack = packs?.find((p) => p.slug === slug);
  if (!pack) return { title: "ซองการ์ด" };
  return {
    title: pack.name,
    description: `${pack.name}${pack.series_name ? ` · ${pack.series_name}` : ""} · ${pack.cards_per_pack} ใบ/ซอง`,
    openGraph: { images: [pack.hero_image ?? pack.cover_url ?? "/foil-pack.jpg"] },
  };
}

export default async function PackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const packs = await getCatalogPacks();
  // only 404 when we actually know the catalogue: a fetch failure must not hide a real pack
  if (packs && !packs.some((p) => p.slug === slug)) notFound();
  // A different pack must not reuse another pack's cached pool or demo state.
  return <PackDetailView key={slug} slug={slug} />;
}
