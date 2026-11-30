# Round 42 — Security root cause, pack RNG, crash resume, vault paging

**Branch:** `arena/0d32809c-pokbet` · **DB:** Supabase `mzspbgebttteegyvztmf` (applied + verified live)
**Scope:** owner-approved suggestions 1–5 from Round 41.

> ⚠️ **Shared project:** this Supabase project also hosts another app (legacy `orders`, `payments`,
> `members`, `queues`, …). All existing-object changes here are scoped to `tcg_*` only. The
> default-privileges change affects **future** objects in schema `public` only — existing objects of
> both apps keep their grants, so nothing breaks today.

---

## Suggestion 1 — Root cause: auto-grants (fixed, scoped)

**Found:** `ALTER DEFAULT PRIVILEGES` in schema `public` granted **full** rights
(`arwdDxtm`) on every new table, and `EXECUTE` on every new function, to `anon` + `authenticated`
(for both `postgres` and `supabase_admin` owners). This is what handed players `death_step` in
Round 41. Also confirmed `authenticated` still held **TRUNCATE** on `tcg_wallets` — and TRUNCATE is
**not** covered by RLS, so that was a real table-wipe risk, not just latent.

**Fix (applied):**
- Revoked the default table/function/sequence grants to `anon, authenticated, PUBLIC` **for role
  `postgres`** (the connector runs as `postgres`, non-superuser, so it can only change its own).
  Verified: new-table defaults are now `{postgres, service_role}` only.
- Swept **existing `tcg_*` tables**: revoked every write grant that no RLS policy authorizes
  (anon: all writes; authenticated: INSERT/UPDATE/DELETE without a matching policy, and TRUNCATE
  everywhere). SELECT grants left intact. Behaviour-neutral (RLS already blocked these) but removes
  the latent/TRUNCATE risk.

**Verified:** `tcg_wallets` TRUNCATE/INSERT for authenticated → false; `tcg_ledger` INSERT → false;
storefront reads preserved (`tcg_cards` SELECT anon → true); legit writes preserved
(`tcg_cards`/`tcg_addresses` INSERT, `tcg_profiles`/`tcg_notifications` UPDATE, `tcg_error_logs`
INSERT → true).

**Owner action needed (dashboard, superuser):** the `supabase_admin` default privileges cannot be
changed by the connector. Run the three commented statements in
`supabase/migrations/20261130000600_security_root_cause.sql` from the Supabase SQL editor to finish
the root-cause fix for objects created as `supabase_admin`.

## Suggestion 2 — Pack opening audit + crypto RNG (fixed)

**Audit of `tcg_open_pack` (read from live DB):** structure is sound — idempotency table, wallet
`FOR UPDATE` + balance check, daily limit, stock checks, pity system, crypto `gen_random_bytes(16)`
seed, server-authoritative pulls (client passes only pack/quantity/idem). No pre-commit leak (the
whole open is atomic, unlike crash).

**Found:** `tcg_pick_tier` / `tcg_pick_card` used `random()` (predictable PRNG) while every game uses
cryptographic bytes. (`weight_multiplier` is 1 for all 23,912 cards, so the card pick is already
uniform — no distribution bias in practice.)

**Fix:** both helpers now draw from `tcg_rand_int` (crypto). **Distribution unchanged** (weighted
tier roll, uniform card pick) → RTP/economy identical; only predictability removed.

**Verified:** re-opened a real pack on a throwaway account → 10 pulls, 10 vault items, 1 ledger row,
balance debited correctly; `authenticated` can still execute `tcg_open_pack`. Account deleted.

## Suggestion 3 — Crash unfinished-round banner (UI)

A round left alive from a previous visit was silently forfeited when a new round started. The board
now detects a live round on load (reading only the public-safe columns, never `death_step`) and shows
a banner with its multiplier + stake and a **Cash out now** button, warning that a new round forfeits
it. Verified all banner columns are readable by `authenticated` and `death_step` stays blocked.

## Suggestion 5 — Vault "load more" (UI)

The picker only ever showed the first 60 cards. Added pagination: a **Load more** button appends the
next page (search/tier/round-reset still reload from the first page). High-value cards beyond the
cheapest 60 are now reachable without searching.

## Suggestion 4 — Crash daily cap on step/cash-out: NOT implementing (harmful)

On review this would **confiscate player funds**: a player who hit the daily cap mid-round would be
blocked from cashing out and lose the stake. The daily cap correctly applies to **starting** a round
(each start is guarded); steps within one round are not separate rounds, so there is no bypass to
close. Leaving step/cash-out ungated is the right call. Flagged here for transparency.

## Files
- `supabase/migrations/20261130000600_security_root_cause.sql` (new; postgres part + cleanup + RNG
  applied live; supabase_admin part commented for the dashboard)
- `src/components/crash-game.tsx`, `src/components/stake-builder.tsx`

**Checks:** `eslint` clean · `next build` passes.

## 📌 Still open
- Run the `supabase_admin` default-privileges statements in the dashboard (owner action).
- The shared app's future migrations must now grant explicitly (correct posture; noted for owner).