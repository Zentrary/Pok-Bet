-- Round 81 — a large-sample calibration, and the buy price that follows from it.
--
-- Three consecutive 8,000-round runs on the live engine returned 101.2% / 102.3% / 104.2%,
-- i.e. 102.6% across 24,000 spins with 230 features (0.96%). That is the first measurement on
-- this machine stable enough to act on — earlier 1,000–1,500 round samples swung 75–138% and
-- were dominated by single features.
--
-- Scaling every line value by 96.7 / 102.6 puts the machine back on target. Because the line
-- values scale linearly and the frame multipliers do not depend on them, the whole distribution
-- scales with the paytable.
--
-- The buy price follows the same measurement: 200 buy runs returned 17.68× per feature at the
-- scale in force then; at the shipped scale the feature is worth ≈18.6×, so 20× is the price
-- that keeps the buy at ≈93% rather than the 88% that 22× would now return.

update public.tcg_slot_paytable as t set p3 = v.p3, p4 = v.p4, p5 = v.p5
from (values
  ('coin',    0.1347, 0.3418, 1.0136), ('lantern', 0.1347, 0.3418, 1.0136),
  ('fan',     0.1685, 0.4061, 1.3507), ('cracker', 0.2031, 0.5374, 1.6897),
  ('ingot',   0.2727, 0.6759, 2.0234), ('koi',     0.4073, 1.0136, 3.3797),
  ('pagoda',  0.6759, 2.0234, 6.7517), ('dragon',  1.0142, 3.3796, 13.4976),
  ('wild',    1.3516, 5.4004, 26.9948), ('emperor', 2.0240, 6.7517, 33.7451),
  ('gong',    1.3516, 6.7517, 33.7451)
) as v(symbol, p3, p4, p5)
where t.game = 'dragon-gold' and t.symbol = v.symbol;

create or replace function public.tcg_slot_spin(
  p_stake integer, p_idem text, p_buy boolean default false
) returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid; v_cost integer; v_round jsonb; v_win numeric; v_detail jsonb; v_recent int;
begin
  v_uid := public.tcg_game_guard('slot', 'slot_enabled');
  if p_idem is null or char_length(p_idem) < 8 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_stake is null or p_stake < 10 or p_stake > 5000 then
    raise exception 'INVALID_STAKE' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':slot:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
   where user_id = v_uid and game = 'slot' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
             'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  select count(*) into v_recent from public.tcg_game_rounds
   where user_id = v_uid and game = 'slot' and created_at > now() - interval '60 seconds';
  if v_recent >= 30 then raise exception 'RATE_LIMITED' using errcode = '54000'; end if;

  v_cost := case when coalesce(p_buy, false) then p_stake * 20 else p_stake end;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_cost, 'slot', p_idem);
  v_round := public.tcg_slot_round(gen_random_uuid(), p_stake, coalesce(p_buy, false), p_idem);
  v_win := (v_round->>'total_win')::numeric;
  if v_win > 0 then
    perform public.tcg_payout_points(v_uid, v_win::int, 'slot', p_idem, 'slot dragon-gold');
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'slot', 'slug', 'dragon-gold',
    'stake', p_stake, 'cost', v_cost, 'buy', coalesce(p_buy, false),
    'base_grid', v_round->'base_grid', 'base', v_round->'base',
    'free_spins', v_round->'free_spins',
    'total_win', v_win, 'won', v_win >= v_cost);

  insert into public.tcg_game_rounds
    (user_id, game, idempotency_key, stake_value, points_in, cards_in,
     payout_points, payout_value, won, detail)
  values
    (v_uid, 'slot', p_idem, v_cost, v_cost, 0, v_win, v_win, v_win >= v_cost, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object('balance',
           (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_slot_public_info()
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled', public.tcg_game_enabled('slot_enabled'),
    'game', 'dragon-gold', 'rtp', 96.7, 'max_win_x', 5000, 'lines', 20,
    'buy_cost_x', 20, 'min_stake', 10, 'max_stake', 5000,
    'frame_chance', 0.12, 'frame_mult_chance', 0.35,
    'frame_mults', jsonb_build_array(2, 3, 5, 10, 25, 50, 100),
    'free_spins', jsonb_build_object('base', 15, 'per_extra_scatter', 2, 'cap', 40),
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'symbol', symbol, 'p3', p3, 'p4', p4, 'p5', p5) order by p5 desc), '[]'::jsonb)
      from public.tcg_slot_paytable where game = 'dragon-gold'
    ));
$function$;

grant execute on function public.tcg_slot_public_info() to anon, authenticated;
