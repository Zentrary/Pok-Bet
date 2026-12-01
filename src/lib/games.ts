/**
 * Game lobby catalogue.
 *
 * Only games that actually exist as routes belong here. Pack opening is part of the main site
 * navigation (`/packs`), so it is deliberately not a game tile.
 *
 * Adding the next game later: one entry with an `href` pointing at its route + a cover in
 * `public/games/`. Nothing else changes — the first entry is the wide banner, the rest fill the
 * shelf, and the labels live next to the tile component.
 */
export type GameEntry = {
  id: string;
  href: string;
  image: string;
  /** background-position, so a wide banner crop keeps the cover's subject in frame */
  focus: string;
  /** banner accent, used for the play button glow and the status dot */
  accent: "violet" | "gold" | "cyan" | "pink";
};

export const games: GameEntry[] = [
  {
    id: "upgrade",
    href: "/games/upgrade",
    image: "/games/upgrade.webp",
    focus: "center 45%",
    accent: "violet",
  },
  {
    id: "tradeup",
    href: "/games/tradeup",
    image: "/games/tradeup.webp",
    focus: "center 52%",
    accent: "gold",
  },
  {
    id: "casebreak",
    href: "/games/casebreak",
    image: "/games/casebreak.webp",
    focus: "center 50%",
    accent: "cyan",
  },
  {
    id: "crash",
    href: "/games/crash",
    image: "/games/crash.webp",
    focus: "center 55%",
    accent: "cyan",
  },
  {
    id: "mines",
    href: "/games/mines",
    image: "/games/mines.png",
    focus: "center 50%",
    accent: "pink",
  },
  {
    id: "exchange",
    href: "/games/exchange",
    image: "/games/exchange.webp",
    focus: "center 50%",
    accent: "pink",
  },
];
