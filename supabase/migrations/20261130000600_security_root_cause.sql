-- 2026-11-30 · Round 42 · Security root cause + pack RNG (owner-approved suggestions 1–2)
--
-- IMPORTANT: this Supabase project (mzspbgebttteegyvztmf) is SHARED with another app
-- (legacy tables: orders, payments, members, queues, …). Everything here is scoped to PokBet:
--   * the existing-object cleanup touches ONLY tcg_* tables;
--   * the default-privileges change affects FUTURE objects in schema public only — existing
--     objects of BOTH apps keep their current grants, so nothing breaks today. Future migrations
--     (either app) must grant explicitly, which is the correct posture. Restore SQL at the bottom.

-- ---------------------------------------------------------------------------
-- 1a. Root cause: stop auto-granting new public objects to anon / authenticated / PUBLIC.
--     service_role and the owner keep their defaults. Existing objects are unaffected.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, public;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, public;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, public;

-- NOTE: the connector runs as `postgres` (not superuser), so it can only change its OWN default
-- privileges. The supabase_admin defaults below must be run from the Supabase SQL editor
-- (dashboard runs as superuser). Left here, commented, so the owner can apply them in one paste:
--   alter default privileges for role supabase_admin in schema public
--     revoke all on tables from anon, authenticated, public;
--   alter default privileges for role supabase_admin in schema public
--     revoke all on functions from anon, authenticated, public;
--   alter default privileges for role supabase_admin in schema public
--     revoke all on sequences from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 1b. Defense-in-depth on EXISTING tcg_* tables: take back write grants that no RLS policy
--     authorizes. RLS already blocks these writes, so this is behaviour-neutral — but TRUNCATE
--     is NOT covered by RLS, so an unused TRUNCATE grant is a real table-wipe risk. anon never
--     writes any tcg table; authenticated keeps only the writes a policy actually allows.
--     SELECT grants are left intact so the storefront keeps reading.
-- ---------------------------------------------------------------------------
do $$
declare t text; has_all boolean;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','v','p') and c.relname like 'tcg\_%'
  loop
    -- anon: no tcg write policy exists anywhere
    execute format('revoke insert, update, delete, truncate on public.%I from anon', t);
    -- TRUNCATE has no policy concept; never leave it to a player role
    execute format('revoke truncate on public.%I from authenticated', t);

    select exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=t
      and p.cmd='ALL' and ('authenticated'=any(p.roles) or 'public'=any(p.roles))) into has_all;
    if not has_all then
      if not exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=t
        and p.cmd='INSERT' and ('authenticated'=any(p.roles) or 'public'=any(p.roles))) then
        execute format('revoke insert on public.%I from authenticated', t);
      end if;
      if not exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=t
        and p.cmd='UPDATE' and ('authenticated'=any(p.roles) or 'public'=any(p.roles))) then
        execute format('revoke update on public.%I from authenticated', t);
      end if;
      if not exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=t
        and p.cmd='DELETE' and ('authenticated'=any(p.roles) or 'public'=any(p.roles))) then
        execute format('revoke delete on public.%I from authenticated', t);
      end if;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Pack opening RNG: tcg_pick_tier / tcg_pick_card used random() (a predictable PRNG) while
--    every game uses cryptographic bytes. Switch to the same crypto source. The DISTRIBUTION is
--    unchanged (weighted tier roll; uniform card pick — all weight_multiplier are 1), so RTP and
--    the economy are identical; only predictability is removed.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_pick_tier(p_tiers jsonb)
returns text language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_total numeric; v_r numeric; v_acc numeric := 0; v_el jsonb; v_tier text;
begin
  select sum((x->>'weight')::numeric) into v_total from jsonb_array_elements(p_tiers) x;
  if coalesce(v_total,0) <= 0 then return null; end if;
  -- CHANGED: cryptographic uniform in [0, v_total) instead of random() * v_total
  v_r := (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 * v_total;
  for v_el in select * from jsonb_array_elements(p_tiers) loop
    v_acc := v_acc + (v_el->>'weight')::numeric;
    v_tier := v_el->>'tier';
    if v_r <= v_acc then return v_tier; end if;
  end loop;
  return v_tier;
end $function$;

create or replace function public.tcg_pick_card(p_pack_id uuid, p_tier text)
returns text language sql volatile security definer set search_path = public, pg_temp as $function$
  with pool as (
    select pp.multiplier, c.id, c.weight_multiplier, c.image_status
    from tcg_pack_pool pp join tcg_cards c on c.id = pp.card_id
    where pp.pack_id = p_pack_id and not pp.is_excluded and c.rarity_tier = p_tier
  ), ranked as (
    select id, multiplier, weight_multiplier,
           case when image_status <> 'missing' then 1 else 0 end as has_img
    from pool
  ), best as (select has_img from ranked order by has_img desc limit 1)
  select r.id from ranked r
   cross join best b
   where r.has_img = b.has_img
   -- CHANGED: crypto uniform priority instead of random(); same distribution, unpredictable
   order by (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 * coalesce(r.weight_multiplier, 1) desc
   limit 1;
$function$;

-- ---------------------------------------------------------------------------
-- Restore (if the shared app ever needs the old auto-grants back):
--   alter default privileges for role postgres in schema public
--     grant all on tables to anon, authenticated;  (repeat for functions/sequences, supabase_admin)
-- ---------------------------------------------------------------------------