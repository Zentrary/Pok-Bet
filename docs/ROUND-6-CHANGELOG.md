# Round 6 — reveal pacing, confirm dialogs, real image uploads

## 1. Card reveal: one card at a time (with real pacing controls)

The old reveal piled every card onto the same spot and flipped them as fast as you
tapped, so most players only ever saw card backs and a strip of thumbnails.

Now (`src/components/reveal-deck.tsx`, `src/components/opening-studio.tsx`):

- One card sits face-down in a spotlight. Tap → it flips (~560 ms) and **stays**
  with the face, name, tier and buy-back value visible.
- Tap again → the next card rises in face-down. Nothing is skipped.
- Auto mode with **1× / 2× / 3×** pacing (`1500 / 2 / 3` ms base dwell, slower on
  rare tiers: +260 rare, +600 ultra, +900 illustration, +1200 secret). Default 2×.
- `ข้าม` (Skip) jumps straight to the summary instead of firing a burst of flips.
- The next three faces are preloaded as you advance, and `CardImage` now falls
  back from `image_large` to `image_small` before giving up — no blank faces.
- Revealed cards collect in a scrollable strip under the stage; progress bar and
  `n / total` counter stay on screen.

Design reference: Hearthstone-style lootbox pacing — build-up, player-triggered
staggered reveals, clear rarity cues, then a clean overview. Interface motion
stays in the 200–500 ms band.

## 2. Confirmation dialogs for every destructive/price change

New `src/components/confirm.tsx` (`ConfirmProvider` + `useConfirm()`), mounted in
`Providers`, with an animated modal, a detail list (`old → new`) and a danger/gold
tone. `window.confirm()` is gone from the admin.

Wired into:

| Screen | Ask before |
| --- | --- |
| `admin/rates` | saving drop rates (shows per-tier old→new), reset one pack, reset all packs |
| `admin/settings` | saving settings (lists every changed key) |
| `admin/packs` | archiving/pausing a pack, bulk pause/activate, kill switch, saving cover |
| `admin/topups` | approving a top-up (amount + points), rejecting one |
| `admin/users` | adjusting points, suspending an account |
| `admin/shipping` | updating a shipment status |

## 3. Real image uploads (no more pasting URLs)

- New public Storage bucket `site-assets` with admin-only write RLS
  (`public.tcg_is_admin()`), 8 MB limit, image mime types only.
- `src/components/image-upload.tsx`: pick a photo from the phone, it is resized to
  ≤1600 px, converted to WebP when that is smaller, uploaded, and the public URL is
  written back into the field. Includes preview, replace, remove and an optional
  "paste link" mode.
- Used for `logo_url`, `card_back_url` (Admin → Settings) and per-pack cover art.
- New RPC `tcg_admin_update_pack_cover(p_pack, p_mode, p_url)` writes
  `cover_mode`/`cover_url` and logs to `tcg_audit_logs`. Pack editor now has
  cover-mode chips (auto / template / image / manual) plus the upload widget.

## Database changes

- `site_assets_bucket` — bucket + RLS policies.
- `admin_pack_cover_rpc` — `tcg_admin_update_pack_cover`.
