# Round 41 — Game fairness & integrity fixes

**Branch:** `arena/0d32809c-pokbet` · **DB:** Supabase `mzspbgebttteegyvztmf` (applied + verified live)
**Scope approved by owner:** audit items 1–3 + play-test every game and fix gameplay friction.

Every change below was reproduced against the live database, fixed, then re-tested with real RPC
rounds on a throwaway account that was deleted afterwards (all related rows cascade-removed).

---

## Item 1 — CRITICAL: Crash `death_step` leak (closed)

**Found:** `tcg_crash_rounds` carried `ALL` grants for `authenticated` (the project's
`ALTER DEFAULT PRIVILEGES` hands every new table to anon/authenticated), and the `own crash read`
RLS policy exposes a player's own row. `death_step` — the pre-committed bust step — was readable
through the Supabase client, so a player could read it and cash out one step early every round.

**Fix:** revoked the table grant, then granted `SELECT` on every column **except** `death_step`.
Took the unused `INSERT/UPDATE/DELETE/TRUNCATE` grants on `tcg_game_rounds` back too (written only
by SECURITY DEFINER RPCs).

**Verified:** `has_column_privilege('authenticated', …, 'death_step', 'SELECT') = false`; a real
`SET ROLE authenticated` read attempt returns `permission denied for table tcg_crash_rounds`.
Other columns (e.g. `survives_to`) remain readable; the game RPCs (owner postgres) are unaffected.

## Item 2 — Trade-Up odds source (fixed)

**Found:** server read `tradeup_chance_percent` (a key never written) → always 90, while the UI
shows `100 − tradeup_fee_percent`. They agreed only by coincidence; an admin fee change would make
the UI lie.

**Fix:** server now derives the chance from the **same** key and the **same** 5..92 clamp as the UI.
`fee=10 → 90`, identical to before. No economy change at the default.

## Item 3 — Trade-Up overpay guard (fixed) + RTP measured

**Found (real prod round):** stake **10,015** (14 common cards + 10,000 points) → payout **7**.
The reward tier is locked to the cards' tier, but points could inflate the stake far beyond
anything that tier holds, so the draw returns a near-worthless card — a ~99.9% loss with no warning.

**Fix:** the server refuses a round whose stake exceeds the best card the target tier can return
(`STAKE_ABOVE_TIER`), **before** consuming any cards/points. The board now shows the per-tier
ceiling (`tradeup_tier_caps` from `tcg_games_public_config`), warns, and disables play over it.

**Measured RTP (read-only simulation on the live catalog):**
| Game | Advertised | Measured | Verdict |
|---|---|---|---|
| Trade-Up (normal 5-card) | ~90% | 89–90% across all tiers | fair |
| Case Break | 88% | 80% @stake 10, ~88% @50–20k | fair |
| Exchange points→card | 92% (8% fee) | ~92% | fair |
| Crash | EV = stake/step | ladder + cash-out verified | fair (after item 1) |
| Upgrade | 82% (difficulty) | chance formula + roll verified | fair |

## Play-test (real RPC rounds, throwaway account)

- **Trade-Up:** 5 commons → win, payout ≈ stake, chance 90 ✓ · overpay attempt → `STAKE_ABOVE_TIER`,
  no cards/points consumed ✓
- **Case Break:** 10 cards + 100 pts (stake 114) → payout 100, RTP 88 ✓
- **Crash:** start 500 → 6 steps (×1.03→×1.20) → cash-out ×1.2005 pays 600 ✓ · `death_step` hidden ✓
- **Exchange:** 500 pts → net 460 → card 471 ✓
- **Upgrade:** 78 → 420 (×5.38), chance 15%, roll 86 → loss ✓

## Gameplay friction fixed (UI)

- **Case Break:** one-click "take N cheapest" across tiers (`allowMixed`) — filling a 50-card pile
  no longer needs 50 taps.
- **Stake builder:** the points input now clears when a round resets the stake (it used to keep
  showing the old top-up while the real stake was 0).
- **Exchange:** corrected the "±50%" copy to the real 0.5×–2× draw window.

## Files
- `supabase/migrations/20261130000500_game_fairness_fixes.sql` (new, applied live)
- `src/components/{stake-builder,tradeup-game,casebreak-game,exchange-game}.tsx`
- `src/lib/use-game-config.ts`

**Checks:** `eslint` clean · `next build` passes (all game routes prerender).

## 📌 Suggestions (not doing yet)
- Item 4: sweep `ALTER DEFAULT PRIVILEGES` so new tables stop auto-granting to anon/authenticated
  (root cause of item 1).
- Item 5: audit `tcg_open_pack` from the live DB (source not in repo).
- Crash: a "resume your live round" banner instead of silently forfeiting an abandoned round.
- Crash: enforce the daily cap on step/cash-out, not only on start.
- Vault picker: "load more" beyond the first 60 cards.