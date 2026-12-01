# Round 44 — Crash: continuous flow from the first second (+ a critical odds bug found & fixed)

Follow-up to Round 43: the crash counter still sat at 0.00 for the whole first server step
(~1.1 s). Making it flow from the first second required finer server steps. While verifying
the change statistically, a far more serious pre-existing bug surfaced; the owner approved
fixing it on the spot.

## 1. Fine steps (migration 20261130000800, applied to prod)

The crash ladder now advances in steps 10× finer (~100 ms of game time instead of ~1.1 s):

- survival per fine step is s^(1/10) (s = 1 − edge/100), so surviving 10 fine steps has
  probability exactly s — identical to surviving 1 old step;
- the multiplier after n fine steps is (1/s)^(n/10): the same exponential curve every crash
  site draws (slow at the bottom, accelerating as it grows), sampled 10× more often;
- `death_step` is drawn from the same crypto uniform with ln(s)/10 — the identical
  geometric distribution in fine units; the bust-multiplier distribution, the ×25 cap and
  the payout formula are unchanged, so RTP is identical by construction;
- function signatures unchanged (grants preserved); there were 0 alive rounds to convert
  (the ×10 conversion of live rows is in the migration as a safety net).

Client (`crash-game.tsx`): step cadence 1100 ms → 100 ms, step cap 400 → 20000, the tick
sound throttled to once per 10 steps, the stale-round banner's multiplier now uses
survives_to/10, and the "step" label shows elapsed seconds (fine-step counts are noise).

## 2. CRITICAL: death-step clamp bug (migration 20261130000900, owner-approved, applied)

The statistical check after step 1 came back wrong (mean death step 2057 fine steps instead
of ~329), which exposed a bug present since the original game build
(migration 20261130000400): the death draw clamped the edge with
`least(0.5, greatest(0.005, p_edge))` — treating p_edge, a PERCENT (3), as a fraction. The
clamp always collapsed to 0.5, so rounds were drawn with survival 99.5% per old step while
the multiplier grew ×1.0309 per step. Expected value of cashing at step n was
(0.995/0.97)^n × stake; auto-cash at ×2.00 returned ≈1.78× the stake in expectation — a
silent player-edge money printer (consistent with history: the few cashed rounds on prod
paid 1.69× stake on average).

Fix (one expression): convert percent → fraction before the clamp, so the death draw uses
the same s = 0.97 the curve and the UI have always shown. Verified live with 3000 draws:
mean death step 336 fine steps (theory 329), P(survive 100 fine steps) 75.4% (theory
73.7% = 0.97^10), P(survive 1000) 5.3% (theory 4.8%).

Note: only 6 crash rounds exist in prod history, so real-world exploitation appears
minimal — but the game was beatable by construction until this fix.

## Verification

- DB: both migrations applied via the Supabase migration API; death-draw distribution
  re-measured after each (numbers above); `tcg_crash_step` confirmed scaled via
  `pg_get_functiondef`.
- `eslint src` — 0 errors (18 pre-existing `<img>` warnings elsewhere).
- `npm run build` — passes. Smoke test: /games/crash, /games/tradeup, /games/upgrade
  all HTTP 200 on the production build.
- Not done: live in-browser playtest (sandbox cannot reach Supabase). On a slow connection
  the step cadence is RTT + 100 ms; because death is step-based (not time-based), a slow
  connection slows the climb and the risk equally — no fairness change.

## Carry-over

- Owner still to run: the 3 commented `supabase_admin` ALTER DEFAULT PRIVILEGES
  statements from migration 20261130000600 in the Supabase SQL editor.
