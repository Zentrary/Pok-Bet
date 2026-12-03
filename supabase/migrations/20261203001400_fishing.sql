-- Casino pack, part 7: fish-shooting arcade.
--
-- The browser only sends the tapped species and shot stake. This RPC validates
-- the species, takes the stake, rolls a crypto-backed 1..10000 catch ticket and
-- credits the fixed multiplier on a hit. Every species is priced to 96% expected
-- return (multiplier x chance_bp / 10000), so rare fish change volatility only.

/** Server-side species catalogue: id, multiplier and catch chance in basis points. */
create or replace function public.tcg_fish_species(p_species text)
returns jsonb language sql immutable set search_path = public, pg_temp as $function$
  select case lower(coalesce(p_species, ''))
    when 'sardine' then jsonb_build_object('id','sardine','name_th','ปลาซาร์ดีน','name_en','Sardine','multiplier',2,'chance_bp',4800)
    when 'clown'   then jsonb_build_object('id','clown','name_th','ปลาการ์ตูน','name_en','Clownfish','multiplier',3,'chance_bp',3200)
    when 'puffer'  then jsonb_build_object('id','puffer','name_th','ปลาปักเป้า','name_en','Pufferfish','multiplier',5,'chance_bp',1920)
    when 'turtle'  then jsonb_build_object('id','turtle','name_th','เต่าทะเล','name_en','Sea turtle','multiplier',8,'chance_bp',1200)
    when 'ray'     then jsonb_build_object('id','ray','name_th','ปลากระเบน','name_en','Stingray','multiplier',12,'chance_bp',800)
    when 'shark'   then jsonb_build_object('id','shark','name_th','ฉลาม','name_en','Shark','multiplier',25,'chance_bp',384)
    when 'whale'   then jsonb_build_object('id','whale','name_th','วาฬทอง','name_en','Golden whale','multiplier',50,'chance_bp',192)
    when 'dragon'  then jsonb_build_object('id','dragon','name_th','พญามังกรน้ำ','name_en','Sea dragon','multiplier',100,'chance_bp',96)
    else null
  end;
$function$;

create or replace function public.tcg_fish_play(
  p_species text,
  p_stake bigint,
  p_idem text,
  p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid;
  v_cfg jsonb;
  v_min bigint;
  v_max_stake bigint;
  v_species jsonb;
  v_mult integer;
  v_chance integer;
  v_roll integer;
  v_hit boolean;
  v_payout bigint := 0;
  v_cached jsonb;
  v_detail jsonb;
begin
  v_uid := public.tcg_game_guard('fish', 'fish_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  v_species := public.tcg_fish_species(p_species);
  if v_species is null then
    raise exception 'INVALID_SPECIES' using errcode = '22023';
  end if;
  if p_stake is null or p_stake <= 0 then
    raise exception 'POINTS_BELOW_MIN' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':fish:' || p_idem, 0));
  select detail into v_cached from public.tcg_game_rounds
    where user_id = v_uid and game = 'fish' and idempotency_key = p_idem;
  if found then
    return v_cached || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := greatest(1, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('fish_max_stake', 100000)))::bigint;
  if p_stake < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_stake > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_stake, 'fish', p_idem);

  v_mult := (v_species->>'multiplier')::integer;
  v_chance := (v_species->>'chance_bp')::integer;
  v_roll := public.tcg_rand_int(10000);
  v_hit := v_roll <= v_chance;
  if v_hit then v_payout := p_stake * v_mult; end if;

  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'fish', p_idem,
      'fish ' || (v_species->>'id') || ' x' || v_mult);
  end if;

  v_detail := jsonb_build_object(
    'ok', true,
    'game', 'fish',
    'won', v_hit,
    'species', v_species->>'id',
    'species_name_th', v_species->>'name_th',
    'species_name_en', v_species->>'name_en',
    'stake_value', p_stake,
    'roll', v_roll,
    'chance_bp', v_chance,
    'hit', v_hit,
    'multiplier', v_mult,
    'payout_points', v_payout,
    'net', v_payout - p_stake
  );
  perform public.tcg_arcade_record(v_uid, 'fish', p_idem, p_stake, v_payout, v_detail);

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_fish_species(text) from public, anon, authenticated;
revoke all on function public.tcg_fish_play(text, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.tcg_fish_play(text, bigint, text, boolean) to authenticated, service_role;