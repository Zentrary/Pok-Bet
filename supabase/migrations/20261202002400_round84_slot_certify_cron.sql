-- Round 84 — let the certification run itself.
--
-- The harness (20261202002300) accumulates runs, but only while somebody is calling it, and a
-- single request cannot run more than ~12,000 rounds before the HTTP call times out. pg_cron
-- solves both: a job appends a run every half hour, forever, and the view
-- public.tcg_slot_cert_cumulative keeps the running RTP that anyone can read at a glance.
--
-- 1,200 rounds every 30 minutes = 57,600 rounds/day, ~1.7M/month, which is the sample size this
-- payout distribution actually needs before anyone may call the number certified.
--
-- Read it with:
--   select * from public.tcg_slot_cert_cumulative;
--   select * from public.tcg_slot_cert_runs order by created_at desc limit 10;

create extension if not exists pg_cron;

select cron.schedule(
  'slot-certify-30m',
  '*/30 * * * *',
  'select public.tcg_slot_certify(1200, false)'
);
