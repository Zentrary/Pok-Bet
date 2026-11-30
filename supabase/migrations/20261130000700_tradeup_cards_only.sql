-- 2026-11-30 · Round 43 · Trade-Up is cards-only (owner request)
--
-- The Trade-Up board no longer offers a points top-up: a round is paid for with cards alone,
-- and the tier is auto-detected from the cards picked. The client already sends p_points = 0,
-- but the RPC would still honour a hand-crafted points stake, which would also re-open the
-- over-tier drain the STAKE_ABOVE_TIER guard was added to close. Refuse points server-side.
--
-- Everything else is byte-identical to the live function (migration 20261130000500): same
-- odds source (100 − tradeup_fee_percent, clamped 5..92), same tier cap, same reward draw.
-- CREATE OR REPLACE preserves the existing EXECUTE grants.

create or replace function public.tcg_tradeup(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached jsonb; v_quote jsonb;
  v_tiers text[]; v_tier text; v_stake bigint; v_chance numeric; v_roll int;
  v_next_tier text; v_candidates integer; v_won boolean; v_payout bigint;
  v_card public.tcg_cards; v_granted jsonb; v_result jsonb; v_round_id uuid;
  v_tier_order text[] := array['common','uncommon','rare','ultra','illustration','secret'];
  v_idx int;
  v_tier_max bigint; -- best card the target tier can return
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

  -- CHANGED (Round 43): cards-only game — a points stake is refused before anything is priced
  -- or consumed. The board does not offer points for this game any more.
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

  -- The UI shows 100 − tradeup_fee_percent clamped to 5..92; use the same source and clamp so
  -- the displayed chance is the rolled chance. fee=10 → 90.
  v_chance := greatest(5, least(92, 100 - coalesce((v_cfg->>'tradeup_fee_percent')::numeric, 10)));

  -- The reward is one card of the next tier, so a stake above the best card that tier holds
  -- can only lose value. Refuse it before consuming anything.
  select max(coalesce(c.buyback_points, 0)) into v_tier_max
    from public.tcg_cards c where c.rarity_tier = v_next_tier;
  if v_stake > v_tier_max then
    raise exception 'STAKE_ABOVE_TIER' using errcode = '22023';
  end if;

  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'tradeup', p_idem);

  v_roll := public.tcg_rand_int(100);
  v_won := (v_roll <= v_chance);
  if v_won then
    select c.* into v_card from public.tcg_cards c
      where c.rarity_tier = v_next_tier
      order by abs(coalesce(c.buyback_points, 0) - v_stake) + random() * greatest(1, v_stake) * 1.5
      limit 1;
    v_granted := public.tcg_grant_card(v_uid, v_card.id);
    v_payout := coalesce((v_granted->>'buyback_points')::bigint, 0);
  else
    v_card := null; v_granted := null; v_payout := 0;
  end if;

  v_result := jsonb_build_object(
    'ok', true, 'game', 'tradeup', 'won', v_won,
    'chance_percent', v_chance, 'tier_from', v_tier, 'tier_to', v_next_tier,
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
