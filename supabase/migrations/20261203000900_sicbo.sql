-- Casino pack, part 2: Sic Bo (three dice, multi-bet board).
--
-- The browser sends bet intentions only. The server validates every stake, rolls three independent
-- crypto-backed dice, applies the published paytable, moves the wallet and records the round.

create or replace function public.tcg_sicbo_play(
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
  v_value text;
  v_points bigint;
  v_mult integer;
  v_total bigint := 0;
  v_clean jsonb := '[]'::jsonb;
  v_settled jsonb := '[]'::jsonb;
  v_dice integer[];
  v_sum integer;
  v_counts integer[] := array[0,0,0,0,0,0,0];
  v_triple boolean;
  v_win boolean;
  v_hits integer;
  v_bet_payout bigint;
  v_payout bigint := 0;
  v_won boolean;
  v_detail jsonb;
  i integer;
  a integer;
  b integer;
begin
  v_uid := public.tcg_game_guard('sicbo', 'sicbo_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':sicbo:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'sicbo' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('sicbo_max_stake', 100000)))::bigint;

  if p_bets is null or jsonb_typeof(p_bets) <> 'array' then
    raise exception 'INVALID_BETS' using errcode = '22023';
  end if;
  if jsonb_array_length(p_bets) < 1 or jsonb_array_length(p_bets) > 60 then
    raise exception 'INVALID_BETS' using errcode = '22023';
  end if;

  for v_bet in select value from jsonb_array_elements(p_bets) loop
    v_type := lower(coalesce(v_bet->>'type', ''));
    v_value := lower(coalesce(v_bet->>'value', ''));
    v_points := case when coalesce(v_bet->>'points', '') ~ '^[0-9]+$' then (v_bet->>'points')::bigint else 0 end;

    if v_points < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
    if v_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

    if v_type in ('small','big','any_triple') then
      v_value := '';
    elsif v_type = 'total' then
      if v_value !~ '^[0-9]+$' or v_value::integer < 4 or v_value::integer > 17 then
        raise exception 'INVALID_BET' using errcode = '22023';
      end if;
    elsif v_type in ('triple','double','single') then
      if v_value !~ '^[1-6]$' then raise exception 'INVALID_BET' using errcode = '22023'; end if;
    elsif v_type = 'combo' then
      if v_value !~ '^[1-6]-[1-6]$' then raise exception 'INVALID_BET' using errcode = '22023'; end if;
      a := split_part(v_value, '-', 1)::integer;
      b := split_part(v_value, '-', 2)::integer;
      if a = b then raise exception 'INVALID_BET' using errcode = '22023'; end if;
      if a > b then v_value := b || '-' || a; end if;
    else
      raise exception 'INVALID_BET' using errcode = '22023';
    end if;

    v_total := v_total + v_points;
    if v_total > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'value', v_value, 'points', v_points
    ));
  end loop;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_total, 'sicbo', p_idem);

  v_dice := array[
    public.tcg_rand_int(6),
    public.tcg_rand_int(6),
    public.tcg_rand_int(6)
  ];
  v_sum := v_dice[1] + v_dice[2] + v_dice[3];
  for i in 1..3 loop
    v_counts[v_dice[i]] := v_counts[v_dice[i]] + 1;
  end loop;
  v_triple := v_counts[1] = 3 or v_counts[2] = 3 or v_counts[3] = 3
          or v_counts[4] = 3 or v_counts[5] = 3 or v_counts[6] = 3;

  for v_bet in select value from jsonb_array_elements(v_clean) loop
    v_type := v_bet->>'type';
    v_value := v_bet->>'value';
    v_points := (v_bet->>'points')::bigint;
    v_mult := 0;
    v_win := false;

    if v_type = 'small' then
      v_win := not v_triple and v_sum between 4 and 10;
      if v_win then v_mult := 2; end if;
    elsif v_type = 'big' then
      v_win := not v_triple and v_sum between 11 and 17;
      if v_win then v_mult := 2; end if;
    elsif v_type = 'total' then
      v_win := v_sum = v_value::integer;
      if v_win then
        v_mult := case v_sum
          when 4 then 61 when 5 then 31 when 6 then 18 when 7 then 13
          when 8 then 9 when 9 then 7 when 10 then 7 when 11 then 7
          when 12 then 7 when 13 then 9 when 14 then 13 when 15 then 18
          when 16 then 31 when 17 then 61 else 0
        end;
      end if;
    elsif v_type = 'any_triple' then
      v_win := v_triple;
      if v_win then v_mult := 31; end if;
    elsif v_type = 'triple' then
      v_win := v_triple and v_counts[v_value::integer] = 3;
      if v_win then v_mult := 181; end if;
    elsif v_type = 'double' then
      v_win := v_counts[v_value::integer] >= 2;
      if v_win then v_mult := 11; end if;
    elsif v_type = 'combo' then
      a := split_part(v_value, '-', 1)::integer;
      b := split_part(v_value, '-', 2)::integer;
      v_win := v_counts[a] > 0 and v_counts[b] > 0;
      if v_win then v_mult := 6; end if;
    elsif v_type = 'single' then
      v_hits := v_counts[v_value::integer];
      v_win := v_hits > 0;
      if v_win then v_mult := v_hits + 1; end if;
    end if;

    v_bet_payout := case when v_win then v_points * v_mult else 0 end;
    v_payout := v_payout + v_bet_payout;
    v_settled := v_settled || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'value', v_value, 'points', v_points,
      'multiplier', v_mult, 'won', v_win, 'payout', v_bet_payout
    ));
  end loop;

  v_won := v_payout > v_total;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'sicbo', p_idem, 'sicbo ' || v_sum);
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'sicbo', 'won', v_won,
    'stake_value', v_total, 'dice', to_jsonb(v_dice), 'sum', v_sum,
    'bets', v_settled, 'payout_points', v_payout, 'net', v_payout - v_total
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'sicbo', p_idem, v_total, v_total, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_sicbo_play(jsonb, text, boolean) from public, anon;
grant execute on function public.tcg_sicbo_play(jsonb, text, boolean) to authenticated, service_role;