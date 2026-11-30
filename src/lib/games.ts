/**
 * Game lobby catalogue.
 *
 * Only games that actually exist as routes belong here. Pack opening is part of the main site
 * navigation (`/packs`), so it is deliberately not a game tile.
 *
 * Adding the next game later: one entry with an `href` pointing at its route + a cover in
 * `public/games/`. Nothing else changes.
 */
export type GameEntry = {
  id: string;
  href: string;
  image: string;
  /** background-position, so a wide banner crop keeps the cover's subject in frame */
  focus: string;
  /** banner accent, used for the play button glow */
  accent: "violet" | "gold" | "cyan";
};

export const games: GameEntry[] = [
  {
    id: "upgrade",
    href: "/games/upgrade",
    image: "/games/upgrade.webp",
    focus: "center 45%",
    accent: "violet",
  },
];
