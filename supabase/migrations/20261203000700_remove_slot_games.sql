-- CHANGED: remove both slot cabinets at the owner's request.
--
-- Player-facing slot routes, code and assets are removed in the application. This migration
-- removes the server-side games too: the pg_cron certification job, every tcg_slot_* and
-- tcg_fruit_reels_* function, their private maths tables, and the settings rows.
--
-- Financial audit data is deliberately preserved: tcg_game_rounds and the point ledger keep
-- their historical 'slot' / 'fruit-reels' rows, so balances and past statements stay intact.
-- Old migrations are not edited; this is the forward-only cleanup.

-- Stop the certification job before dropping the function it calls. The guard keeps this
-- migration safe on environments where pg_cron is not installed.
do $cleanup_cron$
declare
  v_job record;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for v_job in
      select jobid from cron.job where jobname in ('slot-certify-30m', 'slot-certify-10m')
    loop
      perform cron.unschedule(v_job.jobid);
    end loop;
  end if;
end
$cleanup_cron$;

-- Drop every overload of the slot-owned functions without relying on a hand-maintained
-- signature list (the slot maths changed shape over several migrations).
do $cleanup_functions$
declare
  v_fn record;
begin
  for v_fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.proname like 'tcg\_slot\_%' or p.proname like 'tcg\_fruit\_reels\_%')
  loop
    execute 'drop function if exists ' || v_fn.signature || ' cascade';
  end loop;
end
$cleanup_functions$;

drop view if exists public.tcg_slot_cert_cumulative;
drop table if exists public.tcg_slot_cert_runs;
drop table if exists public.tcg_slot_paytable;
drop table if exists public.tcg_slot_reels;
drop table if exists public.tcg_fruit_reels;

delete from public.tcg_settings
where key in ('slot_enabled', 'fruit_reels_enabled', 'fruit_reels_max_stake');