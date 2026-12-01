-- 2026-11-30 · Round 52 · Arcade pack 1: six instant-result games (points-only).
--
-- Plinko, Limbo, Dice, Wheel, Keno and Coin Flip, modelled on the BC.Game / Stake
-- "originals" the owner picked. Every round is one RPC: guard -> stake -> crypto draw ->
-- settle -> ledger row in tcg_game_rounds, replayable by idempotency key. Plinko and
-- Keno pay from fixed tables generated so each table's expected return is 95.3-97.6%
-- (verified numerically at generation time); Limbo/Dice/Coin Flip take the shared
-- arcade edge from settings. The Wheel is the classic 15-segment skin roulette
-- (7 red / 7 black pay x2, 1 green pays x14 -> fixed 93.3% return, like CSGO500).

insert into public.tcg_settings (key, value) values
  ('plinko_enabled', '"1"'::jsonb), ('plinko_max_stake', to_jsonb(10000)),
  ('limbo_enabled', '"1"'::jsonb), ('limbo_edge_percent', to_jsonb(3)),
  ('limbo_max_stake', to_jsonb(20000)), ('limbo_max_target', to_jsonb(10000)),
  ('dice_enabled', '"1"'::jsonb), ('dice_edge_percent', to_jsonb(3)), ('dice_max_stake', to_jsonb(20000)),
  ('wheel_enabled', '"1"'::jsonb), ('wheel_max_stake', to_jsonb(10000)),
  ('keno_enabled', '"1"'::jsonb), ('keno_max_stake', to_jsonb(10000)),
  ('coinflip_enabled', '"1"'::jsonb), ('coinflip_edge_percent', to_jsonb(2)), ('coinflip_max_stake', to_jsonb(20000)),
  ('hilo_enabled', '"1"'::jsonb), ('hilo_edge_percent', to_jsonb(3)),
  ('hilo_max_stake', to_jsonb(10000)), ('hilo_max_multiplier', to_jsonb(1000)),
  ('tower_enabled', '"1"'::jsonb), ('tower_edge_percent', to_jsonb(3)),
  ('tower_max_stake', to_jsonb(10000)), ('tower_max_multiplier', to_jsonb(1000)),
  ('blackjack_enabled', '"1"'::jsonb), ('blackjack_max_stake', to_jsonb(20000)),
  ('chicken_enabled', '"1"'::jsonb), ('chicken_edge_percent', to_jsonb(3)),
  ('chicken_max_stake', to_jsonb(10000)), ('chicken_max_multiplier', to_jsonb(5000))
on conflict (key) do nothing;

-- the shared public config learns all ten arcade games (same clamps server-side)
create or replace function public.tcg_stake_config()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'card_bonus_percent',  least(50, greatest(0, public.tcg_setting_num('stake_card_bonus_percent', 5))),
    'min_points',          least(1000, greatest(1, public.tcg_setting_num('stake_min_points', 10)))::int,
    'max_value',           least(10000000, greatest(100, public.tcg_setting_num('stake_max_value', 100000)))::int,
    'daily_rounds',        least(10000, greatest(1, public.tcg_setting_num('game_daily_limit_rounds', 300)))::int,
    'exchange_to_points_bonus', least(50, greatest(0, public.tcg_setting_num('exchange_card_to_points_bonus', 5))),
    'exchange_to_card_fee',     least(50, greatest(0, public.tcg_setting_num('exchange_points_to_card_fee', 8))),
    'tradeup_fee_percent',      least(50, greatest(0, public.tcg_setting_num('tradeup_fee_percent', 10))),
    'tradeup_enabled',          public.tcg_game_enabled('tradeup_enabled'),
    'casebreak_enabled',        public.tcg_game_enabled('casebreak_enabled'),
    'casebreak_edge_percent',   least(50, greatest(0, public.tcg_setting_num('casebreak_edge_percent', 12))),
    'casebreak_max_cards',      least(200, greatest(5, public.tcg_setting_num('casebreak_max_cards', 50)))::int,
    'crash_enabled',            public.tcg_game_enabled('crash_enabled'),
    'crash_edge_percent',       least(20, greatest(0, public.tcg_setting_num('crash_edge_percent', 3))),
    'crash_max_multiplier',     least(100, greatest(2, public.tcg_setting_num('crash_max_multiplier', 25))),
    'crash_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('crash_max_stake', 20000)))::int,
    'mines_enabled',            public.tcg_game_enabled('mines_enabled'),
    'mines_edge_percent',       least(20, greatest(0, public.tcg_setting_num('mines_edge_percent', 3))),
    'mines_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('mines_max_stake', 10000)))::int,
    'mines_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('mines_max_multiplier', 250))),
    -- CHANGED (Round 52): arcade pack knobs
    'plinko_enabled',           public.tcg_game_enabled('plinko_enabled'),
    'plinko_max_stake',         least(10000000, greatest(100, public.tcg_setting_num('plinko_max_stake', 10000)))::int,
    'limbo_enabled',            public.tcg_game_enabled('limbo_enabled'),
    'limbo_edge_percent',       least(20, greatest(0, public.tcg_setting_num('limbo_edge_percent', 3))),
    'limbo_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('limbo_max_stake', 20000)))::int,
    'limbo_max_target',         least(1000000, greatest(2, public.tcg_setting_num('limbo_max_target', 10000))),
    'dice_enabled',             public.tcg_game_enabled('dice_enabled'),
    'dice_edge_percent',        least(20, greatest(0, public.tcg_setting_num('dice_edge_percent', 3))),
    'dice_max_stake',           least(10000000, greatest(100, public.tcg_setting_num('dice_max_stake', 20000)))::int,
    'wheel_enabled',            public.tcg_game_enabled('wheel_enabled'),
    'wheel_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('wheel_max_stake', 10000)))::int,
    'keno_enabled',             public.tcg_game_enabled('keno_enabled'),
    'keno_max_stake',           least(10000000, greatest(100, public.tcg_setting_num('keno_max_stake', 10000)))::int,
    'coinflip_enabled',         public.tcg_game_enabled('coinflip_enabled'),
    'coinflip_edge_percent',    least(20, greatest(0, public.tcg_setting_num('coinflip_edge_percent', 2))),
    'coinflip_max_stake',       least(10000000, greatest(100, public.tcg_setting_num('coinflip_max_stake', 20000)))::int,
    'hilo_enabled',             public.tcg_game_enabled('hilo_enabled'),
    'hilo_edge_percent',        least(20, greatest(0, public.tcg_setting_num('hilo_edge_percent', 3))),
    'hilo_max_stake',           least(10000000, greatest(100, public.tcg_setting_num('hilo_max_stake', 10000)))::int,
    'hilo_max_multiplier',      least(10000, greatest(1, public.tcg_setting_num('hilo_max_multiplier', 1000))),
    'tower_enabled',            public.tcg_game_enabled('tower_enabled'),
    'tower_edge_percent',       least(20, greatest(0, public.tcg_setting_num('tower_edge_percent', 3))),
    'tower_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('tower_max_stake', 10000)))::int,
    'tower_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('tower_max_multiplier', 1000))),
    'blackjack_enabled',        public.tcg_game_enabled('blackjack_enabled'),
    'blackjack_max_stake',      least(10000000, greatest(100, public.tcg_setting_num('blackjack_max_stake', 20000)))::int,
    'chicken_enabled',          public.tcg_game_enabled('chicken_enabled'),
    'chicken_edge_percent',     least(20, greatest(0, public.tcg_setting_num('chicken_edge_percent', 3))),
    'chicken_max_stake',        least(10000000, greatest(100, public.tcg_setting_num('chicken_max_stake', 10000)))::int,
    'chicken_max_multiplier',   least(100000, greatest(1, public.tcg_setting_num('chicken_max_multiplier', 5000))),
    'adult_required',           true
  );
$$;

-- the shared rounds ledger learns the ten new game names
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds
  add constraint tcg_game_rounds_game_check
  check (game in ('tradeup','casebreak','crash','exchange','mines',
                  'plinko','limbo','dice','wheel','keno','coinflip',
                  'hilo','tower','blackjack','chicken'));

-- ---------------------------------------------------------------------------
-- Paytables (internal, no client grants). Plinko index = bin (1-based in SQL),
-- Keno index = hits + 1.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_plinko_table(p_rows integer, p_risk text)
returns numeric[] language sql immutable set search_path = public, pg_temp as $$
  select case p_risk
    when 'low' then case p_rows
      when 8 then array[5.9, 2.1, 1.1, 0.8, 0.7, 0.8, 1.1, 2.1, 5.9]::numeric[]
      when 9 then array[8, 2.8, 1.4, 0.9, 0.7, 0.7, 0.9, 1.4, 2.8, 8]::numeric[]
      when 10 then array[10, 3.4, 1.7, 1, 0.8, 0.7, 0.8, 1, 1.7, 3.4, 10]::numeric[]
      when 11 then array[14, 4.6, 2.1, 1.2, 0.8, 0.8, 0.7, 0.8, 1.2, 2.1, 4.6, 14]::numeric[]
      when 12 then array[19, 5.9, 2.6, 1.4, 1, 0.7, 0.8, 0.7, 1, 1.4, 2.6, 5.9, 19]::numeric[]
      when 13 then array[27, 8.1, 3.4, 1.8, 1.1, 0.8, 0.7, 0.7, 0.8, 1.1, 1.8, 3.4, 8.1, 27]::numeric[]
      when 14 then array[37, 10, 4.2, 2.2, 1.3, 0.9, 0.7, 0.8, 0.7, 0.9, 1.3, 2.2, 4.2, 10, 37]::numeric[]
      when 15 then array[51, 13, 5.5, 2.7, 1.6, 1, 0.8, 0.7, 0.7, 0.8, 1, 1.6, 2.7, 5.5, 13, 51]::numeric[]
      when 16 then array[70, 18, 7.1, 3.4, 1.9, 1.2, 0.9, 0.7, 0.7, 0.7, 0.9, 1.2, 1.9, 3.4, 7.1, 18, 70]::numeric[]
      else null end
    when 'med' then case p_rows
      when 8 then array[11, 2.7, 1.1, 0.7, 0.6, 0.7, 1.1, 2.7, 11]::numeric[]
      when 9 then array[18, 3.9, 1.4, 0.8, 0.6, 0.6, 0.8, 1.4, 3.9, 18]::numeric[]
      when 10 then array[28, 5.7, 2, 1, 0.6, 0.6, 0.6, 1, 2, 5.7, 28]::numeric[]
      when 11 then array[44, 8.3, 2.7, 1.2, 0.7, 0.6, 0.6, 0.7, 1.2, 2.7, 8.3, 44]::numeric[]
      when 12 then array[71, 12, 3.8, 1.6, 0.9, 0.6, 0.5, 0.6, 0.9, 1.6, 3.8, 12, 71]::numeric[]
      when 13 then array[109, 18, 5.1, 2, 1, 0.7, 0.7, 0.5, 0.7, 1, 2, 5.1, 18, 109]::numeric[]
      when 14 then array[177, 27, 7.5, 2.8, 1.4, 0.8, 0.6, 0.5, 0.6, 0.8, 1.4, 2.8, 7.5, 27, 177]::numeric[]
      when 15 then array[278, 41, 10, 3.8, 1.7, 1, 0.7, 0.5, 0.5, 0.7, 1, 1.7, 3.8, 10, 41, 278]::numeric[]
      when 16 then array[432, 62, 15, 5.1, 2.2, 1.2, 0.8, 0.6, 0.5, 0.6, 0.8, 1.2, 2.2, 5.1, 15, 62, 432]::numeric[]
      else null end
    when 'high' then case p_rows
      when 8 then array[24, 3.5, 1, 0.5, 0.4, 0.5, 1, 3.5, 24]::numeric[]
      when 9 then array[43, 5.5, 1.5, 0.6, 0.4, 0.4, 0.6, 1.5, 5.5, 43]::numeric[]
      when 10 then array[72, 8.4, 2, 0.8, 0.4, 0.5, 0.4, 0.8, 2, 8.4, 72]::numeric[]
      when 11 then array[131, 14, 3.1, 1.1, 0.5, 0.4, 0.4, 0.5, 1.1, 3.1, 14, 131]::numeric[]
      when 12 then array[231, 22, 4.7, 1.5, 0.7, 0.4, 0.4, 0.4, 0.7, 1.5, 4.7, 22, 231]::numeric[]
      when 13 then array[406, 37, 7, 2.1, 0.9, 0.5, 0.4, 0.3, 0.5, 0.9, 2.1, 7, 37, 406]::numeric[]
      when 14 then array[757, 65, 11, 3.1, 1.2, 0.6, 0.4, 0.3, 0.4, 0.6, 1.2, 3.1, 11, 65, 757]::numeric[]
      when 15 then array[1000, 112, 18, 4.6, 1.6, 0.8, 0.5, 0.3, 0.3, 0.5, 0.8, 1.6, 4.6, 18, 112, 1000]::numeric[]
      when 16 then array[1000, 196, 30, 7.1, 2.4, 1, 0.6, 0.4, 0.3, 0.4, 0.6, 1, 2.4, 7.1, 30, 196, 1000]::numeric[]
      else null end
    else null end;
$$;

create or replace function public.tcg_keno_table(p_spots integer)
returns numeric[] language sql immutable set search_path = public, pg_temp as $$
  select case p_spots
    when 1 then array[0, 3.9]::numeric[]
    when 2 then array[0, 1, 10]::numeric[]
    when 3 then array[0, 0, 3.7, 37.5]::numeric[]
    when 4 then array[0, 0, 1.6, 9.8, 105]::numeric[]
    when 5 then array[0, 0, 0.9, 4, 28, 350]::numeric[]
    when 6 then array[0, 0, 0.6, 2.1, 11, 88, 1305]::numeric[]
    when 7 then array[0, 0, 0, 1.6, 6.5, 38.5, 355, 6455]::numeric[]
    when 8 then array[0, 0, 0, 1.1, 3.6, 17.5, 120, 1370, 10000]::numeric[]
    when 9 then array[0, 0, 0, 0.8, 2.3, 9.3, 52, 440, 6245, 10000]::numeric[]
    when 10 then array[0, 0, 0, 0.7, 1.5, 5.4, 26, 175, 1890, 10000, 10000]::numeric[]
    else null end;
$$;

-- ---------------------------------------------------------------------------
-- Plinko: drop a ball through `rows` peg rows; the path is drawn server-side and
-- returned so the client animates exactly the committed route.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_plinko_play(
  p_points bigint, p_rows integer, p_risk text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_path integer[]; v_bin integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('plinko', 'plinko_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':plinko:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'plinko' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'plinko_max_stake')::bigint;
  if p_rows is null or p_rows < 8 or p_rows > 16 then raise exception 'INVALID_ROWS' using errcode = '22023'; end if;
  if p_risk is null or p_risk not in ('low','med','high') then raise exception 'INVALID_RISK' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'plinko', p_idem);

  select array_agg(d order by g) into v_path
    from (select g, (public.tcg_rand_int(2) - 1) as d from generate_series(1, p_rows) as g) s;
  v_bin := (select coalesce(sum(x), 0)::integer from unnest(v_path) as x);
  v_mult := (public.tcg_plinko_table(p_rows, p_risk))[v_bin + 1];
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'plinko', p_idem, 'plinko x' || v_mult);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'plinko', 'won', v_payout > p_points,
    'stake_value', p_points, 'rows', p_rows, 'risk', p_risk, 'path', to_jsonb(v_path),
    'bin', v_bin, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'plinko', p_idem, p_points, p_points, 0, v_payout, v_payout,
    v_payout > p_points, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- Limbo: pick a target multiplier; the server draws a result from the same
-- distribution as Crash (P(result >= t) = (1 - edge) / t). Win pays stake x target.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_limbo_play(
  p_points bigint, p_target numeric, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_edge numeric; v_max_target numeric;
  v_u numeric; v_result numeric; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('limbo', 'limbo_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':limbo:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'limbo' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'limbo_max_stake')::bigint;
  v_edge := (v_cfg->>'limbo_edge_percent')::numeric;
  v_max_target := (v_cfg->>'limbo_max_target')::numeric;
  p_target := floor(coalesce(p_target, 0) * 100) / 100;
  if p_target < 1.01 or p_target > v_max_target then raise exception 'INVALID_TARGET' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'limbo', p_idem);

  v_u := public.tcg_rand_int(100000000)::numeric / 100000000;
  v_result := least(1000000, floor(((1 - v_edge / 100) / v_u) * 100) / 100);
  v_won := v_result >= p_target;
  v_payout := case when v_won then floor(p_points * p_target) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'limbo', p_idem, 'limbo x' || p_target);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'limbo', 'won', v_won,
    'stake_value', p_points, 'target', p_target, 'result', v_result,
    'multiplier', case when v_won then p_target else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'limbo', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- Dice: choose a win chance (%); roll 0.00-99.99 under it to win
-- stake x (100 / chance) x (1 - edge).
-- ---------------------------------------------------------------------------
create or replace function public.tcg_dice_play(
  p_points bigint, p_chance numeric, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_edge numeric;
  v_roll numeric; v_mult numeric; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('dice', 'dice_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':dice:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'dice' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'dice_max_stake')::bigint;
  v_edge := (v_cfg->>'dice_edge_percent')::numeric;
  p_chance := floor(coalesce(p_chance, 0) * 100) / 100;
  if p_chance < 1 or p_chance > 95 then raise exception 'INVALID_CHANCE' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'dice', p_idem);

  v_roll := (public.tcg_rand_int(10000) - 1)::numeric / 100;
  v_mult := round((100 / p_chance) * (1 - v_edge / 100), 4);
  v_won := v_roll < p_chance;
  v_payout := case when v_won then floor(p_points * v_mult) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'dice', p_idem, 'dice x' || v_mult);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'dice', 'won', v_won,
    'stake_value', p_points, 'chance', p_chance, 'roll', v_roll,
    'multiplier', case when v_won then v_mult else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'dice', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- Wheel: 15 segments - odd red, even black (x2 each), segment 15 green (x14).
-- ---------------------------------------------------------------------------
create or replace function public.tcg_wheel_play(
  p_points bigint, p_color text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_seg integer; v_color text; v_mult numeric; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('wheel', 'wheel_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':wheel:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'wheel' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'wheel_max_stake')::bigint;
  if p_color is null or p_color not in ('red','black','green') then raise exception 'INVALID_COLOR' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'wheel', p_idem);

  v_seg := public.tcg_rand_int(15);
  v_color := case when v_seg = 15 then 'green' when v_seg % 2 = 1 then 'red' else 'black' end;
  v_mult := case v_color when 'green' then 14 else 2 end;
  v_won := v_color = p_color;
  v_payout := case when v_won then floor(p_points * v_mult) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'wheel', p_idem, 'wheel ' || v_color || ' x' || v_mult);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'wheel', 'won', v_won,
    'stake_value', p_points, 'choice', p_color, 'segment', v_seg, 'color', v_color,
    'multiplier', case when v_won then v_mult else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'wheel', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- Keno: pick 1-10 numbers of 40; the server draws 10; hits pay from the table.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_keno_play(
  p_points bigint, p_picks integer[], p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_draw integer[]; v_hits integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('keno', 'keno_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':keno:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'keno' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'keno_max_stake')::bigint;
  if p_picks is null or cardinality(p_picks) < 1 or cardinality(p_picks) > 10 then
    raise exception 'INVALID_PICKS' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_picks) as x where x < 1 or x > 40) then
    raise exception 'INVALID_PICKS' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_picks) as x) <> cardinality(p_picks) then
    raise exception 'INVALID_PICKS' using errcode = '22023';
  end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'keno', p_idem);

  select array_agg(n) into v_draw
    from (select n from generate_series(1, 40) as n
          order by public.tcg_rand_int(1000000) limit 10) s;
  v_hits := (select count(*)::integer from unnest(p_picks) as x where x = any (v_draw));
  v_mult := (public.tcg_keno_table(cardinality(p_picks)))[v_hits + 1];
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'keno', p_idem, 'keno ' || v_hits || ' hits x' || v_mult);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'keno', 'won', v_payout > p_points,
    'stake_value', p_points, 'picks', to_jsonb(p_picks), 'draw', to_jsonb(v_draw),
    'hits', v_hits, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'keno', p_idem, p_points, p_points, 0, v_payout, v_payout,
    v_payout > p_points, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- Coin Flip: heads or tails against the house, pays stake x 2 x (1 - edge).
-- ---------------------------------------------------------------------------
create or replace function public.tcg_coinflip_play(
  p_points bigint, p_side text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_edge numeric;
  v_flip text; v_mult numeric; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('coinflip', 'coinflip_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':coinflip:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'coinflip' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'coinflip_max_stake')::bigint;
  v_edge := (v_cfg->>'coinflip_edge_percent')::numeric;
  if p_side is null or p_side not in ('heads','tails') then raise exception 'INVALID_SIDE' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'coinflip', p_idem);

  v_flip := case when public.tcg_rand_int(2) = 1 then 'heads' else 'tails' end;
  v_mult := round(2 * (1 - v_edge / 100), 4);
  v_won := v_flip = p_side;
  v_payout := case when v_won then floor(p_points * v_mult) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'coinflip', p_idem, 'coinflip x' || v_mult);
  end if;

  v_detail := jsonb_build_object('ok', true, 'game', 'coinflip', 'won', v_won,
    'stake_value', p_points, 'choice', p_side, 'flip', v_flip,
    'multiplier', case when v_won then v_mult else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'coinflip', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- RPC grants: clients may execute the six play entry points, nothing internal
revoke all on function public.tcg_plinko_table(integer, text) from public, anon, authenticated;
revoke all on function public.tcg_keno_table(integer) from public, anon, authenticated;
revoke all on function public.tcg_plinko_play(bigint, integer, text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_limbo_play(bigint, numeric, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_dice_play(bigint, numeric, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_wheel_play(bigint, text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_keno_play(bigint, integer[], text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_coinflip_play(bigint, text, text, boolean) from public, anon, authenticated;
grant execute on function public.tcg_plinko_play(bigint, integer, text, text, boolean) to authenticated;
grant execute on function public.tcg_limbo_play(bigint, numeric, text, boolean) to authenticated;
grant execute on function public.tcg_dice_play(bigint, numeric, text, boolean) to authenticated;
grant execute on function public.tcg_wheel_play(bigint, text, text, boolean) to authenticated;
grant execute on function public.tcg_keno_play(bigint, integer[], text, boolean) to authenticated;
grant execute on function public.tcg_coinflip_play(bigint, text, text, boolean) to authenticated;
