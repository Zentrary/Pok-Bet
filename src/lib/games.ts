/**
 * Game lobby catalogue.
 *
 * The lobby is a static page on purpose: it lists what exists (and what is being built) so the
 * tile grid can render on the server with no authenticated round-trip. Availability of the one
 * live game still comes from `tcg_upgrade_public_config()` inside the game itself — a tile here
 * says "there is a game", never "you are allowed to play it".
 *
 * `status`:
 *   "live"      → playable now, links to `href`
 *   "dev"       → in production, no route yet (tile is not a link)
 *   "concept"   → early design, no route yet
 */
export type GameStatus = "live" | "dev" | "concept";

export type GameEntry = {
  id: string;
  href?: string;
  image: string;
  status: GameStatus;
  /** banner accent, used for the glow / status dot; keep to the site palette */
  accent: "violet" | "gold" | "cyan";
  /** background-position, so a wide banner crop keeps each cover's subject in frame */
  focus: string;
  /** card order in the grid */
  order: number;
};

export const games: GameEntry[] = [
  {
    id: "upgrade",
    href: "/games/upgrade",
    image: "/games/upgrade.webp",
    focus: "center 45%",
    status: "live",
    accent: "violet",
    order: 1,
  },
  {
    id: "packs",
    href: "/packs",
    image: "/games/packs.webp",
    focus: "center 62%",
    status: "live",
    accent: "gold",
    order: 2,
  },
  {
    id: "arena",
    image: "/games/arena.webp",
    focus: "center 58%",
    status: "dev",
    accent: "cyan",
    order: 3,
  },
  {
    id: "atlas",
    image: "/games/atlas.webp",
    focus: "center 50%",
    status: "concept",
    accent: "gold",
    order: 4,
  },
];
