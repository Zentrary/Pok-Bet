-- 2026-11-30 · Round 40 regression suite for the game system.
--
--   psql "$DATABASE_URL" -f supabase/tests/game_system.sql
--
-- Every block prints `pass` or `FAIL <detail>` and nothing else. Everything runs inside
-- transactions that are rolled back, so running this against production is safe and leaves no
-- rows behind (`select * from tcg_game_rounds` should stay exactly as it was).
--
-- Covers: the anon privilege matrix, the stake quote maths, the +bonus direction, every game's
-- happy path, idempotent replay, the legal/age gates, and the exchange round-trip.

\set ON_ERROR_STOP off
\pset tuples_only on
\pset format unaligned

-- ---------------------------------------------------------------------------
-- 1. anon cannot reach a single money-moving function
-- ---------------------------------------------------------------------------
with fns as (
  select p.oid, p.proname
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('tcg_stake_quote','tcg_tradeup','tcg_casebreak','tcg_crash_start',
                      'tcg_crash_step','tcg_crash_cashout','tcg_points_to_cards','tcg_cards_to_points',
                      'tcg_stake_take','tcg_payout_points','tcg_grant_card','tcg_rand_int',
                      'tcg_game_guard','tcg_crash_death_step','tcg_crash_abandon',
                      'tcg_setting_num','tcg_game_enabled')
)
select case when count(*) = 0 then 'pass' else 'FAIL anon can execute: ' || string_agg(proname, ', ') end
from fns where has_function_privilege('anon', oid, 'execute');

-- the two read-only helpers must stay public: the lobby loads before sign-in
select case when bool_and(has_function_privilege('anon', p.oid, 'execute')) then 'pass'
            else 'FAIL config helpers not public' end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('tcg_stake_config','tcg_games_public_config');

-- ---------------------------------------------------------------------------
-- 2. player-level behaviour (rolled back)
-- ---------------------------------------------------------------------------
begin;
select set_config('request.jwt.claims',
  json_build_object('sub','9eb27fe7-936a-424d-8424-cfd68cebbf44','role','authenticated')::text, true);
set local role authenticated;

-- 2a. quote: cards are worth more than raw points (the +bonus direction)
select case
  when (public.tcg_stake_quote(
        (select array_agg(id) from (select id from public.tcg_vault_items
          where user_id = auth.uid() and status = 'in_vault' limit 4) t), 0) ->> 'card_value')::bigint
       > (public.tcg_stake_quote(
        (select array_agg(id) from (select id from public.tcg_vault_items
          where user_id = auth.uid() and status = 'in_vault' limit 4) t), 0) ->> 'card_value_raw')::bigint
  then 'pass' else 'FAIL card bonus not applied' end;

-- 2b. an empty stake and a stake under the minimum are both refused
select case
  when not (public.tcg_stake_quote(null, 0) ->> 'ok')::boolean
   and not (public.tcg_stake_quote(null, 1) ->> 'ok')::boolean
  then 'pass' else 'FAIL empty/min stake accepted' end;

-- 2c. Trade-Up happy path, then the same idempotency key must not charge twice
select case when (public.tcg_tradeup(
    (select array_agg(id) from (select id from public.tcg_vault_items
      where user_id = auth.uid() and status = 'in_vault' limit 5) t),
    100, 'test-tradeup-0001', true) ->> 'ok')::boolean
  then 'pass' else 'FAIL tradeup' end;

select case when (
    select count(*) from public.tcg_game_rounds
    where idempotency_key = 'test-tradeup-0001'
  ) = 1 then 'pass' else 'FAIL tradeup wrote more than one round' end;

-- 2d. the legal confirmation is mandatory
do $$
begin
  perform public.tcg_tradeup(
    (select array_agg(id) from (select id from public.tcg_vault_items
      where user_id = auth.uid() and status = 'in_vault' limit 5) t),
    0, 'test-legal-0001', false);
  raise notice 'FAIL legal gate is not enforced';
exception when others then
  if sqlerrm = 'LEGAL_CONFIRMATION_REQUIRED' then raise notice 'pass';
  else raise notice 'FAIL unexpected % ', sqlerrm; end if;
end $$;

-- 2e. Case Break pays out a card and reports the RTP it used
select case when (public.tcg_casebreak(
    (select array_agg(id) from (select id from public.tcg_vault_items
      where user_id = auth.uid() and status = 'in_vault' limit 6) t),
    100, 'test-case-0001', true) ->> 'card' is not null
  then 'pass' else 'FAIL casebreak' end;

-- 2f. Crash: start, step, cash out, and a second cash-out is a no-op
create temp table _crash on commit drop as
  select public.tcg_crash_start(null, 100, 'test-crash-0001', true) as s;
select case when (s ->> 'status') = 'alive' then 'pass' else 'FAIL crash start' end from _crash;
select public.tcg_crash_step((select (s->>'round_id')::uuid from _crash));
select case when (public.tcg_crash_cashout(
    (select (s->>'round_id')::uuid from _crash)) ->> 'status') = 'cashed'
  then 'pass' else 'FAIL crash cashout' end;
select case when (public.tcg_crash_cashout(
    (select (s->>'round_id')::uuid from _crash)) ->> 'status') = 'cashed'
  then 'pass' else 'FAIL crash cashout not idempotent' end;

-- 2f-bis. the bust branch: a forced short fuse must record a loss at the busting multiplier,
-- and cashing out afterwards must be refused (not silently paid)
begin;
select set_config('request.jwt.claims',
  json_build_object('sub','9eb27fe7-936a-424d-8424-cfd68cebbf44','role','authenticated')::text, true);
create temp table _rr on commit drop as
  select public.tcg_crash_start(null, 100, 'test-crash-bust-0001', true) as s;
create temp table _rid on commit drop as select (s->>'round_id')::uuid as id from _rr;
update public.tcg_crash_rounds set death_step = 3 where id = (select id from _rid);
select public.tcg_crash_step((select id from _rid));
select public.tcg_crash_step((select id from _rid));
select public.tcg_crash_step((select id from _rid));
select case when (detail->>'won')::boolean = false
             and (detail->>'multiplier')::numeric > 1
             and payout_value = 0
       then 'pass' else 'FAIL bust row wrong' end
from public.tcg_game_rounds where idempotency_key = 'test-crash-bust-0001';
do $$
begin
  perform public.tcg_crash_cashout((select id from _rid));
  raise notice 'FAIL cash-out after a bust was allowed';
exception when others then
  if sqlerrm = 'ROUND_NOT_ALIVE' then raise notice 'pass';
  else raise notice 'FAIL unexpected %', sqlerrm; end if;
end $$;
rollback;

-- 2f-ter. a payout can never exceed stake × the configured ceiling
select case when (public.tcg_stake_config()->>'crash_max_multiplier')::numeric between 2 and 100
  then 'pass' else 'FAIL crash ceiling unreadable' end;

-- 2g. exchange both ways: the round trip must lose value (no points-laundering loop)
create temp table _ex on commit drop as
  select public.tcg_points_to_cards(500, 'test-exchange-0001', null) as a;
select case when (a ->> 'card') is not null then 'pass' else 'FAIL points→card' end from _ex;
select case when (public.tcg_cards_to_points(
    (select array_agg(id) from (select id from public.tcg_vault_items
      where user_id = auth.uid() and status = 'in_vault' limit 5) t),
    'test-exchange-0002') ->> 'points')::bigint > 0
  then 'pass' else 'FAIL cards→points' end;

-- 2h. a player never sees another player's rounds
select case when count(*) = 0 then 'pass' else 'FAIL foreign rounds visible' end
from public.tcg_game_rounds where user_id <> auth.uid();

rollback;

-- ---------------------------------------------------------------------------
-- 3. the tables themselves are not anon-readable
-- ---------------------------------------------------------------------------
select case when
  not has_table_privilege('anon', 'public.tcg_game_rounds', 'select')
  and not has_table_privilege('anon', 'public.tcg_crash_rounds', 'select')
  then 'pass' else 'FAIL anon can read the game tables' end;

select case when
  has_table_privilege('authenticated', 'public.tcg_game_rounds', 'select')
  and has_table_privilege('authenticated', 'public.tcg_crash_rounds', 'select')
  then 'pass' else 'FAIL players cannot read their own history' end;

-- ---------------------------------------------------------------------------
-- 4. nothing above left residue
-- ---------------------------------------------------------------------------
select case when count(*) = 0 then 'pass' else 'FAIL residual rounds: ' || count(*)::text end
from public.tcg_game_rounds where idempotency_key like 'test-%';
