# Round 39 — full-site audit: security & integrity fixes

Date: 2026-11-30 · Migration: `supabase/migrations/20261130000300_security_hardening.sql`
Test: `supabase/tests/audit_rls.sql`

This round was a *verification* pass, not a feature round: every page and every RPC was read
against the live database, and everything that failed was fixed and re-tested.

## How the audit was run

| Layer | What was done |
| --- | --- |
| Types | `npx tsc --noEmit` — clean before and after |
| Lint | `npx eslint src` — **21 errors + 31 warnings** at the start, **0 errors / 18 warnings** at the end |
| Routes | all 38 routes requested with `curl`; status + rendered HTML inspected |
| Database | every `tcg_*` function's grants, body and policies read from `pg_proc` / `pg_policies` |
| RLS | each table and *view* queried as `anon`, as a player, and as staff inside rolled-back transactions |
| Money flows | pack open, buyback, upgrade, shipping, top-up, withdrawal exercised with real RPC calls, rolled back |

## Fixed

### 1. A player could mint points (`tcg_open_pack_stage2`)
A leftover debug RPC, granted to `anon`, that debited a pack price with **no balance check**, no
idempotency and no pack-status check, then inserted a vault item. Repeating
`select tcg_open_pack_stage2(<any pack>, 8)` created free packs forever.
**Dropped**, together with `tcg_open_pack_stage` and the odds-leaking `tcg_pick_card` /
`tcg_pick_tier` public grants (kept as internal helpers; `tcg_open_pack` still works).

### 2. Unauthenticated callers could rewrite the whole catalogue
`tcg_sync_build_packs`, `tcg_sync_finalize_cards` and `tcg_sync_gql_rarity` had **no guard at
all** and were executable by `anon`: rebuilding every pack, overwriting card buyback prices and
flipping packs to draft was a single HTTP request. All `tcg_sync_*` are now `service_role`-only;
the admin UI uses the new staff-guarded dispatcher `tcg_admin_sync(p_step)`.

### 3. The house-economy report and the withdrawal ledger were public
`tcg_economy_report()` (profit margins, payouts per pack, hot-sellers) and
`tcg_admin_withdrawal_stats()` (every withdrawal aggregate) had no `FORBIDDEN` check and were
callable by any player. Bodies moved to `*_core` (execute revoked) behind admin/staff guards.

### 4. Three views bypassed RLS entirely
`tcg_v_packs`, `tcg_v_user_set_progress` and `tcg_v_user_species` ran with the owner's rights, so:

- the one unpublished **draft pack leaked to anonymous visitors** (217 rows instead of 216);
- **every player's collection progress was world-readable** (37 real rows, `anon`).

Switched to `security_invoker`. Verified after: `anon` sees 216 packs / 0 progress rows, a
signed-in player still sees their own 3 sets and 67 species.

### 5. Every coupon code was readable by players
`tcg_coupons` had a public SELECT policy — code, value, limits and expiry of every coupon ever
created (redeeming them only needs the code). Now staff-only; `tcg_redeem_coupon` is a definer RPC
so redemption is unaffected.

### 6. Top-up QR pointed at a blank PromptPay id
The player top-up page reads `promptpay_id` / `promptpay_name`, but neither was in the public
settings whitelist, so RLS filtered them out and the page silently kept the fallback — a QR for an
empty target. `card_back_url` (admin card back) and `contact_*` (help page) had the same problem.
Whitelist extended; also verified `contact_tiktok` really is not set (the header only shows
Instagram and Email, which is correct).

### 7. Unknown pack slugs returned HTTP 200
`/packs/<anything>` answered **200** and rendered a "not found" card, so search engines indexed
fake packs. `notFound()` alone cannot fix this because Next has already sent the status line when a
server component streams. New `src/middleware.ts` resolves the slug **before** the page renders:
real 404 + a dedicated `noindex` page, with a 60 s slug cache. Verified: existing pack → 200,
unknown slug → 404, no redirect loop, catalogue still server-rendered.

### 8. The top-up countdown was frozen
The payment timer held its ticking counter in unused state (`tick`), so `timeLeft()` was computed
once and stuck at e.g. "19:58". Now driven by a real clock (`clock` state, 1 s interval).

### 9. The top-up minimum ignored the admin setting
The page hard-coded "minimum 20 THB" while the store setting is **10 THB**, and never checked the
maximum. Both bounds now come from `min_topup_thb` / `max_topup_thb` and are enforced client-side
too (the server already enforced them).

### 10. Lint: 21 real errors removed
- `live-view.tsx`: `Date.now()` called during render (React purity) → clock state.
- 20 × `react-hooks/set-state-in-effect` across account/admin pages and the shell → new
  `src/lib/use-deferred-effect.ts`, plus real fixes where the effect was doing derived state
  (`app-shell` drawer reset, `reveal-deck` flip reset, `withdraw` name prefill).
- Unused vars/imports, a shadowed parameter and a missing `Suspense` import in `admin/rates`.

### 11. Data-fetching hard limits
`getCatalogPacks()` fetched at most 500 rows in one PostgREST call (1,000-row default cap on the
server) — a silent truncation that would drop packs from `/packs` *and* make the new 404 guard reject
a pack that exists. Now paged, and shared by the page and the middleware.

## Not changed (deliberate)

- **18 × `<img>` warnings**: card art must keep `onError` fallbacks (tcgdex → pokemontcg.io →
  shipped back). `next/image` proxy URLs would break that chain, and the site has no `/api` image
  route. Documented, not silenced.
- No preset price buckets, no 18+ checkbox, no "show more" — earlier user decisions still hold.
- Upgrade odds/economy untouched this round (R38 shipped and play-tested).

## Re-test checklist

```bash
npx tsc --noEmit && npx eslint src          # 0 errors
npm run build                                # 38/38 routes
psql "$DATABASE_URL" -f supabase/tests/audit_rls.sql   # every row "pass"
```

Route sweep: all 38 routes 200 except `/nonexistent-page` and unknown pack slugs → 404.
