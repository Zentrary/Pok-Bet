/**
 * Loot-box names are bilingual in the database (`name_th` / `name_en`), never translated in the
 * browser — the owner's complaint was that boxes stayed Thai (or English) when the site language
 * changed, because there was nothing to switch to. `name` is kept as the English fallback for old
 * rows and for anything that still reads a single string (share text, admin list).
 */
export type BoxNameFields = {
  name?: string | null;
  name_th?: string | null;
  name_en?: string | null;
};

export function boxName(box: BoxNameFields | null | undefined, th: boolean): string {
  if (!box) return "";
  const thName = box.name_th?.trim();
  const enName = box.name_en?.trim();
  const fallback = box.name?.trim();
  return (th ? thName || fallback : enName || fallback) || "";
}
