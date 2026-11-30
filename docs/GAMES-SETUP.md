# Games hub and card-upgrade game

## Routes and navigation

- `/games` is the standalone, expandable games hub.
- `/games/upgrade` is the first game, Card Upgrade.
- The Games navigation link sits between Packs and Live. Game UI lives in its own route and components.

## Database migration

The secure game flow is defined in `supabase/migrations/20261129000100_card_upgrade_game.sql`. It must be reviewed and applied to the intended Supabase environment before the game can run. This change does not apply the migration to the connected production database.

The migration adds a server-side, `auth.uid()`-scoped `tcg_upgrade_cards` RPC. It locks and validates the player's submitted `in_vault` items, reads current target-card value from the catalog, calculates odds on the server, rolls cryptographically random bytes, consumes the submitted cards in the same transaction on both outcomes, and creates the target vault item only on success. Attempt rows are idempotent and retained for admin review. Ordinary users receive no direct write access to the attempt log or vault rows.

The shared chance formula is:

```text
floor((submitted vault-value snapshot / current target buyback value) × difficulty percentage)
```

The result is clamped to the administrator's configured cap. The browser displays the same estimate, but the database is authoritative. The target must be worth more than the submitted cards. The admin setting is validated in both the interface and the database, and the database clamps the effective cap to **70% maximum**.

## Admin controls and safe defaults

After applying the migration, open **Admin → Settings**:

- `upgrade_enabled`: **off by default**. Leave off until the applicable legal and operational review is complete.
- `upgrade_max_chance`: whole number from 1 to 70; values above 70 are rejected by the database.
- `upgrade_difficulty`: 25–200%; higher values make upgrades easier, lower values make them harder.

Only the safe public configuration (enabled, cap, difficulty) is returned to the game UI. The rest of `tcg_settings` remains protected by its existing policies.

## Filters and eligibility

Catalog category values are currently null, so the UI does not rely on `tcg_cards.category`. Its Category filter uses the populated rarity-tier taxonomy; the separate Set filter uses `tcg_sets`. Inventory queries only include the signed-in user's `in_vault` items. Searches and pagination are performed against Supabase instead of loading the entire card catalog into the browser.

## Compliance and responsible-play gate

The feature starts disabled. Before enabling it, have qualified counsel review the rules for every intended jurisdiction and determine whether the service needs stronger location, age, identity, or other restrictions. The current 18+ check uses the age stored on the user's profile plus an explicit in-game confirmation; that profile age is self-reported, not identity-verified. It is not a substitute for required KYC or legal review. The interface warns that every submitted card is consumed regardless of the result.
