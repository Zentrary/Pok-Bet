-- Round 61: site-wide bet limits (min 1 point, max 100,000 points in every game)
-- + Chicken Road grows from 3 difficulties to a 5-step lane ladder (6/5/4/3/2).
--
-- Bet limits live in tcg_settings (stake_min_points + <game>_max_stake) and are
-- read through tcg_stake_config(); the config function previously floored every
-- max stake at 100 and defaulted to 10,000–20,000, which is why e.g. Wheel could
-- not be staked below 100. Settings are repointed here and the function's own
-- fallbacks/clamps are aligned so a missing row can never resurrect the old caps.

update public.tcg_settings set value = '1'::jsonb where key = 'stake_min_points';
insert into public.tcg_settings (key, value)
  select 'stake_min_points', '1'::jsonb
  where not exists (select 1 from public.tcg_settings where key = 'stake_min_points');

update public.tcg_settings set value = '100000'::jsonb where key like '%\_max_stake' escape '\';

CREATE OR REPLACE FUNCTION public.tcg_stake_config()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'card_bonus_percent',  least(50, greatest(0, public.tcg_setting_num('stake_card_bonus_percent', 5))),
    'min_points',          least(1000, greatest(1, public.tcg_setting_num('stake_min_points', 1)))::int,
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
    'crash_max_stake',          least(100000, greatest(1, public.tcg_setting_num('crash_max_stake', 100000)))::int,
    'mines_enabled',            public.tcg_game_enabled('mines_enabled'),
    'mines_edge_percent',       least(20, greatest(0, public.tcg_setting_num('mines_edge_percent', 3))),
    'mines_max_stake',          least(100000, greatest(1, public.tcg_setting_num('mines_max_stake', 100000)))::int,
    'mines_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('mines_max_multiplier', 250))),
    -- CHANGED (Round 52): arcade pack knobs
    'plinko_enabled',           public.tcg_game_enabled('plinko_enabled'),
    'plinko_max_stake',         least(100000, greatest(1, public.tcg_setting_num('plinko_max_stake', 100000)))::int,
    'limbo_enabled',            public.tcg_game_enabled('limbo_enabled'),
    'limbo_edge_percent',       least(20, greatest(0, public.tcg_setting_num('limbo_edge_percent', 3))),
    'limbo_max_stake',          least(100000, greatest(1, public.tcg_setting_num('limbo_max_stake', 100000)))::int,
    'limbo_max_target',         least(1000000, greatest(2, public.tcg_setting_num('limbo_max_target', 10000))),
    'dice_enabled',             public.tcg_game_enabled('dice_enabled'),
    'dice_edge_percent',        least(20, greatest(0, public.tcg_setting_num('dice_edge_percent', 3))),
    'dice_max_stake',           least(100000, greatest(1, public.tcg_setting_num('dice_max_stake', 100000)))::int,
    'wheel_enabled',            public.tcg_game_enabled('wheel_enabled'),
    'wheel_max_stake',          least(100000, greatest(1, public.tcg_setting_num('wheel_max_stake', 100000)))::int,
    'keno_enabled',             public.tcg_game_enabled('keno_enabled'),
    'keno_max_stake',           least(100000, greatest(1, public.tcg_setting_num('keno_max_stake', 100000)))::int,
    'coinflip_enabled',         public.tcg_game_enabled('coinflip_enabled'),
    'coinflip_edge_percent',    least(20, greatest(0, public.tcg_setting_num('coinflip_edge_percent', 2))),
    'coinflip_max_stake',       least(100000, greatest(1, public.tcg_setting_num('coinflip_max_stake', 100000)))::int,
    'hilo_enabled',             public.tcg_game_enabled('hilo_enabled'),
    'hilo_edge_percent',        least(20, greatest(0, public.tcg_setting_num('hilo_edge_percent', 3))),
    'hilo_max_stake',           least(100000, greatest(1, public.tcg_setting_num('hilo_max_stake', 100000)))::int,
    'hilo_max_multiplier',      least(10000, greatest(1, public.tcg_setting_num('hilo_max_multiplier', 1000))),
    'tower_enabled',            public.tcg_game_enabled('tower_enabled'),
    'tower_edge_percent',       least(20, greatest(0, public.tcg_setting_num('tower_edge_percent', 3))),
    'tower_max_stake',          least(100000, greatest(1, public.tcg_setting_num('tower_max_stake', 100000)))::int,
    'tower_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('tower_max_multiplier', 1000))),
    'blackjack_enabled',        public.tcg_game_enabled('blackjack_enabled'),
    'blackjack_max_stake',      least(100000, greatest(1, public.tcg_setting_num('blackjack_max_stake', 100000)))::int,
    'chicken_enabled',          public.tcg_game_enabled('chicken_enabled'),
    'chicken_edge_percent',     least(20, greatest(0, public.tcg_setting_num('chicken_edge_percent', 3))),
    'chicken_max_stake',        least(100000, greatest(1, public.tcg_setting_num('chicken_max_stake', 100000)))::int,
    'chicken_max_multiplier',   least(100000, greatest(1, public.tcg_setting_num('chicken_max_multiplier', 5000))),
    'adult_required',           true
  );
$function$;

-- Chicken: five difficulties on a 6/5/4/3/2 lane ladder. In-flight rounds keep
-- the lane count stored in their state, so only the start gate changes.
CREATE OR REPLACE FUNCTION public.tcg_chicken_start(p_points bigint, p_difficulty text, p_idem text, p_legal_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_edge numeric; v_max_stake bigint; v_min bigint; v_lanes integer; v_killers integer[];
begin
  v_uid := public.tcg_game_guard('chicken', 'chicken_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':chicken:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'chicken' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'chicken');

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'chicken_edge_percent')::numeric;
  v_max_stake := (v_cfg->>'chicken_max_stake')::bigint;
  v_min := (v_cfg->>'min_points')::bigint;
  if p_difficulty is null or p_difficulty not in ('easy','normal','medium','hard','extreme') then raise exception 'INVALID_DIFFICULTY' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'chicken', p_idem);

  v_lanes := case p_difficulty when 'easy' then 6 when 'normal' then 5 when 'medium' then 4 when 'hard' then 3 else 2 end;
  select array_agg(public.tcg_rand_int(v_lanes) - 1 order by g) into v_killers
    from generate_series(1, 20) as g;

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'chicken', p_idem, p_points, v_edge,
    jsonb_build_object('killers', to_jsonb(v_killers), 'lanes', v_lanes),
    jsonb_build_object('step', 0, 'lanes', v_lanes, 'difficulty', p_difficulty,
      'path', '[]'::jsonb, 'multiplier', 1),
    false)
  returning * into v_cached;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;
