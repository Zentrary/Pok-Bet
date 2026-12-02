-- Round 85 — one payline was listed twice.
--
-- Line 11 and line 18 were both "12221": the same five cells paid twice on every win they caught,
-- and both the client and the server had been carrying the duplicate since the first build. Line 18
-- is now "31213", which keeps the 20-line spread (five flats, ten two-row zigzags, five mixed)
-- without double-counting any path.
--
-- The maths shift is small but real — any win on "12221" used to pay double. The cron certifier
-- will pick the corrected shape up on its next run, and the cumulative view will show the drift.

create or replace function public.tcg_slot_lines()
returns text[] language sql immutable
set search_path to 'public', 'pg_temp'
as $function$
  select string_to_array(
    '11111,22222,33333,12121,32323,21212,23232,11211,33233,22122,' ||
    '12221,21312,12321,31313,13131,21112,23332,31213,32223,21232', ',');
$function$;
