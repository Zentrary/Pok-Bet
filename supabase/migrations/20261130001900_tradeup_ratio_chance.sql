-- 2026-11-30 · Round 54 · Trade-Up odds follow the skin-upgrader model (owner request)
--
-- The old board showed a flat `100 − tradeup_fee_percent` no matter what the player fed
-- the forge — feed it five commons or five chase cards, the dial read 90% either way.
-- Skin upgraders (Hellcase, Clash.gg, Key-Drop et al.) work differently: the win chance
-- is the value ratio — stake ÷ target × (100 − house edge) — so the dial climbs a point
-- at a time as better cards go in, and never above the cap the operator sets.
--
-- New model, server-authoritative exactly like the client mirror in tradeup-game.tsx:
--   target  = median buyback of the NEXT tier's catalogue (the "typical" card you climb
--             to — keyed per next tier, published to the board as tradeup_tier_values)
--   chance  = clamp( round(stake / target × (100 − fee%), 2), 2, tradeup_max_chance% )
--   roll    = random() * 100 < chance  (2-dp resolution, so 12.34% is really 12.34%)
--   reward  = one card of the next tier, weighted around that same target value, so the
--             expected return is chance × target ≈ stake × (100 − fee%) as the formula
--             promises — the flat-chance era quietly paid stake value back either way.
--
-- New setting `tradeup_max_chance_percent` (default 90 — today's displayed ceiling, so
-- adopting this migration does not move any odds until the operator retunes it; the
-- operator asked for "max means max": set it to 70 and the dial can never pass 70%).
-- `tradeup_fee_percent` keeps its registry meaning ("house edge off a fair ratio").
-- CREATE OR REPLACE preserves every existing grant.

-- 1) New cap setting
insert into public.tcg_settings (key, value)
values ('tradeup_max_chance_percent', to_jsonb(90))
on conflict (key) do nothing;

-- 2) Shared median helper: what a "typical" card of a tier is worth right now.
create or replace function public.tcg_tier_typical_value(p_tier text)
returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select percentile_cont(0.5) within group (order by c.buyback_points)::bigint
       from public.tcg_cards c
      where c.rarity_tier = p_tier and coalesce(c.buyback_points, 0) > 0),
    0);
$$;
revoke all on function public.tcg_tier_typical_value(text) from public, anon, authenticated;

-- 3) Pay-table snapshot for the board: typical value of the tier you climb TO,
--    keyed by the tier you trade UP FROM (same convention as tradeup_tier_caps).
create or replace function public.tcg_games_public_config()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare v_uid uuid := auth.uid(); v_confirmed timestamptz; v_cfg jsonb; v_caps jsonb; v_targets jsonb;
begin
  v_cfg := public.tcg_stake_config();
  if v_uid is not null then
    select p.adult_confirmed_at into v_confirmed from public.tcg_profiles p where p.id = v_uid;
  end if;
  select jsonb_object_agg(from_tier, mx) into v_caps from (
    select t.from_tier, max(coalesce(c.buyback_points, 0)) as mx
    from (values ('common','uncommon'),('uncommon','rare'),('rare','ultra'),
                 ('ultra','illustration'),('illustration','secret')) as t(from_tier, to_tier)
    join public.tcg_cards c on c.rarity_tier = t.to_tier
    group by t.from_tier
  ) s;
  select jsonb_object_agg(from_tier, tv) into v_targets from (
    select t.from_tier, greatest(1, public.tcg_tier_typical_value(t.to_tier)) as tv
    from (values ('common','uncommon'),('uncommon','rare'),('rare','ultra'),
                 ('ultra','illustration'),('illustration','secret')) as t(from_tier, to_tier)
    group by t.from_tier, t.to_tier
  ) s;
  return v_cfg || jsonb_build_object('adult_confirmed', v_confirmed is not null,
                                     'tradeup_tier_caps', coalesce(v_caps, '{}'::jsonb),
                                     'tradeup_tier_values', coalesce(v_targets, '{}'::jsonb),
                                     'tradeup_max_chance', least(95, greatest(1,
                                       public.tcg_setting_num('tradeup_max_chance_percent', 90))));
end $function$;

-- 4) The round itself: ratio odds, decimal roll, reward anchored to the tier's
--    typical value instead of the player's stake.
create or replace function public.tcg_tradeup(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached jsonb; v_quote jsonb;
  v_tiers text[]; v_tier text; v_stake bigint; v_chance numeric;
  v_next_tier text; v_candidates integer; v_won boolean; v_payout bigint;
  v_card public.tcg_cards; v_granted jsonb; v_result jsonb; v_round_id uuid;
  v_tier_order text[] := array['common','uncommon','rare','ultra','illustration','secret'];
  v_idx int;
  v_tier_max bigint; -- best card the target tier can return
  v_target bigint;   -- typical (median) value of the target tier: the ratio's denominator
  v_fee numeric; v_cap numeric;
begin
  v_uid := public.tcg_game_guard('tradeup', 'tradeup_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':tradeup:' || p_idem, 0));

  select r.detail into v_cached from public.tcg_game_rounds r
    where r.user_id = v_uid and r.game = 'tradeup' and r.idempotency_key = p_idem;
  if v_cached is not null then return v_cached; end if;

  v_cfg := public.tcg_stake_config();
  if coalesce(cardinality(p_vault_ids), 0) = 0 then raise exception 'NO_CARDS' using errcode = '22023'; end if;
  if cardinality(p_vault_ids) > 20 then raise exception 'TOO_MANY_CARDS' using errcode = '22023'; end if;

  -- cards-only game — a points stake is refused before anything is priced or consumed.
  if coalesce(p_points, 0) <> 0 then raise exception 'POINTS_NOT_ALLOWED' using errcode = '22023'; end if;

  select array_agg(distinct coalesce(v.rarity_tier, 'common')) into v_tiers
    from public.tcg_vault_items v
    where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault';
  if coalesce(cardinality(v_tiers), 0) = 0 then raise exception 'CARDS_UNAVAILABLE' using errcode = '22023'; end if;
  if cardinality(v_tiers) > 1 then raise exception 'MIXED_TIERS' using errcode = '22023'; end if;
  if (select count(*) from public.tcg_vault_items v
       where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault')
     <> cardinality(p_vault_ids) then
    raise exception 'CARDS_UNAVAILABLE' using errcode = '22023';
  end if;
  v_tier := v_tiers[1];
  v_idx := array_position(v_tier_order, v_tier);
  if v_idx is null or v_idx >= array_length(v_tier_order, 1) then
    raise exception 'TOP_TIER' using errcode = '22023';
  end if;
  v_next_tier := v_tier_order[v_idx + 1];

  select count(*) into v_candidates from public.tcg_cards c where c.rarity_tier = v_next_tier;
  if v_candidates = 0 then raise exception 'NO_TARGETS_IN_TIER' using errcode = '22023'; end if;

  v_quote := public.tcg_stake_quote(p_vault_ids, p_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_stake := (v_quote->>'stake_value')::bigint;

  -- CHANGED (Round 54): ratio odds, the skin-upgrader way. The fee is once again just the
  -- house edge, and the operator's max-chance setting is the hard ceiling.
  v_fee := coalesce((v_cfg->>'tradeup_fee_percent')::numeric, 10);
  v_cap := least(95, greatest(1, public.tcg_setting_num('tradeup_max_chance_percent', 90)));
  v_target := greatest(1, public.tcg_tier_typical_value(v_next_tier));
  v_chance := greatest(2, least(v_cap, round(v_stake::numeric / v_target * (100 - v_fee), 2)));

  -- The reward is one card of the next tier, so a stake above the best card that tier
  -- holds can only lose value. Refuse it before consuming anything.
  select max(coalesce(c.buyback_points, 0)) into v_tier_max
    from public.tcg_cards c where c.rarity_tier = v_next_tier;
  if v_stake > v_tier_max then
    raise exception 'STAKE_ABOVE_TIER' using errcode = '22023';
  end if;

  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'tradeup', p_idem);

  -- decimal-resolution roll: the displayed 12.34% really is 12.34%
  v_won := (random() * 100) < v_chance;
  if v_won then
    -- the prize draw now anchors to the tier's typical value (the same number the odds
    -- were priced on), not to whatever the player happened to stake
    select c.* into v_card from public.tcg_cards c
      where c.rarity_tier = v_next_tier
      order by abs(coalesce(c.buyback_points, 0) - v_target) + random() * greatest(1, v_target) * 1.5
      limit 1;
    v_granted := public.tcg_grant_card(v_uid, v_card.id);
    v_payout := coalesce((v_granted->>'buyback_points')::bigint, 0);
  else
    v_card := null; v_granted := null; v_payout := 0;
  end if;

  v_result := jsonb_build_object(
    'ok', true, 'game', 'tradeup', 'won', v_won,
    'chance_percent', v_chance, 'tier_from', v_tier, 'tier_to', v_next_tier,
    'target_value', v_target,
    'stake_value', v_stake, 'card_value', (v_quote->>'card_value')::bigint,
    'points_in', coalesce(p_points, 0), 'cards_in', cardinality(p_vault_ids),
    'payout_value', v_payout, 'payout_points', v_payout,
    'tier_max', v_tier_max,
    'card', case when v_card.id is null then null else jsonb_build_object(
      'id', v_card.id, 'card_name', v_card.name, 'tier', v_card.rarity_tier,
      'image_small', v_card.image_small, 'image_large', v_card.image_large,
      'value', v_payout) end,
    'vault_item', v_granted,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid)
  );

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_uid, 'tradeup', p_idem, v_stake, coalesce(p_points, 0), cardinality(p_vault_ids),
    v_payout, v_payout, v_won, v_result)
  returning id into v_round_id;

  return v_result || jsonb_build_object('round_id', v_round_id);
end $function$;
