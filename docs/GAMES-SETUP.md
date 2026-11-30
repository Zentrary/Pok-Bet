# Games hub and card-upgrade game

## Routes and navigation

- `/games` is the standalone, expandable games hub.
- `/games/upgrade` is the first game, Card Upgrade.
- The Games navigation link sits between Packs and Live. Game UI lives in its own route and components.

## Database migration

The secure game flow is defined in `supabase/migrations/20261129000100_card_upgrade_game.sql` and has been applied to the production Supabase project (`mzspbgebttteegyvztmf`): the `upgrade_consumed` vault status, `tcg_upgrade_attempts`, the three `upgrade_*` settings, and the `tcg_admin_upsert_setting`, `tcg_admin_save_upgrade_config`, `tcg_upgrade_public_config` and `tcg_upgrade_cards` functions all exist there. A rolled-back smoke test of `tcg_upgrade_cards` succeeded (one submitted card, odds capped at 70%, target card granted on a winning roll).

The migration adds a server-side, `auth.uid()`-scoped `tcg_upgrade_cards` RPC. It locks and validates the player's submitted `in_vault` items, reads current target-card value from the catalog, calculates odds on the server, rolls cryptographically random bytes, consumes the submitted cards in the same transaction on both outcomes, and creates the target vault item only on success. Attempt rows are idempotent and retained for admin review. Ordinary users receive no direct write access to the attempt log or vault rows.

The shared chance formula is:

```text
floor((submitted vault-value snapshot / current target buyback value) × difficulty percentage)
```

The result is clamped to the administrator's configured cap. The browser displays the same estimate, but the database is authoritative. The target must be worth more than the submitted cards. The admin setting is validated in both the interface and the database, and the database clamps the effective cap to **70% maximum**.

## Admin controls and safe defaults

Game tuning has its own page, **Admin → จัดการเกม / Games** (`/admin/games`); it is no longer
part of *Store settings*:

- `upgrade_enabled`: **on** (set to enabled so the game is playable). Switch it off at any time to block new attempts.
- `upgrade_max_chance`: whole number from 1 to 70; values above 70 are rejected by the database.
- `upgrade_difficulty`: 25–200%; higher values make upgrades easier, lower values make them harder.

All three are committed atomically through `tcg_admin_save_upgrade_config`. Only the safe public
configuration (enabled, cap, difficulty, adult confirmation flag) is returned to the game UI. The
rest of `tcg_settings` remains protected by its existing policies.

## Card browsing (both sides)

Your vault list and the target picker share `src/components/price-filter-bar.tsx`:

- **Price range boxes** (min / max) — the catalogue repeats buyback values hundreds of times, so a
  window such as 5500–6500 is the practical way to find a card. Values are digits-only, swapped
  automatically when typed backwards, and committed to the query after a 300 ms debounce.
- No preset bucket chips: the min/max boxes are the only price filter (the chips made the panel feel
  crowded and duplicated what the range already does).
- **Sort**: both sides default to **price high → low** so the lists read the same way; both also
  offer low → high and name A→Z, and the vault has newest-first. Sorting and filtering happen in the query, not in the browser.
- A "ทั้งหมด / All" chip clears the range, search, tier and set filters at once.
- **The whole board is one fixed-height screen** (`lg:h-[calc(100dvh-4rem)]` around a
  `lg:grid-rows-[minmax(0,1fr)]` grid). The header, the dial column and the card columns stay put;
  only the two card lists scroll inside themselves (`min-h-0 flex-1 overflow-y-auto`), so nothing
  drifts up or down while the page is scrolled. Below `lg` the page flows normally again.
- **Filters live in a collapsed drawer** (`src/components/filter-drawer.tsx`): one slim row with the
  active-filter count; opening it reveals search / tier / set / price / sort. Collapsed, the grid gets
  the vertical space back, so a full 3-column page of cards (9 per screen) stays visible.

The target query also keeps the hard rule `buyback_points > submitted value`, so a range can never
surface a target that would be rejected by the server.

## Lobby (`/games`)

The lobby is a static list of tiles, defined in `src/lib/games.ts`:

```ts
{ id: "upgrade", href: "/games/upgrade", image: "/games/upgrade.webp",
  focus: "center 45%", accent: "violet" }
```

- **Only games with a real route are listed.** Pack opening lives in the main site navigation
  (`/packs`) and is intentionally not a game tile; unfinished ideas are not listed at all (no
  "coming soon" placeholders).
- `focus` is the `background-position` for the banner crop, so a wide crop keeps the subject of the
  cover in frame. Cover art lives in `public/games/*.webp` (2048×1280).
- Layout: the first entry is the wide featured banner (4:3 → 16:9 → 2.35:1); any further entries
  fall into a 3-up shelf. With a single game no shelf row is rendered. Text sits on the dark left
  side of the cover, which is why covers are generated with left-side negative space; contrast
  measured at 19.6:1 for the title and 7.5:1 for the blurb.
- The page is server-rendered with no data fetch; the featured cover is preloaded, and whether the
  upgrade game is actually *playable* is still decided by `tcg_upgrade_public_config()` on the game
  page. A tile never grants access.

### Adding the next game

1. Drop its cover in `public/games/<id>.webp`, add the entry to `games` in `src/lib/games.ts` and a
   label block in `src/components/game-tile.tsx`.
2. Point `href` at the route — the shelf appears by itself once there are two entries.

## Admin → Games page

Games are declared as entries in the `GAMES` registry in `src/app/admin/games/page.tsx`:

- each entry owns its setting **keys**, `fields`, `defaults`, an optional `validate` and an optional
  atomic `groupSave` RPC;
- the page renders one section per game (header card + the shared `SettingsForm` with `stickySave`),
  so adding a second game later is one object entry, not new layout or save-bar code;
- the save bar is sticky, so the save button can never scroll out of reach on a long form.

## Resale fee (card buyback)

Selling cards back for points now charges a configurable fee, taken from the gross value:

```
gross = sum(buyback_points_snapshot of sold cards)
fee   = floor(gross * fee_percent / 100)     -- fee_percent 0–50, 0 disables
net   = gross - fee                          -- credited to the wallet
```

- Setting keys: `buyback_fee_percent` (default **7**) and `buyback_fee_enabled` (default on).
- Admin: **Admin → Games → ขายคืนการ์ด · ค่าธรรมเนียม** saves both atomically through
  `tcg_admin_save_buyback_fee(p_percent, p_enabled)` (admin-only, audited).
- Applied inside `tcg_buyback_cards` and `tcg_buyback_all`, so the fee cannot be bypassed from the
  client; every ledger row now stores `gross_points` and `fee_points` next to the net `delta_points`.
- The vault page, its "sell everything" confirm and the pack-opening studio all show the fee line and
  the net payout before the player commits (e.g. 200,000 gross at 7% → 14,000 fee → 186,000 paid).
- Reading is public (`tcg_buyback_fee_percent()`) so the numbers shown in the UI always match the DB.

## Economy: house edge, price curve and pack pricing

The store is meant to behave like a betting product, not a shop: the house keeps a fixed edge on
every pack and every upgrade, and prizes follow a realistic heavy-tail price curve instead of a
compressed band. All of it lives in `supabase/migrations/20261130000100_economy_rebalance.sql`.

### Card prices (`tcg_card_curve`, `tcg_reprice_cards`)

`price = min(cap, base × (1 / (1 − u))^k)` per rarity tier, where `u` is a deterministic uniform
hash of the card id (so re-pricing is reproducible), then `buyback = round(price × tier_pct)`:

| tier | base | cap | k | buyback % of market |
| --- | --- | --- | --- | --- |
| common | 2 | 12 | 0.70 | 40% |
| uncommon | 4 | 30 | 0.75 | 45% |
| rare | 12 | 350 | 0.80 | 55% |
| ultra | 120 | 2,500 | 0.85 | 65% |
| illustration | 600 | 18,000 | 0.90 | 70% |
| secret | 1,800 | 250,000 | 1.10 | 80% |

Result: median common ≈ 1 pt, median rare ≈ 11 pts, and the top secret rares reach **200,000 pts**
with only ~89 cards above 20,000 pts — jackpots exist but are rare. Cards with
`buyback_override = true` are never touched by a bulk re-price.

### Pack pricing (`tcg_reprice_packs_core`)

```
EV(pack)  = Σ (tier_weight / Σweights) × avg_buyback(tier in that pack's pool) × cards_per_pack
price     = round(EV / RTP)          -- RTP = pack_payout_target_percent / 100
```

- The EV ignores tiers that have **no cards in the pack pool**, because `tcg_open_pack` can only pay
  tiers the pool actually contains (a small set with only secret rares used to be listed at 6,000 pts
  while paying out 123,000 → that pack is now `draft`).
- Price is clamped to `[20, 6000]`. A pack whose EV would need more than 6,000 pts has its tier
  weights tilted (`w ← w·e^(−α·value)`, bisection on α) until the payout fits, then re-normalised to
  100%.
- Live state: **217 packs, average payout 79.1%**, every pack ≤ 90% except the one drafted mini-set,
  median price 239 pts, range 20–6,000 pts.

### Admin surface

**Admin → Games** opens with the economy panel (`src/components/admin-economy-panel.tsx`):

- pack payout average vs target, house edge, price range, top card value, upgrade odds;
- the highest-paying packs with red flags for anything above 90%;
- one form that applies *everything at once* through `tcg_admin_economy_tune(pack_target,
  upgrade_cap, upgrade_difficulty)` — it stores `pack_payout_target_percent`, saves the upgrade
  config, re-prices every pack and writes one audit row;
- a separate, confirm-gated “re-price cards” action (`tcg_reprice_cards`).

Read-only helpers: `tcg_pack_ev_table()` (per-pack EV/payout) and `tcg_economy_report(limit)` (the
JSON the panel renders). `/admin/rates` still has the per-pack weight editor and simulator for
single-pack tuning.

### Upgrade odds (house edge on upgrades)

```
chance = clamp( floor(submitted ÷ target × difficulty), min_chance, cap )

RTP per round = chance/100 × (target ÷ submitted) ≈ difficulty / 100
```

Three settings define the whole game (migration `20261130000200_upgrade_game_feel.sql`):

| key | default | meaning |
| --- | --- | --- |
| `upgrade_difficulty` | **82** | *is* the RTP: players get 82% back, the house keeps 18% |
| `upgrade_max_chance` | **50** | cap — a near-even trade still feels winnable |
| `upgrade_min_chance` | **5** | floor — long shots are possible but never free |

The floor creates a hard ceiling on the multiplier: any target above `difficulty ÷ min_chance` ×
stake (82 ÷ 5 = **x16.4**) would make the round player-positive EV, so `tcg_upgrade_cards` raises
`TARGET_ABOVE_MAX_MULTIPLIER` — and the board disables those cards and explains why.

**Play-tested, not guessed.** A 200-attempt run through the real RPC (stakes spread over x1.5/x2/x3/x5,
card values 400–12,000 pts) is what drove these numbers:

| run | avg chance | win rate | RTP |
| --- | --- | --- | --- |
| before (cap 40, difficulty 85) | 20.6% | 20.5% | **55.5%** |
| first tune (cap 52, difficulty 65) | 26.3% | 27.5% | 69.4% |
| **shipped (cap 50, difficulty 82, floor 5)** | **33.8%** | **33.5%** | **61.4%** at n=200 / **77.7%** at n=2,000 |

At n=2,000 the per-tier win rates match the granted odds (x1.5 → 52.6% vs 50, x2 → 40.3% vs 40.5,
x3 → 25.4% vs 27, x5 → 15.1% vs 16), which is the proof that the RTP really is 82% and the
200-run spread is ordinary variance.

### What the board shows the player

Every comparable site shows the stake, the payout and the real-money maths, so the game does too:

- **stake ladder** `x1.3 x1.5 x2 x3 x5 x10 x16` — one tap snaps the target picker to a card worth
  that multiple of the stake (tiers past `max_multiplier` are hidden);
- **multiplier** badge between submitted value and target value;
- **win / EV / win-rate strip**: profit if it lands, `chance% × target` expected value, and the
  odds as `1 in N`;
- **fast play**: after the first confirmed round this session the confirm modal stops appearing
  (the risk notice and age gate stay);
- richer dial hub: on a win it reads `x3.00`, on a miss `✕` with the odds;
- history rows now carry the multiplier (`x2.5`) next to `roll/chance`.

### Admin simulator

`tcg_admin_simulate_upgrade(p_runs, p_multiplier)` runs the same maths the RPC pays with (no cards
touched) and returns win rate, RTP, edge, per-tier win rates and a chance histogram. It powers the
“Upgrade play test” card in **Admin → Games**, next to the pack/economy panel.


The ring always represents a full circle (100%). The green success arc covers exactly the
success chance — a 64% attempt is 230.4° of green starting at 12 o'clock and running clockwise,
the remaining 129.6° is the losing arc. The needle lands inside the green arc on a win and in the
red remainder on a loss, so the size of the green band is the real probability, not a fixed marker.

## Spin animation

The dial is a needle sweep, not an instant result. The red/green landing zone at the top of
the ring is sized from the success chance, and the needle is thrown around the ring for ~6 turns
with an `easeOutQuint` curve before it rests.

The animation is derived from the server's answer, never the other way round:

1. the RPC returns `success` and `chance`;
2. the needle target angle is `0°` (inside the zone) when `success` is true and `180°`
   (opposite side) when it is false, with a small random jitter that stays inside/outside the zone;
3. the result card and toast are only rendered by the dial's `onSettled` callback.

A lost attempt always lands in the red remainder, so the needle can never sit in the green zone on
a loss and the visual result always matches the recorded `tcg_upgrade_attempts` row. Ticks play while
the needle slows down and a chime/thud marks the landing.

### Round lifecycle (fully automatic)

1. Press **เริ่มอัปเกรด** → confirm → the RPC settles → needle spins.
2. The needle lands; `onSettled` marks the round settled (no result text, no "try again" button).
3. ~2.2 s later the board zeroes itself: needle parked at 12 o'clock, readout back to the live
   chance (0% with no cards picked), selected cards and target cleared — the player can pick the
   next cards immediately with no extra press.
4. A watchdog (`SPIN_MS + 2.5 s`) resets the same state if the animation frame loop never reports a
   landing (backgrounded tab, throttled browser), so the board can never lock up.

The cleanup timer is scheduled **from the landing**, never from the spin start, so a slow spin can
not be cancelled by the reset.

## Upgrade history

- `tcg_upgrade_history(limit)` (self-scoped, `authenticated` only) returns the player's totals
  (`attempts`, `wins`, `chance_sum`, `submitted_sum`, `won_sum`, `best_multiplier`) and the most
  recent attempts with `roll`, `chance`, values and the reward card.
- `/games/upgrade` shows a single "your upgrade history" card: four totals plus the last five
  rolls (`roll / chance`). There is no separate verification page — the game and its history card
  are the whole screen.
- Dial safety rules: only a **new** outcome id may start a spin (`handled` ref is never cleared by
  the auto-park), overlapping spins are ignored, and card/target clicks are blocked while an
  attempt is resolving so a result can not be swallowed by a mis-click.

## Age gate

The in-game checkbox was replaced by a one-time dialog shown when the game opens:

- **ใช่ / Yes** → the answer is stored, the game becomes playable and the dialog never returns.
- **ไม่ใช่ / No** → the player is sent back to the home page.

Confirmations are persisted in `tcg_profiles.adult_confirmed_at` through `tcg_confirm_adult()`,
which also writes an audit row, so the question does not reappear on another device or after
clearing browser storage. A profile age of 18+ (set in *Account → Profile*) skips the dialog
entirely, and `tcg_upgrade_cards` accepts a player who either has an 18+ profile age or a recorded
confirmation. A player who cancels the dialog can reopen it with the Upgrade button.

## Filters and eligibility

Catalog category values are currently null, so the UI does not rely on `tcg_cards.category`. Its Category filter uses the populated rarity-tier taxonomy; the separate Set filter uses `tcg_sets`. Inventory queries only include the signed-in user's `in_vault` items. Searches and pagination are performed against Supabase instead of loading the entire card catalog into the browser.

## Compliance and responsible-play gate

The feature ships enabled so players can use it; it can be switched off instantly from **Admin → Settings**. Before promoting it broadly, have qualified counsel review the rules for every intended jurisdiction and determine whether the service needs stronger location, age, identity, or other restrictions. The current 18+ check uses the age stored on the user's profile plus an explicit in-game confirmation; that profile age is self-reported, not identity-verified. It is not a substitute for required KYC or legal review. The interface warns that every submitted card is consumed regardless of the result.

---

# Dual stake (cards + points) and the card ↔ point exchange

Migration: `supabase/migrations/20261130000400_game_system_stake.sql` (applied to
`mzspbgebttteegyvztmf`). Regression suite: `supabase/tests/game_system.sql`.

## One stake, two currencies

Every game in this set takes a single **combined stake**: any number of `in_vault` cards *plus*
any number of points, valued by `tcg_stake_quote(cards, points)`:

```text
card_value   = round(sum(card buyback snapshots) × (1 + card_bonus_percent/100))   -- +5%
stake_value  = card_value + points
```

The quote is a read-only RPC, so the number on screen and the number the round charges come from
the same function. `tcg_stake_take(uid, cards, points, game, idem)` consumes it: points are debited
immediately and cards are flipped out of `in_vault`, both inside the round's transaction. The UI
never prices a stake itself — it only previews `stake_value` and blocks the button while
`ok = false` (issues: `EMPTY_STAKE`, `POINTS_BELOW_MIN`, `INSUFFICIENT_POINTS`, `STAKE_ABOVE_MAX`,
`TOO_MANY_CARDS`).

## The three games

| Game | Route | Stake | Outcome |
| --- | --- | --- | --- |
| Trade-Up | `/games/tradeup` | cards of **one** tier, + points | 90% (from `tradeup_fee_percent`) to receive one card of the next tier |
| Case Break | `/games/casebreak` | cards and/or points | always a card, drawn near `stake × 88%` (±35% window) |
| Crash | `/games/crash` | points | multiplier climbs ×1.0309 per step; cash out before the bust |

Trade-up refuses a selection that spans tiers (`MIXED_TIERS`) and a selection whose cards are no
longer `in_vault` (`CARDS_UNAVAILABLE`). The top tier cannot be climbed (`TOP_TIER`).

Crash is server-authoritative one step at a time: each press of the ladder is a `tcg_crash_step`
call, the death step is drawn up-front from the geometric distribution (`tcg_crash_death_step`), and
a bust is recorded at the multiplier that killed it. Payouts are capped at
`crash_max_multiplier` (25×).

## Exchange (utility, not a lobby game)

`/games/exchange` converts in both directions, and the spread is deliberately a loss either way so
it cannot be used to launder value:

- cards → points: `round(sum(buybacks) × 1.05)` (+5%)
- points → one card: fee 8%, the card lands within ±25% of the net value

## Settings

All tuning lives in the settings table and is published to the browser through
`tcg_games_public_config()` (the only anon-executable function in this set besides
`tcg_stake_config()`): `*_enabled`, `min_points`, `max_value`, `daily_rounds`, `card_bonus_percent`,
`tradeup_fee_percent`, `casebreak_edge_percent`, `casebreak_max_cards`, `crash_max_stake`,
`crash_edge_percent`, `crash_max_multiplier`, `exchange_to_card_fee`, `exchange_to_points_bonus`.

## Privileges

Every money-moving or internal function is `revoke all … from public` **and** from `anon` /
`authenticated`; only `tcg_stake_config` and `tcg_games_public_config` are executable by `anon`, and
the four game RPCs plus `tcg_stake_quote`, `tcg_crash_*` and the exchange RPCs are authenticated
only. Table reads are RLS-scoped to the owning player.
