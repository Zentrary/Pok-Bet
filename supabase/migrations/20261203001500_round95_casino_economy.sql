-- Round 95: independently tunable limits and economy for all seven casino boards.
-- The browser reads the same bounded values that every settlement RPC enforces.

create or replace function public.tcg_setting_int(
  p_key text, p_default bigint, p_min bigint, p_max bigint
) returns bigint language sql stable security definer set search_path = public, pg_temp as $function$
  select least(p_max, greatest(p_min, public.tcg_setting_num(p_key, p_default)))::bigint;
$function$;
revoke all on function public.tcg_setting_int(text, bigint, bigint, bigint) from public, anon, authenticated;

-- Patch helper: replace an exact fragment of an existing function definition.
create or replace function public.__arena_patch_fn(p_name text, p_old text, p_new text)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = p_name;
  if v_def is null then raise exception 'function % not found', p_name; end if;
  v_def := regexp_replace(v_def, '--[^' || chr(10) || ']*', '', 'g');
  if position(p_old in v_def) = 0 then
    raise exception 'pattern missing in %: %', p_name, left(p_old, 100);
  end if;
  execute replace(v_def, p_old, p_new);
end $function$;

insert into public.tcg_settings (key, value)
select key, value from jsonb_to_recordset($json$
[{"key":"roulette_enabled","value":true},{"key":"sicbo_enabled","value":true},{"key":"updown_enabled","value":true},{"key":"pokdeng_enabled","value":true},{"key":"videopoker_enabled","value":true},{"key":"bingo_enabled","value":true},{"key":"fish_enabled","value":true},{"key":"roulette_min_stake","value":10},{"key":"roulette_max_stake","value":100000},{"key":"sicbo_min_stake","value":10},{"key":"sicbo_max_stake","value":100000},{"key":"updown_min_stake","value":10},{"key":"updown_max_stake","value":100000},{"key":"pokdeng_min_stake","value":10},{"key":"pokdeng_max_stake","value":100000},{"key":"videopoker_min_stake","value":10},{"key":"videopoker_max_stake","value":100000},{"key":"bingo_min_stake","value":10},{"key":"bingo_max_stake","value":100000},{"key":"fish_min_stake","value":10},{"key":"fish_max_stake","value":100000},{"key":"roulette_straight_payout","value":36},{"key":"roulette_dozen_payout","value":3},{"key":"roulette_even_payout","value":2},{"key":"sicbo_small_big_payout","value":2},{"key":"sicbo_total_4_17_payout","value":61},{"key":"sicbo_total_5_16_payout","value":31},{"key":"sicbo_total_6_15_payout","value":18},{"key":"sicbo_total_7_14_payout","value":13},{"key":"sicbo_total_8_13_payout","value":9},{"key":"sicbo_total_9_12_payout","value":7},{"key":"sicbo_any_triple_payout","value":31},{"key":"sicbo_triple_payout","value":181},{"key":"sicbo_double_payout","value":11},{"key":"sicbo_combo_payout","value":6},{"key":"sicbo_single_1_payout","value":2},{"key":"sicbo_single_2_payout","value":3},{"key":"sicbo_single_3_payout","value":4},{"key":"updown_down_payout","value":2.3},{"key":"updown_seven_payout","value":5.7},{"key":"updown_up_payout","value":2.3},{"key":"pokdeng_win_profit_percent","value":60},{"key":"pokdeng_pok_multiplier","value":2},{"key":"pokdeng_pair_multiplier","value":2},{"key":"pokdeng_deng_multiplier","value":2},{"key":"pokdeng_straight_multiplier","value":3},{"key":"pokdeng_flush_multiplier","value":3},{"key":"pokdeng_pictures_multiplier","value":3},{"key":"pokdeng_straight_flush_multiplier","value":8},{"key":"pokdeng_trips_multiplier","value":15},{"key":"pokdeng_dealer_draw_max","value":4},{"key":"videopoker_royal_payout","value":250},{"key":"videopoker_straight_flush_payout","value":50},{"key":"videopoker_quads_payout","value":25},{"key":"videopoker_full_house_payout","value":7},{"key":"videopoker_flush_payout","value":5},{"key":"videopoker_straight_payout","value":4},{"key":"videopoker_trips_payout","value":3},{"key":"videopoker_two_pair_payout","value":2},{"key":"videopoker_jacks_payout","value":1},{"key":"bingo_max_cards","value":4},{"key":"bingo_ball_limit","value":40},{"key":"bingo_tier1_max_ball","value":20},{"key":"bingo_tier2_max_ball","value":25},{"key":"bingo_tier3_max_ball","value":30},{"key":"bingo_tier4_max_ball","value":35},{"key":"bingo_tier1_payout","value":17},{"key":"bingo_tier2_payout","value":5},{"key":"bingo_tier3_payout","value":2},{"key":"bingo_tier4_payout","value":1},{"key":"bingo_tier5_payout","value":0.5},{"key":"fish_sardine_multiplier","value":2},{"key":"fish_sardine_chance","value":48},{"key":"fish_clown_multiplier","value":3},{"key":"fish_clown_chance","value":32},{"key":"fish_puffer_multiplier","value":5},{"key":"fish_puffer_chance","value":19.2},{"key":"fish_turtle_multiplier","value":8},{"key":"fish_turtle_chance","value":12},{"key":"fish_ray_multiplier","value":12},{"key":"fish_ray_chance","value":8},{"key":"fish_shark_multiplier","value":25},{"key":"fish_shark_chance","value":3.84},{"key":"fish_whale_multiplier","value":50},{"key":"fish_whale_chance","value":1.92},{"key":"fish_dragon_multiplier","value":100},{"key":"fish_dragon_chance","value":0.96}]
$json$) as x(key text, value jsonb)
on conflict (key) do nothing;


create or replace function public.tcg_fish_species(p_species text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare
  v_id text := lower(coalesce(p_species, ''));
  v_base text[];
begin
  v_base := case v_id
    when 'sardine' then array['ปลาซาร์ดีน', 'Sardine', '2', '48']
    when 'clown' then array['ปลาการ์ตูน', 'Clownfish', '3', '32']
    when 'puffer' then array['ปลาปักเป้า', 'Pufferfish', '5', '19.2']
    when 'turtle' then array['เต่าทะเล', 'Sea turtle', '8', '12']
    when 'ray' then array['ปลากระเบน', 'Stingray', '12', '8']
    when 'shark' then array['ฉลาม', 'Shark', '25', '3.84']
    when 'whale' then array['วาฬทอง', 'Golden whale', '50', '1.92']
    when 'dragon' then array['พญามังกรน้ำ', 'Sea dragon', '100', '0.96']
    else null
  end;
  if v_base is null then return null; end if;
  return jsonb_build_object(
    'id', v_id,
    'name_th', v_base[1],
    'name_en', v_base[2],
    'multiplier', public.tcg_setting_int('fish_' || v_id || '_multiplier', v_base[3]::bigint, 1, 100000),
    'chance_bp', round(least(100, greatest(0.01,
      public.tcg_setting_num('fish_' || v_id || '_chance', v_base[4]::numeric))) * 100)::int
  );
end $function$;

create or replace function public.tcg_casino_public_config()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $function$
  select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
    || jsonb_build_object('fish_species', (
      select jsonb_object_agg(f.id, public.tcg_fish_species(f.id))
      from unnest(array['sardine','clown','puffer','turtle','ray','shark','whale','dragon']) as f(id)
    ))
  from (
    select key, value from public.tcg_settings
    where key ~ '^(roulette|sicbo|updown|pokdeng|videopoker|bingo|fish)_'
  ) s;
$function$;
revoke all on function public.tcg_casino_public_config() from public;
grant execute on function public.tcg_casino_public_config() to anon, authenticated, service_role;
alter function public.tcg_pokdeng_multiplier(integer[]) stable;
alter function public.tcg_videopoker_eval(integer[]) stable;


-- Apply the tunable economy fragments.

select public.__arena_patch_fn('tcg_roulette_spin', $old$  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('roulette_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('roulette_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('roulette_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('sicbo_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('sicbo_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('sicbo_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_updown_play', $old$  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('updown_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('updown_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('updown_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_start', $old$  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('videopoker_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('videopoker_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('videopoker_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_roulette_spin', $old$      v_mult := 36;$old$, $new$      v_mult := public.tcg_setting_int('roulette_straight_payout', 36, 1, 1000);$new$);

select public.__arena_patch_fn('tcg_roulette_spin', $old$      v_mult := 2;$old$, $new$      v_mult := public.tcg_setting_int('roulette_even_payout', 2, 1, 1000);$new$);

select public.__arena_patch_fn('tcg_roulette_spin', $old$      v_mult := 3;$old$, $new$      v_mult := public.tcg_setting_int('roulette_dozen_payout', 3, 1, 1000);$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$    if v_type = 'small' then
      v_win := not v_triple and v_sum between 4 and 10;
      if v_win then v_mult := 2; end if;$old$, $new$    if v_type = 'small' then
      v_win := not v_triple and v_sum between 4 and 10;
      if v_win then v_mult := public.tcg_setting_int('sicbo_small_big_payout', 2, 1, 10000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$    elsif v_type = 'big' then
      v_win := not v_triple and v_sum between 11 and 17;
      if v_win then v_mult := 2; end if;$old$, $new$    elsif v_type = 'big' then
      v_win := not v_triple and v_sum between 11 and 17;
      if v_win then v_mult := public.tcg_setting_int('sicbo_small_big_payout', 2, 1, 10000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$        v_mult := case v_sum
          when 4 then 61 when 5 then 31 when 6 then 18 when 7 then 13
          when 8 then 9 when 9 then 7 when 10 then 7 when 11 then 7
          when 12 then 7 when 13 then 9 when 14 then 13 when 15 then 18
          when 16 then 31 when 17 then 61 else 0
        end;$old$, $new$        v_mult := case
          when v_sum in (4,17) then public.tcg_setting_int('sicbo_total_4_17_payout', 61, 1, 100000)
          when v_sum in (5,16) then public.tcg_setting_int('sicbo_total_5_16_payout', 31, 1, 100000)
          when v_sum in (6,15) then public.tcg_setting_int('sicbo_total_6_15_payout', 18, 1, 100000)
          when v_sum in (7,14) then public.tcg_setting_int('sicbo_total_7_14_payout', 13, 1, 100000)
          when v_sum in (8,13) then public.tcg_setting_int('sicbo_total_8_13_payout', 9, 1, 100000)
          when v_sum between 9 and 12 then public.tcg_setting_int('sicbo_total_9_12_payout', 7, 1, 100000)
          else 0
        end;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$      if v_win then v_mult := 31; end if;$old$, $new$      if v_win then v_mult := public.tcg_setting_int('sicbo_any_triple_payout', 31, 1, 100000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$      if v_win then v_mult := 181; end if;$old$, $new$      if v_win then v_mult := public.tcg_setting_int('sicbo_triple_payout', 181, 1, 100000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$      if v_win then v_mult := 11; end if;$old$, $new$      if v_win then v_mult := public.tcg_setting_int('sicbo_double_payout', 11, 1, 100000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$      if v_win then v_mult := 6; end if;$old$, $new$      if v_win then v_mult := public.tcg_setting_int('sicbo_combo_payout', 6, 1, 100000); end if;$new$);

select public.__arena_patch_fn('tcg_sicbo_play', $old$      if v_win then v_mult := v_hits + 1; end if;$old$, $new$      if v_win then v_mult := case v_hits when 1 then public.tcg_setting_int('sicbo_single_1_payout', 2, 1, 100000) when 2 then public.tcg_setting_int('sicbo_single_2_payout', 3, 1, 100000) else public.tcg_setting_int('sicbo_single_3_payout', 4, 1, 100000) end; end if;$new$);

select public.__arena_patch_fn('tcg_updown_play', $old$  v_mult_tenths integer;$old$, $new$  v_mult numeric;
  v_mult_tenths integer;$new$);

select public.__arena_patch_fn('tcg_updown_play', $old$    if v_points % 10 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$, $new$    if v_min >= 10 and v_points % 10 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$new$);

select public.__arena_patch_fn('tcg_updown_play', $old$    v_mult_tenths := case
      when not v_win then 0
      when v_type = 'seven' then 57
      else 23
    end;
    v_bet_payout := v_points * v_mult_tenths / 10;$old$, $new$    v_mult := case
      when not v_win then 0
      when v_type = 'seven' then least(100, greatest(1, public.tcg_setting_num('updown_seven_payout', 5.7)))
      when v_type = 'down' then least(100, greatest(1, public.tcg_setting_num('updown_down_payout', 2.3)))
      else least(100, greatest(1, public.tcg_setting_num('updown_up_payout', 2.3)))
    end;
    v_bet_payout := floor(v_points * v_mult);$new$);

select public.__arena_patch_fn('tcg_updown_play', $old$      'multiplier', v_mult_tenths / 10.0,$old$, $new$      'multiplier', v_mult,$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_ranks[1] = v_ranks[2] then return 2; end if;$old$, $new$    if v_ranks[1] = v_ranks[2] then return public.tcg_setting_int('pokdeng_pair_multiplier', 2, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_suits[1] = v_suits[2] then return 2; end if;$old$, $new$    if v_suits[1] = v_suits[2] then return public.tcg_setting_int('pokdeng_deng_multiplier', 2, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_value in (8,9) then return 2; end if;$old$, $new$    if v_value in (8,9) then return public.tcg_setting_int('pokdeng_pok_multiplier', 2, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if 3 = any(v_counts) then return 15; end if;$old$, $new$    if 3 = any(v_counts) then return public.tcg_setting_int('pokdeng_trips_multiplier', 15, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_straight and v_flush then return 8; end if;$old$, $new$    if v_straight and v_flush then return public.tcg_setting_int('pokdeng_straight_flush_multiplier', 8, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_straight or v_flush then return 3; end if;$old$, $new$    if v_straight then return public.tcg_setting_int('pokdeng_straight_multiplier', 3, 0, 1000); end if;
    if v_flush then return public.tcg_setting_int('pokdeng_flush_multiplier', 3, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_multiplier', $old$    if v_ranks[1] >= 11 and v_ranks[2] >= 11 and v_ranks[3] >= 11 then return 3; end if;$old$, $new$    if v_ranks[1] >= 11 and v_ranks[2] >= 11 and v_ranks[3] >= 11 then return public.tcg_setting_int('pokdeng_pictures_multiplier', 3, 0, 1000); end if;$new$);

select public.__arena_patch_fn('tcg_pokdeng_finish', $old$    if public.tcg_pokdeng_value(v_dealer) <= 4 then$old$, $new$    if public.tcg_pokdeng_value(v_dealer) <= public.tcg_setting_int('pokdeng_dealer_draw_max', 4, 0, 9) then$new$);

select public.__arena_patch_fn('tcg_pokdeng_finish', $old$    v_profit := (v_stake * 3 * v_pm) / 5;$old$, $new$    v_profit := greatest(1, floor((v_stake * public.tcg_setting_int('pokdeng_win_profit_percent', 60, 0, 500) * v_pm) / 100.0))::bigint;$new$);

select public.__arena_patch_fn('tcg_pokdeng_deal', $old$  v_cfg := public.tcg_stake_config();
  v_min := greatest(5, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(5, public.tcg_setting_num('pokdeng_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('pokdeng_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('pokdeng_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_pokdeng_deal', $old$  if p_points % 5 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$, $new$  if v_min >= 5 and p_points % 5 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'royal';$old$, $new$v_key := 'royal'; v_mult := public.tcg_setting_int('videopoker_royal_payout', 250, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'straightFlush';$old$, $new$v_key := 'straightFlush'; v_mult := public.tcg_setting_int('videopoker_straight_flush_payout', 50, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'quads';$old$, $new$v_key := 'quads'; v_mult := public.tcg_setting_int('videopoker_quads_payout', 25, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'fullHouse';$old$, $new$v_key := 'fullHouse'; v_mult := public.tcg_setting_int('videopoker_full_house_payout', 7, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'flush';$old$, $new$v_key := 'flush'; v_mult := public.tcg_setting_int('videopoker_flush_payout', 5, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'straight';$old$, $new$v_key := 'straight'; v_mult := public.tcg_setting_int('videopoker_straight_payout', 4, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'trips';$old$, $new$v_key := 'trips'; v_mult := public.tcg_setting_int('videopoker_trips_payout', 3, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'twoPair';$old$, $new$v_key := 'twoPair'; v_mult := public.tcg_setting_int('videopoker_two_pair_payout', 2, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_videopoker_eval', $old$v_key := 'jacks';$old$, $new$v_key := 'jacks'; v_mult := public.tcg_setting_int('videopoker_jacks_payout', 1, 0, 100000);$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$  v_line integer;
  v_mult_num integer;$old$, $new$  v_line integer;
  v_mult numeric;
  v_mult_num integer;$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$  if p_cards is null or p_cards < 1 or p_cards > 4 then$old$, $new$  if p_cards is null or p_cards < 1 or p_cards > public.tcg_setting_int('bingo_max_cards', 4, 1, 4) then$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$  v_cfg := public.tcg_stake_config();
  v_min := greatest(2, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(2, public.tcg_setting_num('bingo_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('bingo_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('bingo_max_stake', 100000, 1, 100000);$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$  if p_stake_per_card % 2 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$, $new$  if v_min >= 2 and p_stake_per_card % 2 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$  v_draws := v_draws[1:40];$old$, $new$  v_draws := v_draws[1:public.tcg_setting_int('bingo_ball_limit', 40, 10, 40)];$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$    if v_line between 1 and 20 then v_mult_num := 17; v_mult_den := 1;
    elsif v_line between 21 and 25 then v_mult_num := 5; v_mult_den := 1;
    elsif v_line between 26 and 30 then v_mult_num := 2; v_mult_den := 1;
    elsif v_line between 31 and 35 then v_mult_num := 1; v_mult_den := 1;
    elsif v_line between 36 and 40 then v_mult_num := 1; v_mult_den := 2;
    else v_mult_num := 0; v_mult_den := 1;
    end if;
    v_card_payout := (p_stake_per_card * v_mult_num) / v_mult_den;$old$, $new$    if v_line > 0 and v_line <= public.tcg_setting_int('bingo_tier1_max_ball', 20, 1, 40) then
      v_mult := public.tcg_setting_num('bingo_tier1_payout', 17);
    elsif v_line > public.tcg_setting_int('bingo_tier1_max_ball', 20, 1, 40) and v_line <= public.tcg_setting_int('bingo_tier2_max_ball', 25, 1, 40) then
      v_mult := public.tcg_setting_num('bingo_tier2_payout', 5);
    elsif v_line > public.tcg_setting_int('bingo_tier2_max_ball', 25, 1, 40) and v_line <= public.tcg_setting_int('bingo_tier3_max_ball', 30, 1, 40) then
      v_mult := public.tcg_setting_num('bingo_tier3_payout', 2);
    elsif v_line > public.tcg_setting_int('bingo_tier3_max_ball', 30, 1, 40) and v_line <= public.tcg_setting_int('bingo_tier4_max_ball', 35, 1, 40) then
      v_mult := public.tcg_setting_num('bingo_tier4_payout', 1);
    elsif v_line > public.tcg_setting_int('bingo_tier4_max_ball', 35, 1, 40) and v_line <= public.tcg_setting_int('bingo_ball_limit', 40, 10, 40) then
      v_mult := public.tcg_setting_num('bingo_tier5_payout', 0.5);
    else
      v_mult := 0;
    end if;
    v_mult := least(10000, greatest(0, v_mult));
    v_mult_num := round(v_mult * 100)::integer;
    v_mult_den := 100;
    v_card_payout := floor(p_stake_per_card * v_mult);$new$);

select public.__arena_patch_fn('tcg_bingo_play', $old$      'multiplier_num', v_mult_num, 'multiplier_den', v_mult_den,$old$, $new$      'multiplier', v_mult, 'multiplier_num', v_mult_num, 'multiplier_den', v_mult_den,$new$);

select public.__arena_patch_fn('tcg_fish_play', $old$  v_cfg := public.tcg_stake_config();
  v_min := greatest(1, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('fish_max_stake', 100000)))::bigint;$old$, $new$  v_min := public.tcg_setting_int('fish_min_stake', 10, 1, 100000);
  v_max_stake := public.tcg_setting_int('fish_max_stake', 100000, 1, 100000);$new$);

drop function public.__arena_patch_fn(text, text, text);
