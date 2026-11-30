-- 2026-11-30 · Round 39 · Security & integrity fixes from the full-site audit
--
-- Found by reading the *live* schema and its grants (not just the repo). Each item below was
-- reproduced against the real database before the fix and re-checked after it.
--
--  1. tcg_open_pack_stage2 — a "mint points" hole open to any signed-in player
--     Debug leftovers granted to `anon`/`authenticated`. stage2 subtracted a pack's price from
--     the caller's wallet with NO balance check, NO idempotency and NO pack-status check, then
--     inserted a vault item: repeated calls created free packs forever. Dropped (nothing in the
--     app references either function).
--     tcg_open_pack_stage (same family, leaked pack economics) dropped as well.
--
--  2. tcg_pick_card / tcg_pick_tier — internal helpers of tcg_open_pack
--     Both were executable by `anon`, and tcg_pick_card returns the exact card a pull would
--     award. They cannot be dropped (tcg_open_pack calls them), so EXECUTE is revoked from
--     public/anon/authenticated and granted to service_role; tcg_open_pack runs as its owner
--     (security definer) and keeps working.
--
--  3. Privilege sweep: no anonymous access to backoffice RPCs
--     tcg_admin_* / tcg_sync_* / tcg_reprice_* were executable by `anon`. Most of them raise
--     FORBIDDEN for a non-admin, but `tcg_sync_build_packs`, `tcg_sync_finalize_cards` and
--     `tcg_sync_gql_rarity` had NO guard at all — a player (or an unauthenticated request) could
--     rebuild every pack row, overwrite card buyback prices and flip packs to draft.
--     All tcg_sync_* functions are now service_role-only; the admin UI goes through the new
--     staff-guarded dispatcher tcg_admin_sync(p_step).
--
--  4. Unguarded admin readers closed
--     tcg_economy_report and tcg_admin_withdrawal_stats had no FORBIDDEN check and were callable
--     by any player, exposing the full house-economy report and every withdrawal aggregate.
--     Their bodies moved to *_core (execute revoked) behind admin/staff-guarded wrappers.
--
--  5. Views ran with the owner's rights, so RLS never applied
--       tcg_v_packs               leaked the one unpublished `draft` pack to anonymous visitors
--       tcg_v_user_set_progress   readable by `anon` for *every* player (37 real rows)
--       tcg_v_user_species        same — the whole collection progress of the player base
--     Switched to security_invoker; verified anon now sees 216 packs (not 217) and 0 progress
--     rows, while a signed-in player still sees their own progress (3 sets / 67 species).
--
--  6. tcg_coupons readable by staff only
--     The admin page reads it directly (staff policy) and tcg_redeem_coupon is a definer RPC, so
--     the public SELECT policy only exposed the code/value/limits of every coupon ever created.
--
--  7. Storefront settings the player pages actually read were filtered out by RLS
--     Top-up asks for promptpay_id / promptpay_name, the card component for card_back_url, the
--     help page for contact_*, the withdraw page for the withdrawal_* band — none were in the
--     public whitelist. Result: a blank PromptPay id (QR pointing nowhere) and a generic card
--     back. They are now readable (they are all meant to be public storefront info).
--
--  8. tcg_settings_public_read rewritten as one policy for anon + authenticated

-- ---------------------------------------------------------------------------
-- 1 + 2. Remove the points-minting / odds-leaking helpers
-- ---------------------------------------------------------------------------
drop function if exists public.tcg_open_pack_stage(uuid, integer);
drop function if exists public.tcg_open_pack_stage2(uuid, integer);

revoke execute on function public.tcg_pick_card(uuid, text) from public, anon, authenticated;
revoke execute on function public.tcg_pick_tier(jsonb) from public, anon, authenticated;
grant execute on function public.tcg_pick_card(uuid, text) to service_role;
grant execute on function public.tcg_pick_tier(jsonb) to service_role;

-- tcg_setting_num is an internal settings reader used by tcg_request_shipping,
-- tcg_create_topup and tcg_withdrawal_config. It was callable by `anon`, which let anyone read
-- any setting row (including the ones RLS hides). Keep it, but service_role only: SECURITY
-- DEFINER functions still call it as their owner.
revoke execute on function public.tcg_setting_num(text, numeric) from public, anon, authenticated;
grant execute on function public.tcg_setting_num(text, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Anonymous access to the backoffice RPCs removed
-- ---------------------------------------------------------------------------
revoke execute on function public.tcg_pack_ev_table() from public, anon;
revoke execute on function public.tcg_reprice_packs(numeric, integer, integer, boolean) from public, anon;
revoke execute on function public.tcg_reprice_packs_core(numeric, integer, integer, boolean) from public, anon;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.proname like 'tcg_admin\_%' or p.proname like 'tcg\_sync\_%')
      and p.proname not like '%\_core'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'tcg\_sync\_%' then
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $$;

-- one guarded entry point for the whole sync pipeline (admin UI only)
create or replace function public.tcg_admin_sync(p_step text, p_limit integer default 8)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  if not public.tcg_is_staff() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  case p_step
    when 'pull' then v_out := to_jsonb(public.tcg_sync_pull());
    when 'series_and_sets' then v_out := public.tcg_sync_series_and_sets();
    when 'ingest_sets' then v_out := public.tcg_sync_ingest_sets();
    when 'ingest_details' then v_out := public.tcg_sync_ingest_details();
    when 'ingest_rarity' then v_out := public.tcg_sync_ingest_rarity(greatest(1, least(200, coalesce(p_limit, 8))));
    when 'finalize_cards' then v_out := public.tcg_sync_finalize_cards();
    when 'build_packs' then v_out := public.tcg_sync_build_packs(199, 40, 0);
    else raise exception 'UNKNOWN_STEP' using errcode = '22023';
  end case;
  return jsonb_build_object('ok', true, 'step', p_step, 'result', v_out);
end $$;

revoke execute on function public.tcg_admin_sync(text, integer) from public, anon;
grant execute on function public.tcg_admin_sync(text, integer) to authenticated, service_role;

-- staff money actions: anonymous callers have no business reaching them
revoke execute on function public.tcg_approve_topup(uuid, text) from public, anon;
revoke execute on function public.tcg_reject_topup(uuid, text) from public, anon;
revoke execute on function public.tcg_admin_fulfill_shipping(uuid, text, text, text) from public, anon;
revoke execute on function public.tcg_admin_pay_withdrawal(uuid, text, text) from public, anon;
revoke execute on function public.tcg_admin_reject_withdrawal(uuid, text) from public, anon;

-- ---------------------------------------------------------------------------
-- 4. Economy report + withdrawal stats behind a guard
-- ---------------------------------------------------------------------------
alter function public.tcg_economy_report(integer) rename to tcg_economy_report_core;
alter function public.tcg_admin_withdrawal_stats() rename to tcg_admin_withdrawal_stats_core;
revoke execute on function public.tcg_economy_report_core(integer) from public, anon, authenticated;
revoke execute on function public.tcg_admin_withdrawal_stats_core() from public, anon, authenticated;

create or replace function public.tcg_economy_report(p_limit integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return public.tcg_economy_report_core(p_limit);
end $$;

create or replace function public.tcg_admin_withdrawal_stats()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.tcg_is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return public.tcg_admin_withdrawal_stats_core();
end $$;

revoke execute on function public.tcg_economy_report(integer) from public, anon;
revoke execute on function public.tcg_admin_withdrawal_stats() from public, anon;
grant execute on function public.tcg_economy_report(integer) to authenticated, service_role;
grant execute on function public.tcg_admin_withdrawal_stats() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Views must obey the RLS of the caller
-- ---------------------------------------------------------------------------
alter view public.tcg_v_packs set (security_invoker = true);
alter view public.tcg_v_user_set_progress set (security_invoker = true);
alter view public.tcg_v_user_species set (security_invoker = true);

-- ---------------------------------------------------------------------------
-- 6. Coupons: staff only
-- ---------------------------------------------------------------------------
drop policy if exists tcg_coupons_read on public.tcg_coupons;
drop policy if exists tcg_coupons_public_read on public.tcg_coupons;
drop policy if exists tcg_coupons_staff_read on public.tcg_coupons;
create policy tcg_coupons_staff_read on public.tcg_coupons
  for select to authenticated using (public.tcg_is_staff());

-- ---------------------------------------------------------------------------
-- 7 + 8. Storefront settings the player pages read
-- ---------------------------------------------------------------------------
drop policy if exists tcg_settings_public_read on public.tcg_settings;
create policy tcg_settings_public_read on public.tcg_settings
  for select to anon, authenticated
  using (key = any (array[
    'store_name', 'store_tagline', 'store_status', 'maintenance_message', 'logo_url',
    'card_back_url', 'currency_symbol', 'exchange_rate_baht_per_point',
    'shipping_fee_points', 'free_shipping_threshold_points', 'min_topup_thb',
    'max_topup_thb', 'support_contact', 'contact_facebook', 'contact_tiktok',
    'contact_instagram', 'contact_email', 'promptpay_id', 'promptpay_name',
    'topup_slip_max_mb', 'withdrawal_enabled', 'min_withdrawal_thb',
    'max_withdrawal_thb', 'withdrawal_fee_thb', 'withdrawal_note'
  ]::text[]));
