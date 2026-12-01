# Round 46 — New game: Card Mines (กับระเบิดการ์ด)

Built to the owner-approved design in `docs/DESIGN-CARD-MINES.md` (game picked from six
concepts, points-only stake). **The game is live in the database and UI but switched OFF**
(`mines_enabled = 0`) until the owner enables it.

## What was built

**Server — migration `20261130001000_card_mines.sql` (applied to prod):**
- Settings seeded: `mines_enabled=0`, `mines_edge_percent=3`, `mines_max_stake=10000`,
  `mines_max_multiplier=250`; exposed to all boards via `tcg_stake_config()` with the usual
  server-side clamps.
- `tcg_game_rounds` game check extended with `'mines'` (daily-limit guard and history work
  unchanged).
- `tcg_mines_rounds`: stateful round table. **Mine positions are committed at start in a
  column the player role cannot read** — all table grants revoked, only 13 safe columns
  re-granted to `authenticated` (the Crash death_step lesson, applied from birth). RLS
  own-round reads on top.
- RPCs (SECURITY DEFINER, same guard/idempotency/row-lock patterns as Crash):
  `tcg_mines_start` (abandons a previous live round — refunds it if nothing was picked,
  forfeits it otherwise), `tcg_mines_pick` (validates tile, bust reveals all positions,
  full clear auto-cashes), `tcg_mines_cashout` (0 picks = free cancel with full refund).
- Multiplier = `(1 − edge) × C(20,k) / C(20−M,k)`, rounded to 4 dp, capped at
  `mines_max_multiplier`; payout `floor(stake × multiplier)` — identical semantics to Crash.

**Client:**
- `src/components/mines-game.tsx` + `/games/mines`: 5×4 tile board (safe picks show gems
  with pick order, the hit mine and all mines reveal at settle), stake panel with
  +/−/clear quick buttons and MAX, mine-count presets 1/3/5/10 + 1–15 slider, live
  multiplier / next-tile multiplier / cash-out value, no confirm dialogs, result boards
  auto-reset after 3.5 s (same rhythm as Trade-Up/Crash), recent-rounds history.
- **Resume:** an unfinished round is read back from the rounds table after a refresh and
  play continues with the same picks — the state is fully server-side.
- Hub tile added (`src/lib/games.ts`, label in `game-tile.tsx`, generated cover
  `public/games/mines.png`); `StakeConfig` + clamps + history type extended with mines.

## Verification (all on production)

- Happy path with a temp user (deleted afterwards): start 100 pts / 3 mines → multipliers
  1.1412 → 1.3551 → 1.6262, cash-out paid exactly `floor(100 × 1.6262) = 162`, balance
  reconciled to the point.
- Bust path: hit tile was inside the committed positions; payout 0; positions revealed
  only after the bust; later picks on the settled round return state harmlessly.
- Duplicate pick rejected: `22023 TILE_ALREADY_PICKED`. Cancel at 0 picks: full 500-pt
  refund, status `cancelled`, no ledger round written.
- **Leak test:** as the `authenticated` role, safe columns read fine while
  `select mine_positions` returns `42501 permission denied`.
- **RTP simulation** of the exact formula (incl. cap + floor, 200k rounds per strategy):
  96.8–97.3% for every normal strategy at edge 3% (target 97%). The deliberate exception
  is chasing a full clear at low mine counts, where the ×250 cap truncates the fair
  ×1,105 (3 mines) — EV ≈ 24.5% for that one line; the board always displays the capped
  multiplier, so nothing is over-promised. Raise `mines_max_multiplier` to soften it.
- `eslint src` 0 errors, `npm run build` passes, `/games/mines` and `/games` return
  HTTP 200 with the new tile present.

## How the owner turns it on

Run in the Supabase SQL editor (or ask in chat):
```sql
update public.tcg_settings set value = '"1"'::jsonb where key = 'mines_enabled';
```
Optional tuning (same table): `mines_edge_percent` (RTP = 100 − edge),
`mines_max_stake`, `mines_max_multiplier`.

## Notes

- One apply failure along the way: `to_jsonb('0')` (unknown-typed literal into a
  polymorphic function) rejected the first migration attempt; it rolled back cleanly and
  the fix (`'"0"'::jsonb`) is what's in the migration file.
- Not done: signed-in browser playtest (sandbox cannot reach Supabase) — the RPC-level
  playtest above covers the money paths; a visual pass on the deployed preview is still
  worthwhile before enabling.
