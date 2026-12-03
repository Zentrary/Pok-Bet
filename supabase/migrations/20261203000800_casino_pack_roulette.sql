-- Casino pack, part 1: shared settings for the seven requested games + European Roulette.
--
-- The browser sends only bet intentions. The server validates every stake, draws the winning
-- number with the shared crypto-backed RNG, computes every payout, moves the wallet through the
-- existing stake/ledger helpers, and records the settled round. The client never decides outcomes.

-- ---------------------------------------------------------------------------
-- 1. Settings for all seven games (admin UI is added per game as each board ships)
-- ---------------------------------------------------------------------------
insert into public.tcg_settings (key, value) values
  ('roulette_enabled', 'true'::jsonb),
  ('roulette_max_stake', to_jsonb(100000)),
  ('sicbo_enabled', 'true'::jsonb),
  ('sicbo_max_stake', to_jsonb(100000)),
  ('updown_enabled', 'true'::jsonb),
  ('updown_max_stake', to_jsonb(100000)),
  ('pokdeng_enabled', 'true'::jsonb),
  ('pokdeng_max_stake', to_jsonb(100000)),
  ('videopoker_enabled', 'true'::jsonb),
  ('videopoker_max_stake', to_jsonb(100000)),
  ('bingo_enabled', 'true'::jsonb),
  ('bingo_max_stake', to_jsonb(100000)),
  ('fish_enabled', 'true'::jsonb),
  ('fish_max_stake', to_jsonb(100000))
on conflict (key) do nothing;

-- Keep historical game keys valid while allowing the new cabinets to write their rounds.
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array[
    'tradeup','casebreak','crash','exchange','mines','plinko','limbo','dice','wheel','keno',
    'coinflip','hilo','tower','blackjack','chicken','baccarat','lootbox','slot','fruit-reels',
    'roulette','sicbo','updown','pokdeng','videopoker','bingo','fish'
  ]));

-- Public read model for the new boards. Each game is clamped exactly like the other arcade games.
create or replace function public.tcg_casino_public_config()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $function$
  select jsonb_build_object(
    'roulette_enabled', public.tcg_game_enabled('roulette_enabled'),
    'roulette_max_stake', least(100000, greatest(1, public.tcg_setting_num('roulette_max_stake', 100000)))::int,
    'sicbo_enabled', public.tcg_game_enabled('sicbo_enabled'),
    'sicbo_max_stake', least(100000, greatest(1, public.tcg_setting_num('sicbo_max_stake', 100000)))::int,
    'updown_enabled', public.tcg_game_enabled('updown_enabled'),
    'updown_max_stake', least(100000, greatest(1, public.tcg_setting_num('updown_max_stake', 100000)))::int,
    'pokdeng_enabled', public.tcg_game_enabled('pokdeng_enabled'),
    'pokdeng_max_stake', least(100000, greatest(1, public.tcg_setting_num('pokdeng_max_stake', 100000)))::int,
    'videopoker_enabled', public.tcg_game_enabled('videopoker_enabled'),
    'videopoker_max_stake', least(100000, greatest(1, public.tcg_setting_num('videopoker_max_stake', 100000)))::int,
    'bingo_enabled', public.tcg_game_enabled('bingo_enabled'),
    'bingo_max_stake', least(100000, greatest(1, public.tcg_setting_num('bingo_max_stake', 100000)))::int,
    'fish_enabled', public.tcg_game_enabled('fish_enabled'),
    'fish_max_stake', least(100000, greatest(1, public.tcg_setting_num('fish_max_stake', 100000)))::int
  );
$function$;

revoke all on function public.tcg_casino_public_config() from public;
grant execute on function public.tcg_casino_public_config() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. European Roulette (single zero, 0-36)
-- ---------------------------------------------------------------------------
-- Bet shape: [{"type":"straight","value":"17","points":25}, {"type":"red","points":50}]
-- Payouts are total returns including the winning stake:
--   straight 36x · dozen/column 3x · red/black/odd/even/low/high 2x.
create or replace function public.tcg_roulette_spin(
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
  v_result integer;
  v_color text;
  v_parity text;
  v_range text;
  v_dozen text;
  v_column text;
  v_win boolean;
  v_bet_payout bigint;
  v_payout bigint := 0;
  v_won boolean;
  v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('roulette', 'roulette_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':roulette:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'roulette' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('roulette_max_stake', 100000)))::bigint;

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

    if v_type = 'straight' then
      if v_value !~ '^[0-9]+$' or v_value::integer > 36 then
        raise exception 'INVALID_BET' using errcode = '22023';
      end if;
      v_mult := 36;
    elsif v_type in ('red','black','odd','even','low','high') then
      v_value := '';
      v_mult := 2;
    elsif v_type in ('dozen1','dozen2','dozen3','column1','column2','column3') then
      v_value := '';
      v_mult := 3;
    else
      raise exception 'INVALID_BET' using errcode = '22023';
    end if;

    v_total := v_total + v_points;
    if v_total > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'value', v_value, 'points', v_points, 'multiplier', v_mult
    ));
  end loop;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_total, 'roulette', p_idem);

  v_result := public.tcg_rand_int(37) - 1;
  v_color := case
    when v_result = 0 then 'green'
    when v_result = any (array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) then 'red'
    else 'black'
  end;
  v_parity := case when v_result = 0 then 'zero' when v_result % 2 = 0 then 'even' else 'odd' end;
  v_range := case when v_result = 0 then 'zero' when v_result <= 18 then 'low' else 'high' end;
  v_dozen := case
    when v_result between 1 and 12 then 'dozen1'
    when v_result between 13 and 24 then 'dozen2'
    when v_result between 25 and 36 then 'dozen3'
    else 'zero'
  end;
  v_column := case
    when v_result = 0 then 'zero'
    else 'column' || ((v_result - 1) % 3 + 1)
  end;

  for v_bet in select value from jsonb_array_elements(v_clean) loop
    v_type := v_bet->>'type';
    v_value := v_bet->>'value';
    v_points := (v_bet->>'points')::bigint;
    v_mult := (v_bet->>'multiplier')::integer;

    v_win := case
      when v_type = 'straight' then v_value::integer = v_result
      when v_type = 'red' then v_color = 'red'
      when v_type = 'black' then v_color = 'black'
      when v_type = 'odd' then v_parity = 'odd'
      when v_type = 'even' then v_parity = 'even'
      when v_type = 'low' then v_range = 'low'
      when v_type = 'high' then v_range = 'high'
      when v_type in ('dozen1','dozen2','dozen3') then v_dozen = v_type
      when v_type in ('column1','column2','column3') then v_column = v_type
      else false
    end;
    v_bet_payout := case when v_win then v_points * v_mult else 0 end;
    v_payout := v_payout + v_bet_payout;
    v_settled := v_settled || jsonb_build_array(jsonb_build_object(
      'type', v_type, 'value', v_value, 'points', v_points, 'multiplier', v_mult,
      'won', v_win, 'payout', v_bet_payout
    ));
  end loop;

  v_won := v_payout > v_total;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'roulette', p_idem, 'roulette ' || v_result);
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'roulette', 'won', v_won,
    'stake_value', v_total, 'result', v_result, 'color', v_color,
    'bets', v_settled, 'payout_points', v_payout, 'net', v_payout - v_total
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'roulette', p_idem, v_total, v_total, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_roulette_spin(jsonb, text, boolean) from public, anon;
grant execute on function public.tcg_roulette_spin(jsonb, text, boolean) to authenticated, service_role;