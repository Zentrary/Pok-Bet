# Round 43 — Three-game UX overhaul (Upgrade / Trade-Up / Crash)

Scope was exactly the three games the owner named; nothing else on the site was touched.
All changes are client-side except one small server guard for Trade-Up (migration
`20261130000700`), applied to production and verified live.

## 1. Card Upgrade (ตีบวก)

- **Removed the stake/multiplier ladder** (x1.3…x16) entirely, per owner order: the
  `STAKE_TIERS` table, its `tierTargets` memo, the `autoTier` state and the ladder JSX are
  gone. Target selection is now: auto-pick (cheapest card above the stake) or click a card
  in the grid; the "Next up" button re-runs the auto-pick.
- **Fixed the clipped gold button.** Root cause: the centre column was `overflow-hidden`
  with a non-scrollable content div, so the dial + stats + age gate pushed the submit
  button below the column and it could never be scrolled into view (only a sliver showed).
  The content area now scrolls inside the column (`overflow-y-auto`) and the button is a
  pinned footer of the column — always on screen.

## 2. Trade-Up (แลกขั้นการ์ด)

- **Cards are directly clickable.** The old flow forced a tap on the tier ladder before
  any card could be picked (first entry looked broken). `StakeBuilder` gained an
  `autoTier` mode: the first card picked locks the round to its tier, other-tier cards
  dim and refuse taps, and the detected tier is reported up via `StakeValue.tier`. The
  ladder is now a display that lights up from the actual selection.
- **Points stake removed completely** (explicit owner approval for this game).
  `StakeBuilder` `cardsOnly` hides the points top-up and forces points to 0, and the
  server enforces it too: migration `20261130000700_tradeup_cards_only.sql` re-creates
  `tcg_tradeup` byte-identical to the live version plus one guard —
  `p_points <> 0 → POINTS_NOT_ALLOWED` — applied to prod and verified with
  `pg_get_functiondef` (same signature, EXECUTE grants preserved). Odds (100 − fee,
  90% at default) and the over-tier stake cap are unchanged.
- **Fewer steps:** the confirm dialog is gone (one tap plays), and after a win or loss
  the board **auto-resets after 3.5 s** with a drain bar — no "Play again" button; the
  player can pick the next round immediately.

## 3. Crash

- **Counter starts at 0.00.** The displayed multiplier is the server multiplier − 1;
  the server's payout math is untouched (payout = stake × (1 + displayed)), so no
  economics changed — only the display baseline the owner asked for. Every multiplier
  surface follows: big counter, cash-out button, next/peak/busted/cashed numbers, the
  unfinished-round banner, and auto-cash presets (now ×0.5 / ×1 / ×2 / ×4 in display
  terms).
- **Smooth, accelerating climb.** Steps are still decided server-side every 1.1 s (that
  architecture is the fairness guarantee), but the client now interpolates
  geometrically between the last two server multipliers at ~30 fps. Because the true
  curve is exponential, the climb is slow at the bottom and faster as it grows — the
  same shape real crash sites draw.
- **Real chart.** The old 3-point fabricated polyline (which visibly jumped and
  rescaled) is replaced by the actual sampled curve: ~30 points/s, a scrolling
  26-second window, log-scaled y against a ceiling that only grows with the peak,
  gradient stroke + glow, area fill, and ×0.5…×16 gridline labels.
- **Bet controls:** added −100 / −500 / −1k / −5k and a clear button (previously only
  add buttons existed; MAX was already there).
- **Fewer steps:** no start confirm dialog; after a bust or a cash-out the board
  **auto-resets after 3.5 s** (drain bar shown, stake stays typed in) — the "Play
  again" buttons are removed.

## Verification

- `eslint src` — 0 errors (18 pre-existing `<img>` warnings in unrelated files).
- `npm run build` — passes (TypeScript clean).
- Smoke test: production build served locally; `/games/upgrade`, `/games/tradeup`,
  `/games/crash` all return HTTP 200 and render.
- DB: `POINTS_NOT_ALLOWED` guard confirmed present in the live `tcg_tradeup`
  definition on the production project.
- Not done: a live in-browser playtest — this sandbox cannot reach Supabase
  (egress allowlist), so the first real-device pass should be done by the owner on
  the deployed preview. The crash animator only ever displays values the server
  already returned, so a display bug cannot change a payout.

## Notes / limits

- The counter sits at 0.00 for the first ~1.1 s of a crash round: the multiplier is
  genuinely ×1.00 (displayed 0.00) until the first server step lands. That pause is
  the server-step architecture, not the animation.
- StakeBuilder's new `cardsOnly` / `autoTier` modes default to off; Case Break,
  Exchange and Upgrade use the builder exactly as before.
- Carry-over from Round 42 still open: run the 3 commented `supabase_admin`
  ALTER DEFAULT PRIVILEGES statements in the Supabase SQL editor, and decide on
  merging PR #39.
