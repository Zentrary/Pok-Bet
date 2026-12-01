-- Round 53 (item 2): the economy report counted ARCHIVED packs in pack EV.
--
-- "Celebrations Classic Collection" (set cel25cc: 25 chase reprints, average
-- buyback ~12,338/card, 10 cards/pack -> EV ~123,384) can never be priced at or
-- under the 6,000-point cap: tcg_reprice_packs_core tilts its weights as far as
-- maths allows and still has to draft it. It sits in draft, unsellable, yet
-- tcg_pack_ev_table() included every pack regardless of status, so the admin
-- economy panel warned "1 pack pays back over 90%" forever (actual: 2,056%)
-- and the pack could not be fixed from the UI.
--
-- Fix: archive that pack (data change, applied alongside this migration) and
-- scope the EV table to packs that can still reach the shop (active + draft),
-- matching the scope tcg_reprice_packs_core itself uses (status <> 'archived').
-- Draft packs keep counting on purpose: the warning exists so an operator sees
-- an over-paying pack BEFORE activating it.

create or replace function public.tcg_pack_ev_table()
returns table(pack_id uuid, pack_name text, price_points integer, cards_per_pack integer, weighted_card_ev numeric, pack_ev numeric, payout_pct numeric)
language sql stable security definer set search_path = public, pg_temp as $function$
  with pool as (
    select pp.pack_id, c.rarity_tier as tier, avg(coalesce(c.buyback_points, 1)) as av
    from public.tcg_pack_pool pp join public.tcg_cards c on c.id = pp.card_id
    where coalesce(pp.is_excluded, false) = false group by 1, 2
  ), tiers as (
    select t.pack_id, t.tier, t.weight from public.tcg_pack_tiers t
    join pool p on p.pack_id = t.pack_id and p.tier = t.tier where t.weight > 0
  ), wsum as (select pack_id, sum(weight) as sw from tiers group by 1),
  ev as (
    select pk.id, pk.name, pk.price_points as pp, pk.cards_per_pack as cpp,
           sum((t.weight / w.sw) * p.av) as per_card
    from public.tcg_packs pk
    join tiers t on t.pack_id = pk.id
    join wsum w on w.pack_id = pk.id
    join pool p on p.pack_id = t.pack_id and p.tier = t.tier
    where pk.status <> 'archived'
    group by pk.id, pk.name, pk.price_points, pk.cards_per_pack
  )
  select id, name, pp, cpp, round(per_card, 2), round(per_card * cpp, 2),
         round(per_card * cpp / greatest(pp, 1) * 100, 1)
  from ev;
$function$;
