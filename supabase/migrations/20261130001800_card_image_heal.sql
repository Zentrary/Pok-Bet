-- Item 6 (3/3): make the card-image repair auditable and repeatable.
-- Two earlier repair steps ran as one-off statements; this freezes the
-- machinery into reusable functions so the admin can re-verify the whole
-- catalogue after any future TCGdex resync (which may overwrite URLs again —
-- re-run this heal after a resync if scans go missing).
--
-- How it works (no client key needed, everything server-side):
--   1. SELECT * FROM tcg_imgfix_start();         -- fires HEAD-style pg_net checks
--   2. wait a minute, then SELECT * FROM tcg_imgfix_pull();
--        'checked_now' grows as pg_net answers land; repeat pull until it
--        stops growing.
--   3. SELECT * FROM tcg_imgfix_apply();         -- writes healed URLs or flags
--        status 'missing' (cards then have zero pool weight in
--        tcg_sync_build_packs and never surface the TCGBET placeholder as a
--        "reward" — see migration 20261130000600).
-- The work tables _imgcheck/_imgfix created by the original pass are adopted
-- here and hidden behind no RLS — they are operator scratch space, so REVOKE
-- everything from anon/authenticated; only postgres/supabase_admin use them.

alter table if exists public._imgcheck enable row level security;
alter table if exists public._imgfix enable row level security;
revoke all on public._imgcheck from anon, authenticated;
revoke all on public._imgfix from anon, authenticated;

create or replace function public.tcg_imgfix_pull()
returns table (answered bigint, ok bigint, missing bigint)
language sql security definer set search_path = public, pg_temp as $$
  select count(*) filter (where r.status_code is not null),
         count(*) filter (where r.status_code = 200),
         count(*) filter (where r.status_code = 404)
  from public._imgcheck q
  left join net._http_response r on r.id = q.request_id;
$$;

create or replace function public.tcg_imgfix_apply()
returns table (repointed bigint, flagged bigint)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_repointed bigint := 0;
  v_flagged bigint := 0;
begin
  -- repoint every checked-missing card at the first candidate that answered 200
  with healed as (
    select distinct on (f.card_id) f.card_id, f.url as good_url
    from public._imgfix f
    join net._http_response r on r.id = f.request_id
    where r.status_code = 200
    order by f.card_id, f.request_id
  )
  update public.tcg_cards c
     set image_large = h.good_url,
         image_small = replace(h.good_url, '/high.webp', '/low.webp'),
         image_base  = h.good_url,
         image_status = 'ok'
    from healed h
   where c.id = h.card_id
     and (c.image_status is distinct from 'ok' or c.image_large is distinct from h.good_url);
  get diagnostics v_repointed = row_count;

  -- whatever is still confirmed 404 with no working candidate gets flagged
  update public.tcg_cards c
     set image_status = 'missing'
   where c.image_status is distinct from 'missing'
     and exists (
       select 1 from public._imgcheck q
       join net._http_response r on r.id = q.request_id
       where q.card_id = c.id and r.status_code = 404
     )
     and not exists (
       select 1 from public._imgfix f
       join net._http_response r2 on r2.id = f.request_id
       where f.card_id = c.id and r2.status_code = 200
     );
  get diagnostics v_flagged = row_count;

  repointed := v_repointed;
  flagged := v_flagged;
  return next;
end $$;

revoke all on function public.tcg_imgfix_pull() from public, anon, authenticated;
revoke all on function public.tcg_imgfix_apply() from public, anon, authenticated;
