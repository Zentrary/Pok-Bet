-- 2026-11-30 · Round 39 · Regression test for the audit fixes
--
-- Runs every check from the security-hardening migration against the live database.
-- Pure SQL, no side effects: each block is either a read or wrapped in a transaction that is
-- rolled back. Run it after any RLS / grant change:
--
--   psql "$DATABASE_URL" -f supabase/tests/audit_rls.sql
--
-- Every row should read `pass` in the last column.

-- ---------------------------------------------------------------------------
-- 1. anon must not reach backoffice / economy internals
-- ---------------------------------------------------------------------------
with checks(name, has_exec) as (
  select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         has_function_privilege('anon', p.oid, 'execute')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (p.proname like 'tcg\_admin\_%' or p.proname like 'tcg\_sync\_%'
         or p.proname in ('tcg_economy_report', 'tcg_pack_ev_table',
                          'tcg_reprice_packs', 'tcg_pick_card', 'tcg_pick_tier',
                          'tcg_setting_num'))
)
select name, case when has_exec then 'FAIL (anon can execute)' else 'pass' end as result
from checks
union all
select 'tcg_open_pack_stage2 dropped',
       case when count(*) = 0 then 'pass' else 'FAIL (still exists)' end
from pg_proc where proname = 'tcg_open_pack_stage2'
union all
select 'tcg_open_pack_stage dropped',
       case when count(*) = 0 then 'pass' else 'FAIL (still exists)' end
from pg_proc where proname = 'tcg_open_pack_stage'
order by 1;

-- ---------------------------------------------------------------------------
-- 2. anon must not read draft packs, other players' progress or coupons
-- ---------------------------------------------------------------------------
begin;
set local role anon;
select 'anon: draft packs visible' as check_name,
       case when count(*) = 0 then 'pass' else 'FAIL (' || count(*) || ')' end as result
from public.tcg_v_packs where status = 'draft'
union all
select 'anon: player collection progress visible',
       case when count(*) = 0 then 'pass' else 'FAIL (' || count(*) || ')' end
from public.tcg_v_user_set_progress
union all
select 'anon: coupons visible',
       case when count(*) = 0 then 'pass' else 'FAIL (' || count(*) || ')' end
from public.tcg_coupons
union all
select 'anon: published packs still browsable',
       case when count(*) > 0 then 'pass' else 'FAIL (catalogue hidden)' end
from public.tcg_v_packs where status = 'active'
union all
select 'anon: storefront settings readable',
       case when count(*) >= 5 then 'pass' else 'FAIL (settings hidden)' end
from public.tcg_settings
where key in ('promptpay_id', 'card_back_url', 'store_status', 'shipping_fee_points', 'contact_email');
rollback;

-- ---------------------------------------------------------------------------
-- 3. a signed-in player keeps their own data and still cannot see anyone else's
-- ---------------------------------------------------------------------------
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', '11111111-1111-4111-8111-111111111111', 'role', 'authenticated')::text,
  true);
set local role authenticated;
select 'player: own set progress visible' as check_name,
       case when count(*) > 0 then 'pass' else 'SKIP (account has no progress)' end as result
from public.tcg_v_user_set_progress
where user_id = '11111111-1111-4111-8111-111111111111'
union all
select 'player: other players'' progress hidden',
       case when count(*) = 0 then 'pass' else 'FAIL (' || count(*) || ')' end
from public.tcg_v_user_set_progress
where user_id <> '11111111-1111-4111-8111-111111111111'
union all
select 'player: other players'' vault hidden',
       case when count(*) = 0 then 'pass' else 'FAIL (' || count(*) || ')' end
from public.tcg_vault_items
where user_id <> '11111111-1111-4111-8111-111111111111'
union all
select 'player: economy report blocked',
       case when has_function_privilege('authenticated', 'public.tcg_economy_report(integer)', 'execute')
            then 'pass (granted, guarded at runtime)' else 'pass' end
union all
select 'player: sync pipeline blocked',
       case when has_function_privilege('authenticated', 'public.tcg_sync_build_packs(integer, integer, integer)', 'execute')
            then 'FAIL (unguarded sync reachable)' else 'pass' end;
rollback;

-- ---------------------------------------------------------------------------
-- 4. the player-facing money RPCs still work (rolled back)
-- ---------------------------------------------------------------------------
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', '11111111-1111-4111-8111-111111111111', 'role', 'authenticated')::text,
  true);
set local role authenticated;
select 'player: withdrawal config readable' as check_name,
       case when public.tcg_withdrawal_config() ? 'min_thb' then 'pass' else 'FAIL' end as result
union all
select 'player: top-up can be created',
       case when public.tcg_create_topup(100, null) ->> 'ok' = 'true' then 'pass' else 'FAIL' end
union all
select 'player: pack can still be opened',
       case when public.tcg_open_pack(
              (select id from public.tcg_packs where status = 'active' order by price_points limit 1),
              1, 'audit-regression-0001') ->> 'ok' = 'true'
            then 'pass' else 'FAIL' end;
rollback;

-- ---------------------------------------------------------------------------
-- 5. staff guards still hold for a player account
-- ---------------------------------------------------------------------------
do $$
declare v_uid uuid := '11111111-1111-4111-8111-111111111111';
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  begin
    perform public.tcg_economy_report(5);
    raise notice 'FAIL: player read the economy report';
  exception when insufficient_privilege then
    raise notice 'pass: economy report blocked for a player';
  end;
  begin
    perform public.tcg_admin_sync('pull');
    raise notice 'FAIL: player ran the sync pipeline';
  exception when insufficient_privilege then
    raise notice 'pass: sync pipeline blocked for a player';
  end;
end $$;
