import { supabase } from "@/lib/supabase";
import type { PackPoolCard } from "@/lib/pack-demo";

/** Read the actual, non-excluded pool. This query is public and never changes a wallet or vault. */
export async function fetchPackPool(packId: string): Promise<PackPoolCard[]> {
  const pageSize = 500;
  const cards: PackPoolCard[] = [];

  let offset = 0;
  for (;;) {
    const { data, error, count } = await supabase
      .from("tcg_pack_pool")
      .select("card:tcg_cards!inner(id,name,local_id,rarity,rarity_tier,image_small,image_large,image_status,set_id)", { count: "exact" })
      .eq("pack_id", packId)
      .eq("is_excluded", false)
      .order("card_id")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);

    // The foreign key is many-to-one. Accept an array too, so a changed PostgREST
    // relationship representation cannot silently drop an otherwise readable card.
    const rows = (data ?? []) as unknown as { card: PackPoolCard | PackPoolCard[] | null }[];
    for (const row of rows) {
      const card = Array.isArray(row.card) ? row.card[0] : row.card;
      if (card) cards.push(card);
    }
    offset += rows.length;
    if (!rows.length || (count != null && offset >= count)) break;
    // A server may cap responses below our requested page size or omit the
    // count header. Keep paging until it is empty rather than silently
    // showing only a partial pool.
    if (offset > 100_000) throw new Error("Pack pool exceeds the supported size");
  }

  return cards.sort((a, b) =>
    (a.local_id || a.id).localeCompare(b.local_id || b.id, undefined, { numeric: true, sensitivity: "base" }),
  );
}
