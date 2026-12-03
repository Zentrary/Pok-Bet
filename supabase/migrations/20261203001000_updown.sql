-- Casino pack, part 3: Seven Up Seven Down (two dice, three outcomes).
--
-- The browser sends only bet intentions. The server validates each 10-point-unit stake, rolls two
-- crypto-backed dice, applies the published 2.3× / 5.7× total-return paytable and settles the
-- wallet through the shared ledger helpers. Outcomes are never decided in the browser.

create or replace function public.tcg_updown_play(
  p_bets jsonb,
  p_idem text,
  p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid;
  v_cfg jsonb;
  v_min bigint;
  v_max_stake bigint;
  v_bet jsonb;
  v_type text;
  v_points bigint;
  v_mult_tenths integer;
  v_total bigint := 0;
  v_clean jsonb := '[]'::jsonb;
  v_settled jsonb := '[]'::jsonb;
  v_dice integer[];
  v_sum integer;
  v_outcome text;
  v_win boolean;
  v_bet_payout bigint;
  v_payout bigint := 0;
  v_won boolean;
  v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('updown', 'updown_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':updown:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'updown' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('updown_max_stake', 100000)))::bigint;

  if p_bets is null or jsonb_typeof(p_bets) <> 'array' then
    raise exception 'INVALID_BETS' using errcode = '22023';
  end if;
  if jsonb_array_length(p_bets) < 1 or jsonb_array_length(p_bets) > 3 then
    raise exception 'INVALID_BETS' using errcode = '22023';
  end if;

  for v_bet in select value from jsonb_array_elements(p_bets) loop
    v_type := lower(coalesce(v_bet->>'type', ''));
    v_points := case when coalesce(v_bet->>'points', '') ~ '^[0-9]+$' then (v_bet->>'points')::bigint else 0 end;

    if v_type not in ('down', 'seven', 'up') then
      raise exception 'INVALID_BET' using errcode = '22023';
    end if;
    if v_points < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
    if v_points % 10 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;
    if v_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

    v_total := v_total + v_points;
    if v_total > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'points', v_points
    ));
  end loop;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_total, 'updown', p_idem);

  v_dice := array[public.tcg_rand_int(6), public.tcg_rand_int(6)];
  v_sum := v_dice[1] + v_dice[2];
  v_outcome := case when v_sum < 7 then 'down' when v_sum > 7 then 'up' else 'seven' end;

  for v_bet in select value from jsonb_array_elements(v_clean) loop
    v_type := v_bet->>'type';
    v_points := (v_bet->>'points')::bigint;
    v_win := v_type = v_outcome;
    v_mult_tenths := case
      when not v_win then 0
      when v_type = 'seven' then 57
      else 23
    end;
    v_bet_payout := v_points * v_mult_tenths / 10;
    v_payout := v_payout + v_bet_payout;
    v_settled := v_settled || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'points', v_points,
      'multiplier', v_mult_tenths / 10.0,
      'won', v_win, 'payout', v_bet_payout
    ));
  end loop;

  v_won := v_payout > v_total;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'updown', p_idem, 'updown ' || v_sum);
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'updown', 'won', v_won,
    'stake_value', v_total, 'dice', to_jsonb(v_dice), 'sum', v_sum, 'outcome', v_outcome,
    'bets', v_settled, 'payout_points', v_payout, 'net', v_payout - v_total
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'updown', p_idem, v_total, v_total, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_updown_play(jsonb, text, boolean) from public, anon;
grant execute on function public.tcg_updown_play(jsonb, text, boolean) to authenticated, service_role;