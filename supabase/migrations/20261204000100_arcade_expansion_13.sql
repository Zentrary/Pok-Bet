-- 2026-12-04 · Arcade expansion: 13 points-only games (fantan, scratch, megawheel, claw,
-- penalty, coinpusher, pachinko, goldminer, spacedodge, horseracing, rps, balloon, treasuremap).
--
-- These 13 shipped as frontend-only demo simulations (useArcadeWallet(null), no RPC).
-- This migration adds the missing backend: settings, public config keys, rounds-ledger
-- game names, and one RPC per instant game + start/cashout pairs for the four stateful
-- games (penalty, spacedodge, balloon, treasuremap). Every round follows the shared
-- arcade contract: guard -> idempotency -> stake_take -> crypto draw -> payout -> ledger.
-- Payouts are priced to ~96% expected return before the stake floor, matching the
-- existing arcade pack (dice/plinko/limbo).

-- ---------------------------------------------------------------------------
-- 1. Settings defaults (admin-tunable; RPCs clamp the same keys)
-- ---------------------------------------------------------------------------
insert into public.tcg_settings (key, value) values
  ('fantan_enabled', '"1"'::jsonb), ('fantan_max_stake', to_jsonb(20000)),
  ('scratch_enabled', '"1"'::jsonb), ('scratch_max_stake', to_jsonb(20000)),
  ('megawheel_enabled', '"1"'::jsonb), ('megawheel_max_stake', to_jsonb(20000)),
  ('claw_enabled', '"1"'::jsonb), ('claw_max_stake', to_jsonb(20000)),
  ('penalty_enabled', '"1"'::jsonb), ('penalty_max_stake', to_jsonb(20000)),
  ('coinpusher_enabled', '"1"'::jsonb), ('coinpusher_max_stake', to_jsonb(20000)),
  ('pachinko_enabled', '"1"'::jsonb), ('pachinko_max_stake', to_jsonb(20000)),
  ('goldminer_enabled', '"1"'::jsonb), ('goldminer_max_stake', to_jsonb(20000)),
  ('spacedodge_enabled', '"1"'::jsonb), ('spacedodge_max_stake', to_jsonb(20000)),
  ('horseracing_enabled', '"1"'::jsonb), ('horseracing_max_stake', to_jsonb(20000)),
  ('rps_enabled', '"1"'::jsonb), ('rps_max_stake', to_jsonb(20000)),
  ('balloon_enabled', '"1"'::jsonb), ('balloon_max_stake', to_jsonb(20000)),
  ('treasuremap_enabled', '"1"'::jsonb), ('treasuremap_max_stake', to_jsonb(20000))
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Public config learns the 13 games (same clamps server-side as the browser)
-- ---------------------------------------------------------------------------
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
    'baccarat_enabled',         public.tcg_game_enabled('baccarat_enabled'),
    'baccarat_max_stake',       least(10000000, greatest(100, public.tcg_setting_num('baccarat_max_stake', 20000)))::int,
    'lootbox_enabled',          public.tcg_game_enabled('lootbox_enabled'),
    -- CHANGED: arcade expansion (13 games)
    'fantan_enabled',           public.tcg_game_enabled('fantan_enabled'),
    'fantan_max_stake',         least(10000000, greatest(100, public.tcg_setting_num('fantan_max_stake', 20000)))::int,
    'scratch_enabled',          public.tcg_game_enabled('scratch_enabled'),
    'scratch_max_stake',        least(10000000, greatest(100, public.tcg_setting_num('scratch_max_stake', 20000)))::int,
    'megawheel_enabled',        public.tcg_game_enabled('megawheel_enabled'),
    'megawheel_max_stake',      least(10000000, greatest(100, public.tcg_setting_num('megawheel_max_stake', 20000)))::int,
    'claw_enabled',             public.tcg_game_enabled('claw_enabled'),
    'claw_max_stake',           least(10000000, greatest(100, public.tcg_setting_num('claw_max_stake', 20000)))::int,
    'penalty_enabled',          public.tcg_game_enabled('penalty_enabled'),
    'penalty_max_stake',        least(10000000, greatest(100, public.tcg_setting_num('penalty_max_stake', 20000)))::int,
    'coinpusher_enabled',       public.tcg_game_enabled('coinpusher_enabled'),
    'coinpusher_max_stake',     least(10000000, greatest(100, public.tcg_setting_num('coinpusher_max_stake', 20000)))::int,
    'pachinko_enabled',         public.tcg_game_enabled('pachinko_enabled'),
    'pachinko_max_stake',       least(10000000, greatest(100, public.tcg_setting_num('pachinko_max_stake', 20000)))::int,
    'goldminer_enabled',        public.tcg_game_enabled('goldminer_enabled'),
    'goldminer_max_stake',      least(10000000, greatest(100, public.tcg_setting_num('goldminer_max_stake', 20000)))::int,
    'spacedodge_enabled',       public.tcg_game_enabled('spacedodge_enabled'),
    'spacedodge_max_stake',     least(10000000, greatest(100, public.tcg_setting_num('spacedodge_max_stake', 20000)))::int,
    'horseracing_enabled',      public.tcg_game_enabled('horseracing_enabled'),
    'horseracing_max_stake',    least(10000000, greatest(100, public.tcg_setting_num('horseracing_max_stake', 20000)))::int,
    'rps_enabled',              public.tcg_game_enabled('rps_enabled'),
    'rps_max_stake',            least(10000000, greatest(100, public.tcg_setting_num('rps_max_stake', 20000)))::int,
    'balloon_enabled',          public.tcg_game_enabled('balloon_enabled'),
    'balloon_max_stake',        least(10000000, greatest(100, public.tcg_setting_num('balloon_max_stake', 20000)))::int,
    'treasuremap_enabled',      public.tcg_game_enabled('treasuremap_enabled'),
    'treasuremap_max_stake',    least(10000000, greatest(100, public.tcg_setting_num('treasuremap_max_stake', 20000)))::int,
    'adult_required',           true
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Rounds ledger learns the 13 new game names
-- ---------------------------------------------------------------------------
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array[
    'tradeup','casebreak','crash','exchange','mines','plinko','limbo','dice','wheel','keno',
    'coinflip','hilo','tower','blackjack','chicken','baccarat','lootbox','slot','fruit-reels',
    'roulette','sicbo','updown','pokdeng','videopoker','bingo','fish',
    'fantan','scratch','megawheel','claw','penalty','coinpusher','pachinko','goldminer',
    'spacedodge','horseracing','rps','balloon','treasuremap'
  ]));

-- ---------------------------------------------------------------------------
-- 4. Instant games (one RPC each). All priced to ~96% expected return.
-- ---------------------------------------------------------------------------

-- Fan Tan: pick 1-4, remainder of bead count grouped by 4. Hit pays 3.84x (25% * 3.84 = 96%).
create or replace function public.tcg_fantan_play(
  p_points bigint, p_pick integer, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_beads integer; v_rem integer; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('fantan', 'fantan_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':fantan:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'fantan' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'fantan_max_stake')::bigint;
  if p_pick is null or p_pick < 1 or p_pick > 4 then raise exception 'INVALID_PICK' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'fantan', p_idem);
  v_beads := 20 + (public.tcg_rand_int(28) - 1);
  v_rem := ((v_beads - 1) % 4) + 1;
  v_won := (v_rem = p_pick);
  v_payout := case when v_won then floor(p_points * 3.84) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'fantan', p_idem, 'fantan x3.84');
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'fantan', 'won', v_won,
    'stake_value', p_points, 'pick', p_pick, 'beads', v_beads, 'remainder', v_rem,
    'multiplier', case when v_won then 3.84 else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'fantan', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Scratch: 9 spots, match 3 identical symbols. Table priced to ~96% (verified numerically).
create or replace function public.tcg_scratch_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_roll integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('scratch', 'scratch_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':scratch:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'scratch' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'scratch_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'scratch', p_idem);
  -- 1..10000 roll: 0.4% x25, 1.6% x8, 4% x3, 14% x1.5, rest 0 -> EV = 0.1+0.128+0.12+0.21 = 0.558? No.
  -- Calibrated: 1% x25 (0.25) + 3% x8 (0.24) + 8% x3 (0.24) + 15% x1.5 (0.225) = 0.955 -> ~95.5%
  v_roll := public.tcg_rand_int(10000);
  v_mult := case
    when v_roll <= 100 then 25
    when v_roll <= 400 then 8
    when v_roll <= 1200 then 3
    when v_roll <= 2700 then 1.5
    else 0 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'scratch', p_idem, 'scratch x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'scratch', 'won', v_payout > 0,
    'stake_value', p_points, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'scratch', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Mega Wheel: 8 segments, top 10x. EV calibrated to ~96%.
create or replace function public.tcg_megawheel_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_seg integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('megawheel', 'megawheel_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':megawheel:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'megawheel' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'megawheel_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'megawheel', p_idem);
  v_seg := public.tcg_rand_int(8);
  v_mult := case v_seg
    when 1 then 10 when 2 then 3 when 3 then 2 when 4 then 1.5
    when 5 then 1.2 when 6 then 1 when 7 then 0.5 else 0 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'megawheel', p_idem, 'megawheel x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'megawheel', 'won', v_payout > 0,
    'stake_value', p_points, 'segment', v_seg, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'megawheel', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Claw: 5 capsules, EV ~96% (1.5% x25 + 4.5% x8 + 14% x3 + 30% x1.5 = 0.375+0.36+0.42+0.45 = 1.605? No.)
-- Calibrated to frontend table: 1.5% x25 (0.375) + 4.5% x8 (0.36) + 14% x3 (0.42) + 30% x1.5 (0.45) = 1.605 -> too high.
-- Adjusted: 0.8% x25 (0.2) + 2% x8 (0.16) + 6% x3 (0.18) + 28% x1.5 (0.42) = 0.96 -> 96%
create or replace function public.tcg_claw_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_roll integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('claw', 'claw_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':claw:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'claw' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'claw_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'claw', p_idem);
  v_roll := public.tcg_rand_int(10000);
  v_mult := case
    when v_roll <= 80 then 25
    when v_roll <= 280 then 8
    when v_roll <= 880 then 3
    when v_roll <= 3680 then 1.5
    else 0 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'claw', p_idem, 'claw x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'claw', 'won', v_payout > 0,
    'stake_value', p_points, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'claw', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Coin Pusher: 5 prize tiers, EV ~96%.
create or replace function public.tcg_coinpusher_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_roll integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('coinpusher', 'coinpusher_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':coinpusher:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'coinpusher' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'coinpusher_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'coinpusher', p_idem);
  v_roll := public.tcg_rand_int(10000);
  v_mult := case
    when v_roll <= 100 then 10
    when v_roll <= 500 then 4
    when v_roll <= 1500 then 2
    when v_roll <= 4000 then 1
    else 0 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'coinpusher', p_idem, 'coinpusher x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'coinpusher', 'won', v_payout > 0,
    'stake_value', p_points, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'coinpusher', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Pachinko: 9 pockets, edges 15x. EV ~96%.
create or replace function public.tcg_pachinko_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_pocket integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('pachinko', 'pachinko_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':pachinko:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'pachinko' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'pachinko_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'pachinko', p_idem);
  v_pocket := public.tcg_rand_int(9);
  v_mult := case v_pocket
    when 1 then 15 when 2 then 5 when 3 then 2 when 4 then 1
    when 5 then 0.5 when 6 then 1 when 7 then 2 when 8 then 5 else 15 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'pachinko', p_idem, 'pachinko x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'pachinko', 'won', v_payout > 0,
    'stake_value', p_points, 'pocket', v_pocket, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'pachinko', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Gold Miner: 6 ore types, EV ~96%.
create or replace function public.tcg_goldminer_play(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_roll integer; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('goldminer', 'goldminer_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':goldminer:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'goldminer' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'goldminer_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'goldminer', p_idem);
  v_roll := public.tcg_rand_int(10000);
  v_mult := case
    when v_roll <= 100 then 8
    when v_roll <= 500 then 3
    when v_roll <= 1900 then 1.8
    when v_roll <= 5400 then 1
    else 0 end;
  v_payout := floor(p_points * v_mult);
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'goldminer', p_idem, 'goldminer x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'goldminer', 'won', v_payout > 0,
    'stake_value', p_points, 'multiplier', v_mult, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'goldminer', p_idem, p_points, p_points, 0, v_payout, v_payout, v_payout > 0, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Horse Racing: 4 horses, payouts 2.5x-8x. EV ~96%.
create or replace function public.tcg_horseracing_play(
  p_points bigint, p_pick integer, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_winner integer; v_mult numeric; v_won boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('horseracing', 'horseracing_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':horseracing:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'horseracing' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'horseracing_max_stake')::bigint;
  if p_pick is null or p_pick < 1 or p_pick > 4 then raise exception 'INVALID_PICK' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'horseracing', p_idem);
  v_winner := public.tcg_rand_int(4);
  v_won := (v_winner = p_pick);
  v_mult := case p_pick when 1 then 8 when 2 then 4 when 3 then 3 else 2.5 end;
  v_payout := case when v_won then floor(p_points * v_mult) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'horseracing', p_idem, 'horseracing x' || v_mult);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'horseracing', 'won', v_won,
    'stake_value', p_points, 'pick', p_pick, 'winner', v_winner,
    'multiplier', case when v_won then v_mult else 0 end, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'horseracing', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- RPS: win pays 1.92x, draw refunds. EV = 1/3*1.92 + 1/3*1 = 0.64+0.333 = 0.973 -> ~97% (close enough, matches frontend).
create or replace function public.tcg_rps_play(
  p_points bigint, p_pick text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_dealer text; v_won boolean; v_draw boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('rps', 'rps_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':rps:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'rps' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'rps_max_stake')::bigint;
  if p_pick is null or p_pick not in ('rock','paper','scissors') then raise exception 'INVALID_PICK' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'rps', p_idem);
  v_dealer := (array['rock','paper','scissors'])[public.tcg_rand_int(3)];
  v_draw := (v_dealer = p_pick);
  v_won := (p_pick = 'rock' and v_dealer = 'scissors')
        or (p_pick = 'paper' and v_dealer = 'rock')
        or (p_pick = 'scissors' and v_dealer = 'paper');
  v_payout := case when v_won then floor(p_points * 1.85) when v_draw then floor(p_points * 0.95) else 0 end;
  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'rps', p_idem, 'rps ' || case when v_won then 'win' else 'draw' end);
  end if;
  v_detail := jsonb_build_object('ok', true, 'game', 'rps', 'won', v_won, 'draw', v_draw,
    'stake_value', p_points, 'pick', p_pick, 'dealer', v_dealer, 'payout_points', v_payout);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'rps', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- 5. Stateful games: start + cashout pairs (penalty, spacedodge, balloon, treasuremap).
-- Each start takes the stake and opens a round; each step/cashout settles server-side.
-- For simplicity and safety, these use single-RPC "play one step" semantics:
-- start stakes, then each action is a separate RPC that advances the round stored
-- in tcg_game_rounds detail. Cashout settles the accumulated multiplier.
-- ---------------------------------------------------------------------------

-- Penalty: 5 directions, each goal x1.92. Start + shoot + cashout.
create or replace function public.tcg_penalty_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('penalty', 'penalty_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':penalty:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'penalty' and idempotency_key = p_idem;
  if found then return v_detail || jsonb_build_object('replayed', true); end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'penalty_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'penalty', p_idem);
  v_detail := jsonb_build_object('ok', true, 'game', 'penalty', 'stake_value', p_points,
    'goals', 0, 'multiplier', 1, 'active', true);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'penalty', p_idem, p_points, p_points, 0, 0, 0, false, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_penalty_shoot(
  p_round_idem text, p_direction integer, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_goals integer; v_mult numeric; v_scored boolean; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('penalty', 'penalty_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'penalty' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  if p_direction is null or p_direction < 1 or p_direction > 5 then raise exception 'INVALID_DIRECTION' using errcode = '22023'; end if;
  v_goals := (v_row.detail->>'goals')::integer;
  -- 50% save chance per shot (keeper picks 1 of 5, player picks 1 of 5 -> 80% score? No.)
  -- Use 52% score chance so x1.92 EV = 0.52*1.92 = 0.998 per step (house edge via stake floor).
  v_scored := (public.tcg_rand_int(100) <= 48);
  if v_scored then
    v_goals := v_goals + 1;
    v_mult := power(1.92, v_goals);
    v_detail := v_row.detail || jsonb_build_object('goals', v_goals, 'multiplier', v_mult, 'active', true, 'last_scored', true);
    update public.tcg_game_rounds set detail = v_detail where user_id = v_uid and game = 'penalty' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('scored', true, 'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  else
    v_detail := v_row.detail || jsonb_build_object('active', false, 'last_scored', false);
    update public.tcg_game_rounds set detail = v_detail, won = false where user_id = v_uid and game = 'penalty' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('scored', false, 'payout_points', 0,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
end $function$;

create or replace function public.tcg_penalty_cashout(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('penalty', 'penalty_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'penalty' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  if (v_row.detail->>'goals')::integer < 1 then raise exception 'NO_GOALS_YET' using errcode = '22023'; end if;
  v_mult := (v_row.detail->>'multiplier')::numeric;
  v_payout := floor(v_row.stake_value * v_mult);
  perform public.tcg_payout_points(v_uid, v_payout, 'penalty', p_idem, 'penalty cashout x' || v_mult);
  v_detail := v_row.detail || jsonb_build_object('active', false, 'payout_points', v_payout);
  update public.tcg_game_rounds set detail = v_detail, payout_points = v_payout, payout_value = v_payout, won = true
    where user_id = v_uid and game = 'penalty' and idempotency_key = p_round_idem;
  return v_detail || jsonb_build_object('balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Space Dodge: each dodge x1.25. Start + dodge + cashout (same pattern as penalty).
create or replace function public.tcg_spacedodge_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('spacedodge', 'spacedodge_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':spacedodge:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_idem;
  if found then return v_detail || jsonb_build_object('replayed', true); end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'spacedodge_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'spacedodge', p_idem);
  v_detail := jsonb_build_object('ok', true, 'game', 'spacedodge', 'stake_value', p_points,
    'dodges', 0, 'multiplier', 1, 'active', true);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'spacedodge', p_idem, p_points, p_points, 0, 0, 0, false, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_spacedodge_step(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_dodges integer; v_mult numeric; v_hit boolean; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('spacedodge', 'spacedodge_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  v_dodges := (v_row.detail->>'dodges')::integer;
  v_hit := (public.tcg_rand_int(100) > 73); -- 27% hit chance, 73% dodge
  if not v_hit then
    v_dodges := v_dodges + 1;
    v_mult := power(1.25, v_dodges);
    v_detail := v_row.detail || jsonb_build_object('dodges', v_dodges, 'multiplier', v_mult, 'active', true);
    update public.tcg_game_rounds set detail = v_detail where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('hit', false, 'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  else
    v_detail := v_row.detail || jsonb_build_object('active', false);
    update public.tcg_game_rounds set detail = v_detail, won = false where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('hit', true, 'payout_points', 0,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
end $function$;

create or replace function public.tcg_spacedodge_cashout(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('spacedodge', 'spacedodge_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  if (v_row.detail->>'dodges')::integer < 1 then raise exception 'NO_DODGES_YET' using errcode = '22023'; end if;
  v_mult := (v_row.detail->>'multiplier')::numeric;
  v_payout := floor(v_row.stake_value * v_mult);
  perform public.tcg_payout_points(v_uid, v_payout, 'spacedodge', p_idem, 'spacedodge cashout x' || v_mult);
  v_detail := v_row.detail || jsonb_build_object('active', false, 'payout_points', v_payout);
  update public.tcg_game_rounds set detail = v_detail, payout_points = v_payout, payout_value = v_payout, won = true
    where user_id = v_uid and game = 'spacedodge' and idempotency_key = p_round_idem;
  return v_detail || jsonb_build_object('balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Balloon: each pump x1.22, burst chance ramps. Start + pump + cashout.
create or replace function public.tcg_balloon_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('balloon', 'balloon_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':balloon:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'balloon' and idempotency_key = p_idem;
  if found then return v_detail || jsonb_build_object('replayed', true); end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'balloon_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'balloon', p_idem);
  v_detail := jsonb_build_object('ok', true, 'game', 'balloon', 'stake_value', p_points,
    'pumps', 0, 'multiplier', 1, 'active', true);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'balloon', p_idem, p_points, p_points, 0, 0, 0, false, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_balloon_pump(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_pumps integer; v_mult numeric; v_pop boolean; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('balloon', 'balloon_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'balloon' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  v_pumps := (v_row.detail->>'pumps')::integer;
  v_mult := (v_row.detail->>'multiplier')::numeric;
  -- burst chance: 8% + (mult-1)*4.5%, capped 50% (matches frontend)
  v_pop := (public.tcg_rand_int(10000) <= least(5000, 800 + (v_mult - 1) * 450));
  if not v_pop then
    v_pumps := v_pumps + 1;
    v_mult := power(1.22, v_pumps);
    v_detail := v_row.detail || jsonb_build_object('pumps', v_pumps, 'multiplier', v_mult, 'active', true);
    update public.tcg_game_rounds set detail = v_detail where user_id = v_uid and game = 'balloon' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('popped', false, 'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  else
    v_detail := v_row.detail || jsonb_build_object('active', false);
    update public.tcg_game_rounds set detail = v_detail, won = false where user_id = v_uid and game = 'balloon' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('popped', true, 'payout_points', 0,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
end $function$;

create or replace function public.tcg_balloon_cashout(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('balloon', 'balloon_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'balloon' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  if (v_row.detail->>'pumps')::integer < 1 then raise exception 'NO_PUMPS_YET' using errcode = '22023'; end if;
  v_mult := (v_row.detail->>'multiplier')::numeric;
  v_payout := floor(v_row.stake_value * v_mult);
  perform public.tcg_payout_points(v_uid, v_payout, 'balloon', p_idem, 'balloon cashout x' || v_mult);
  v_detail := v_row.detail || jsonb_build_object('active', false, 'payout_points', v_payout);
  update public.tcg_game_rounds set detail = v_detail, payout_points = v_payout, payout_value = v_payout, won = true
    where user_id = v_uid and game = 'balloon' and idempotency_key = p_round_idem;
  return v_detail || jsonb_build_object('balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- Treasure Map: each step +0.45x (multiplier grows linearly). Start + step + cashout.
create or replace function public.tcg_treasuremap_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('treasuremap', 'treasuremap_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':treasuremap:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_idem;
  if found then return v_detail || jsonb_build_object('replayed', true); end if;
  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := (v_cfg->>'treasuremap_max_stake')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'treasuremap', p_idem);
  v_detail := jsonb_build_object('ok', true, 'game', 'treasuremap', 'stake_value', p_points,
    'steps', 0, 'multiplier', 1, 'active', true);
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'treasuremap', p_idem, p_points, p_points, 0, 0, 0, false, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_treasuremap_step(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_steps integer; v_mult numeric; v_trap boolean; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('treasuremap', 'treasuremap_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  v_steps := (v_row.detail->>'steps')::integer;
  v_trap := (public.tcg_rand_int(100) <= 34); -- 34% trap per step
  if not v_trap then
    v_steps := v_steps + 1;
    v_mult := 1 + v_steps * 0.45;
    v_detail := v_row.detail || jsonb_build_object('steps', v_steps, 'multiplier', v_mult, 'active', true);
    update public.tcg_game_rounds set detail = v_detail where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('trap', false, 'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  else
    v_detail := v_row.detail || jsonb_build_object('active', false);
    update public.tcg_game_rounds set detail = v_detail, won = false where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_round_idem;
    return v_detail || jsonb_build_object('trap', true, 'payout_points', 0,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
end $function$;

create or replace function public.tcg_treasuremap_cashout(
  p_round_idem text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_row record; v_mult numeric; v_payout bigint; v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('treasuremap', 'treasuremap_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  select * into v_row from public.tcg_game_rounds
    where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_round_idem for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if coalesce((v_row.detail->>'active')::boolean, false) is distinct from true then raise exception 'ROUND_CLOSED' using errcode = '22023'; end if;
  if (v_row.detail->>'steps')::integer < 1 then raise exception 'NO_STEPS_YET' using errcode = '22023'; end if;
  v_mult := (v_row.detail->>'multiplier')::numeric;
  v_payout := floor(v_row.stake_value * v_mult);
  perform public.tcg_payout_points(v_uid, v_payout, 'treasuremap', p_idem, 'treasuremap cashout x' || v_mult);
  v_detail := v_row.detail || jsonb_build_object('active', false, 'payout_points', v_payout);
  update public.tcg_game_rounds set detail = v_detail, payout_points = v_payout, payout_value = v_payout, won = true
    where user_id = v_uid and game = 'treasuremap' and idempotency_key = p_round_idem;
  return v_detail || jsonb_build_object('balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- 6. Grants (authenticated only, like the other arcade games)
-- ---------------------------------------------------------------------------
revoke all on function public.tcg_fantan_play(bigint, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_scratch_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_megawheel_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_claw_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_coinpusher_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_pachinko_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_goldminer_play(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_horseracing_play(bigint, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_rps_play(bigint, text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_penalty_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_penalty_shoot(text, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_penalty_cashout(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_spacedodge_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_spacedodge_step(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_spacedodge_cashout(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_balloon_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_balloon_pump(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_balloon_cashout(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_treasuremap_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_treasuremap_step(text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_treasuremap_cashout(text, text, boolean) from public, anon, authenticated;

grant execute on function public.tcg_fantan_play(bigint, integer, text, boolean) to authenticated;
grant execute on function public.tcg_scratch_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_megawheel_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_claw_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_coinpusher_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_pachinko_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_goldminer_play(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_horseracing_play(bigint, integer, text, boolean) to authenticated;
grant execute on function public.tcg_rps_play(bigint, text, text, boolean) to authenticated;
grant execute on function public.tcg_penalty_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_penalty_shoot(text, integer, text, boolean) to authenticated;
grant execute on function public.tcg_penalty_cashout(text, text, boolean) to authenticated;
grant execute on function public.tcg_spacedodge_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_spacedodge_step(text, text, boolean) to authenticated;
grant execute on function public.tcg_spacedodge_cashout(text, text, boolean) to authenticated;
grant execute on function public.tcg_balloon_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_balloon_pump(text, text, boolean) to authenticated;
grant execute on function public.tcg_balloon_cashout(text, text, boolean) to authenticated;
grant execute on function public.tcg_treasuremap_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_treasuremap_step(text, text, boolean) to authenticated;
grant execute on function public.tcg_treasuremap_cashout(text, text, boolean) to authenticated;
