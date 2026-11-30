-- 2026-11-30 · Economy rebalance (Round 37)
--
-- Why: the old economy paid several thousand percent of a pack's price and every card sat inside
-- a 3–20,000 point band, so opening packs (and upgrading cards) was free money. A betting/gacha
-- site only survives when the house holds a fixed edge over a *realistic* prize curve: most pulls
-- are nearly worthless and a very small tail is genuinely valuable.
--
--   1. tcg_card_curve()        one exponential price curve (tier base × heavy-tail power law),
--                              deterministic per card id, so repricing is reproducible.
--   2. tcg_reprice_cards()     writes market_price_thb + buyback_points from the curve
--                              (skips rows an admin has priced by hand).
--   3. tcg_pack_ev_table()     the *true* expected value of a pack: drop weights × real card
--                              prices, and only for tiers that actually have cards in the pool
--                              (that is exactly what tcg_open_pack can pay).
--   4. tcg_reprice_packs_core  prices every pack at EV ÷ RTP, tilts the tier weights of a pack
--                              whose EV would exceed the price ceiling, and drafts a pack whose
--                              pool is so rich that even 6,000 points cannot cover it.
--   5. tcg_economy_report()    one JSON blob for the admin economy panel.
--   6. tcg_admin_economy_tune  single admin action: packs RTP + upgrade odds, applied together.
--
-- Live result after running this: 217 packs, average payout 79.1%, every pack at or below 90%
-- except one unplayable mini-set that is now a draft, median pack price 239 pts, and card
-- buybacks from 1 pt (bulk common) up to 200,000 pts (the top chase secret rare).

-- ---------------------------------------------------------------------------
-- 1. The card price curve
-- ---------------------------------------------------------------------------
create or replace function public.tcg_card_curve(p_seed integer default 20261130)
returns table(card_id text, rarity_tier text, market_thb numeric, buyback integer)
language sql stable security definer set search_path = public, pg_temp as $$
  with params(tier, base, cap, k) as (values
    ('common',        2.0,     12, 0.70),
    ('uncommon',      4.0,     30, 0.75),
    ('rare',         12.0,    350, 0.80),
    ('ultra',       120.0,   2500, 0.85),
    ('illustration',600.0,  18000, 0.90),
    ('secret',     1800.0, 250000, 1.10)
  ), b as (
    select c.id,
           c.rarity_tier as tier,
           p.base, p.cap, p.k,
           coalesce(rt.buyback_pct, 50) as pct,
           -- deterministic uniform in [0,1): the same card always gets the same price
           least(0.99999, ((hashtextextended(c.id, p_seed) & 4294967295)::numeric / 4294967296.0)) as u
    from public.tcg_cards c
    join params p on p.tier = c.rarity_tier
    left join public.tcg_rarity_tiers rt on rt.code = c.rarity_tier
  ), m as (
    select id, tier, round(least(cap, base * power(1.0 / (1.0 - u), k)), 2) as mkt, pct
    from b
  )
  select id, tier, mkt, greatest(1, round(mkt * pct / 100.0))::integer
  from m;
$$;

grant execute on function public.tcg_card_curve(integer) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Apply the curve to the card table
-- ---------------------------------------------------------------------------
create or replace function public.tcg_reprice_cards(p_seed integer default 20261130)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_cards int; v_before_avg numeric; v_after_avg numeric; v_max int;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select count(*), round(avg(buyback_points), 1), max(buyback_points)
    into v_cards, v_before_avg, v_max
  from public.tcg_cards;

  update public.tcg_cards c
  set market_price_thb = k.market_thb,
      buyback_points = k.buyback,
      updated_at = now()
  from public.tcg_card_curve(p_seed) k
  where k.card_id = c.id
    and coalesce(c.buyback_override, false) = false;

  select round(avg(buyback_points), 1) into v_after_avg from public.tcg_cards;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, before, after)
  values (auth.uid(), 'admin', 'reprice_cards', 'card', 'all',
          jsonb_build_object('cards', v_cards, 'avg_buyback', v_before_avg, 'max_buyback', v_max),
          jsonb_build_object('cards', v_cards, 'avg_buyback', v_after_avg, 'seed', p_seed));

  return jsonb_build_object('ok', true, 'cards', v_cards,
                            'avg_before', v_before_avg, 'avg_after', v_after_avg);
end $$;

grant execute on function public.tcg_reprice_cards(integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. True pack EV (weights × real prices, only tiers that exist in the pool)
-- ---------------------------------------------------------------------------
drop function if exists public.tcg_pack_ev_table();
create function public.tcg_pack_ev_table()
returns table(
  pack_id uuid, pack_name text, price_points integer, cards_per_pack integer,
  weighted_card_ev numeric, pack_ev numeric, payout_pct numeric
)
language sql stable security definer set search_path = public, pg_temp as $$
  with pool as (
    select pp.pack_id, c.rarity_tier as tier, avg(coalesce(c.buyback_points, 1)) as av
    from public.tcg_pack_pool pp
    join public.tcg_cards c on c.id = pp.card_id
    where coalesce(pp.is_excluded, false) = false
    group by 1, 2
  ), tiers as (
    select t.pack_id, t.tier, t.weight
    from public.tcg_pack_tiers t
    join pool p on p.pack_id = t.pack_id and p.tier = t.tier
    where t.weight > 0
  ), wsum as (
    select pack_id, sum(weight) as sw from tiers group by 1
  ), ev as (
    select pk.id, pk.name, pk.price_points as pp, pk.cards_per_pack as cpp,
           sum((t.weight / w.sw) * p.av) as per_card
    from public.tcg_packs pk
    join tiers t on t.pack_id = pk.id
    join wsum w on w.pack_id = pk.id
    join pool p on p.pack_id = t.pack_id and p.tier = t.tier
    group by pk.id, pk.name, pk.price_points, pk.cards_per_pack
  )
  select id, name, pp, cpp, round(per_card, 2), round(per_card * cpp, 2),
         round(per_card * cpp / greatest(pp, 1) * 100, 1)
  from ev;
$$;

grant execute on function public.tcg_pack_ev_table() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Price packs at EV ÷ RTP (weight tilt / draft fallback for the price ceiling)
-- ---------------------------------------------------------------------------
create or replace function public.tcg_reprice_packs_core(
  p_target numeric default 0.70,
  p_max_price integer default 6000,
  p_min_price integer default 20,
  p_apply boolean default true
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pack record; v_price int; v_ev numeric; v_target_ev numeric;
  lo numeric; hi numeric; mid numeric; i int;
  v_rows int := 0; v_tilted int := 0; v_drafted int := 0; v_total int;
  v_drafted_names text[] := '{}';
begin
  if p_target < 0.30 or p_target > 0.95 then raise exception 'INVALID_TARGET'; end if;
  if p_max_price < p_min_price then raise exception 'INVALID_PRICE_RANGE'; end if;

  drop table if exists _pack_tiers;
  create temp table _pack_tiers (pack_id uuid, tier text, weight numeric, av numeric);

  insert into _pack_tiers (pack_id, tier, weight, av)
  select t.pack_id, t.tier, t.weight, p.av
  from public.tcg_pack_tiers t
  join (select pp.pack_id, c.rarity_tier as tier, avg(coalesce(c.buyback_points, 1)) as av
        from public.tcg_pack_pool pp join public.tcg_cards c on c.id = pp.card_id
        where coalesce(pp.is_excluded, false) = false group by 1, 2) p
    on p.pack_id = t.pack_id and p.tier = t.tier
  where t.weight > 0;

  for v_pack in
    select pk.id, pk.name, pk.status, pk.cards_per_pack as cpp,
           coalesce((select sum(weight) from _pack_tiers x where x.pack_id = pk.id), 0) as sw
    from public.tcg_packs pk
    where pk.status <> 'archived'
      and exists (select 1 from _pack_tiers x where x.pack_id = pk.id)
  loop
    select sum((weight / v_pack.sw) * av) * v_pack.cpp into v_ev
    from _pack_tiers where pack_id = v_pack.id;
    if coalesce(v_ev, 0) <= 0 then continue; end if;
    v_price := round(v_ev / p_target);

    if v_price > p_max_price then
      v_target_ev := p_target * p_max_price;   -- most a ceiling-priced pack may pay out
      lo := 0; hi := 2;
      for i in 1..40 loop
        mid := (lo + hi) / 2;
        select sum(w * av) / sum(w) * v_pack.cpp into v_ev
        from (select weight * exp(-mid * av / greatest(v_target_ev, 1)) as w, av
              from _pack_tiers where pack_id = v_pack.id) s;
        if v_ev > v_target_ev then lo := mid; else hi := mid; end if;
      end loop;
      mid := (lo + hi) / 2;

      select sum(w * av) / sum(w) * v_pack.cpp into v_ev
      from (select greatest(0.001, weight * exp(-mid * av / greatest(v_target_ev, 1))) as w, av
            from _pack_tiers where pack_id = v_pack.id) s;

      if v_ev > v_target_ev * 1.15 then
        -- The pool is simply too rich for a ceiling-priced pack (a mini-set where every card is
        -- a secret rare). Selling it would be a guaranteed loss, so it leaves the shop.
        if p_apply and v_pack.status = 'active' then
          update public.tcg_packs set status = 'draft', updated_at = now() where id = v_pack.id;
        end if;
        v_drafted := v_drafted + 1;
        v_drafted_names := v_drafted_names || v_pack.name;
        continue;
      end if;

      if p_apply then
        delete from public.tcg_pack_tiers where pack_id = v_pack.id;
        insert into public.tcg_pack_tiers (pack_id, tier, weight, min_guaranteed)
        select v_pack.id, tier, round(100 * w / nullif(sum(w) over (), 0), 4), 0
        from (select tier, greatest(0.001, weight * exp(-mid * av / greatest(v_target_ev, 1))) as w
              from _pack_tiers where pack_id = v_pack.id) s;
        update public.tcg_pack_tiers t
        set weight = t.weight + (100 - (select sum(weight) from public.tcg_pack_tiers where pack_id = v_pack.id))
        where t.pack_id = v_pack.id
          and t.tier = (select tier from public.tcg_pack_tiers where pack_id = v_pack.id order by weight desc limit 1);
        v_tilted := v_tilted + 1;
      end if;
      v_price := round(v_ev / p_target);
    end if;

    v_price := greatest(p_min_price, least(p_max_price, v_price));
    if p_apply then
      update public.tcg_packs set price_points = v_price, updated_at = now() where id = v_pack.id;
    end if;
    v_rows := v_rows + 1;
  end loop;

  select count(*) into v_total from public.tcg_packs where status <> 'archived';
  return jsonb_build_object('ok', true, 'applied', p_apply, 'packs', v_rows, 'tilted', v_tilted,
                            'drafted', v_drafted, 'drafted_names', to_jsonb(v_drafted_names),
                            'packs_total', v_total, 'target_rtp', p_target, 'max_price', p_max_price);
end $$;

revoke all on function public.tcg_reprice_packs_core(numeric, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.tcg_reprice_packs_core(numeric, integer, integer, boolean) to service_role;

-- admin-facing wrapper (permission check + audit trail)
create or replace function public.tcg_reprice_packs(
  p_target numeric default 0.70,
  p_max_price integer default 6000,
  p_min_price integer default 20,
  p_apply boolean default true
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_res := public.tcg_reprice_packs_core(p_target, p_max_price, p_min_price, p_apply);
  if p_apply then
    insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, before, after)
    values (auth.uid(), 'admin', 'reprice_packs', 'pack', 'all', null, v_res);
  end if;
  return v_res;
end $$;

grant execute on function public.tcg_reprice_packs(numeric, integer, integer, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. One JSON report for the admin economy panel
-- ---------------------------------------------------------------------------
create or replace function public.tcg_economy_report(p_limit integer default 20)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with e as (select * from public.tcg_pack_ev_table()),
  hot as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', pack_name, 'price', price_points, 'ev', round(pack_ev),
      'payout_pct', payout_pct) order by payout_pct desc), '[]'::jsonb) j
    from (select * from e order by payout_pct desc limit greatest(1, least(50, p_limit))) x
  )
  select jsonb_build_object(
    'packs', (select count(*) from e),
    'avg_payout_pct', (select round(avg(payout_pct), 1) from e),
    'min_payout_pct', (select round(min(payout_pct), 1) from e),
    'max_payout_pct', (select round(max(payout_pct), 1) from e),
    'over_target', (select count(*) from e where payout_pct > 90),
    'cheapest', (select min(price_points) from e),
    'priciest', (select max(price_points) from e),
    'avg_price', (select round(avg(price_points)) from e),
    'active_packs', (select count(*) from public.tcg_packs where status = 'active'),
    'draft_packs', (select count(*) from public.tcg_packs where status = 'draft'),
    'pack_target_percent', (select value from public.tcg_settings where key = 'pack_payout_target_percent'),
    'upgrade_difficulty', (select value from public.tcg_settings where key = 'upgrade_difficulty'),
    'upgrade_max_chance', (select value from public.tcg_settings where key = 'upgrade_max_chance'),
    'upgrade_enabled', (select value from public.tcg_settings where key = 'upgrade_enabled'),
    'card_avg_buyback', (select round(avg(buyback_points), 1) from public.tcg_cards),
    'card_max_buyback', (select max(buyback_points) from public.tcg_cards),
    'cards_20k_plus', (select count(*) from public.tcg_cards where buyback_points >= 20000),
    'buyback_fee_percent', (select public.tcg_buyback_fee_percent()),
    'hot_packs', (select j from hot)
  );
$$;

grant execute on function public.tcg_economy_report(integer) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Single admin action: pack RTP + upgrade odds applied together
-- ---------------------------------------------------------------------------
create or replace function public.tcg_admin_economy_tune(
  p_pack_target integer default 70,
  p_upgrade_cap integer default 25,
  p_upgrade_difficulty integer default 50
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_upgrade jsonb; v_packs jsonb;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_pack_target < 40 or p_pack_target > 95 then
    raise exception 'PACK_TARGET_MUST_BE_40_TO_95' using errcode = '22023';
  end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by) values
    ('pack_payout_target_percent', to_jsonb(p_pack_target), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  v_upgrade := public.tcg_admin_save_upgrade_config(true, p_upgrade_cap, p_upgrade_difficulty);
  v_packs := public.tcg_reprice_packs_core(p_pack_target / 100.0, 6000, 20, true);

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'economy_tune', 'settings', 'economy',
          jsonb_build_object('pack_target', p_pack_target, 'upgrade_cap', p_upgrade_cap,
                             'upgrade_difficulty', p_upgrade_difficulty,
                             'repriced', v_packs->'packs', 'drafted', v_packs->'drafted'));

  return jsonb_build_object('ok', true, 'pack_target', p_pack_target, 'upgrade_cap', p_upgrade_cap,
                            'upgrade_difficulty', p_upgrade_difficulty, 'repriced', v_packs);
end $$;

grant execute on function public.tcg_admin_economy_tune(integer, integer, integer) to authenticated, service_role;
