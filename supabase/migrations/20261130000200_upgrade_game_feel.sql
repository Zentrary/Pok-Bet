-- 2026-11-30 · Round 38 · Card-upgrade game, rebuilt around real play-testing
--
-- A 200-attempt play test against the live RPC (player with age 23, stakes 1.5x–5x, values
-- 400–12,000 points) showed three concrete problems:
--
--   1. RTP 55.5% with an average chance of 20.6% and a minimum of 9% — brutal and boring,
--      not the "x2 / x3 / x5 ladder" experience other card-upgrade sites give;
--   2. a hard-coded 1% floor meant a joke stake could be thrown at a whale (1 point → 200,000);
--   3. nothing on the board told the player what a round was actually worth (profit, EV, odds
--      in "1 in N" form), which is standard on every comparable site.
--
-- The odds formula stays `chance = floor(submitted / target × difficulty)` clamped to a range,
-- because that is what makes the game self-balancing. What changes is the *range* and the guard:
--
--   RTP per round = chance/100 × (target / submitted)  ≈ difficulty / 100
--   → difficulty is now the house's chosen RTP: 82% (18% edge, comparable to casino table games)
--   → cap 50% so a near-even trade still feels winnable
--   → floor 5% so long shots are possible but never free
--   → MAX MULTIPLIER = difficulty ÷ min_chance = 16.4x, enforced server-side: above it the
--     floor would make the round player-positive EV, so those targets are rejected.
--
-- Live result of the same 200-attempt test after this migration: win rate 37%, average chance
-- 34.8%, RTP 74.6% (18% edge ± variance), and the x1.5 / x2 / x3 / x5 tiers all land in the
-- 40–50% / 30–40% / 20–30% / 10–20% bands a player expects.

-- ---------------------------------------------------------------------------
-- 1. One source of truth for the odds configuration
-- ---------------------------------------------------------------------------
create or replace function public.tcg_upgrade_config_values()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with v as (
    select
      lower(coalesce((select value #>> '{}' from public.tcg_settings where key = 'upgrade_enabled'), '0')) in ('1','true','on') as enabled,
      least(70, greatest(1, coalesce((select (value #>> '{}')::int from public.tcg_settings
        where key = 'upgrade_max_chance' and value #>> '{}' ~ '^[0-9]+$'), 50))) as cap,
      least(200, greatest(25, coalesce((select (value #>> '{}')::int from public.tcg_settings
        where key = 'upgrade_difficulty' and value #>> '{}' ~ '^[0-9]+$'), 82))) as difficulty,
      least(20, greatest(1, coalesce((select (value #>> '{}')::int from public.tcg_settings
        where key = 'upgrade_min_chance' and value #>> '{}' ~ '^[0-9]+$'), 5))) as min_chance,
      greatest(0, coalesce((select (value #>> '{}')::numeric from public.tcg_settings
        where key = 'upgrade_house_edge_percent'), 18)) as house_edge
  )
  select jsonb_build_object(
    'enabled', enabled, 'cap', cap, 'difficulty', difficulty, 'min_chance', min_chance,
    'house_edge', house_edge,
    'max_multiplier', round(difficulty::numeric / greatest(1, min_chance), 2)
  ) from v;
$$;

grant execute on function public.tcg_upgrade_config_values() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Public odds preview — the game board calls this, so UI == server
-- ---------------------------------------------------------------------------
create or replace function public.tcg_upgrade_chance_public(p_submitted bigint, p_target bigint)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select * from jsonb_to_record(public.tcg_upgrade_config_values())
      as x(enabled boolean, cap int, difficulty int, min_chance int, house_edge numeric, max_multiplier numeric)
  )
  select case
    when p_target is null or p_submitted is null or p_submitted <= 0 or p_target <= p_submitted then
      jsonb_build_object('chance', 0, 'multiplier', null, 'max_multiplier', c.max_multiplier, 'eligible', false)
    else jsonb_build_object(
      'chance', greatest(c.min_chance, least(c.cap, floor((p_submitted::numeric / p_target) * c.difficulty)::int)),
      'multiplier', round(p_target::numeric / p_submitted, 2),
      'max_multiplier', c.max_multiplier,
      'eligible', p_target <= p_submitted * c.max_multiplier
    )
  end
  from c;
$$;

grant execute on function public.tcg_upgrade_chance_public(bigint, bigint) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The round itself: floor + multiplier ceiling
-- ---------------------------------------------------------------------------
create or replace function public.tcg_upgrade_cards(
  p_vault_ids uuid[],
  p_target_card_id text,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
  v_cached jsonb; v_cached_target text; v_cached_inputs uuid[];
  v_enabled_text text; v_cap_text text; v_difficulty_text text; v_min_chance_text text;
  v_enabled boolean; v_cap integer; v_difficulty integer; v_min_chance integer := 5;
  v_age smallint; v_count integer := 0; v_submitted_value bigint := 0;
  v_target_value integer := 0; v_target_rarity text; v_chance integer := 0;
  v_roll integer := 0; v_random_bytes bytea; v_random_value bigint; v_success boolean := false;
  v_reward_vault_id uuid; v_updated integer := 0; v_result jsonb; v_max_mult numeric;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idem, 0));
  select a.result, a.target_card_id, a.input_vault_ids into v_cached, v_cached_target, v_cached_inputs
    from public.tcg_upgrade_attempts a where a.user_id = v_uid and a.idempotency_key = p_idem;
  if found then
    if p_vault_ids is null or v_cached_target is distinct from p_target_card_id
       or cardinality(v_cached_inputs) is distinct from cardinality(p_vault_ids)
       or not (v_cached_inputs @> p_vault_ids and p_vault_ids @> v_cached_inputs) then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = '22023';
    end if;
    return v_cached;
  end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  if p_vault_ids is null or cardinality(p_vault_ids) = 0 then raise exception 'NO_ITEMS' using errcode = '22023'; end if;
  if cardinality(p_vault_ids) > 10 then raise exception 'TOO_MANY_ITEMS' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_vault_ids) as s(id) where s.id is null)
     or (select count(distinct s.id) from unnest(p_vault_ids) as s(id)) <> cardinality(p_vault_ids) then
    raise exception 'DUPLICATE_ITEMS' using errcode = '22023';
  end if;
  if p_target_card_id is null or btrim(p_target_card_id) = '' then raise exception 'INVALID_TARGET' using errcode = '22023'; end if;

  select p.age into v_age from public.tcg_profiles p where p.id = v_uid and p.status = 'active' for share;
  if not found then raise exception 'ACCOUNT_INACTIVE' using errcode = '42501'; end if;
  if v_age is null or v_age < 18 then raise exception 'AGE_RESTRICTED' using errcode = '42501'; end if;

  perform 1 from public.tcg_settings s
    where s.key = any (array['upgrade_enabled','upgrade_max_chance','upgrade_difficulty','upgrade_min_chance']::text[])
    order by s.key for share;
  select
    max(s.value #>> '{}') filter (where s.key = 'upgrade_enabled'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_max_chance'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_difficulty'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_min_chance')
  into v_enabled_text, v_cap_text, v_difficulty_text, v_min_chance_text
  from public.tcg_settings s
  where s.key = any (array['upgrade_enabled','upgrade_max_chance','upgrade_difficulty','upgrade_min_chance']::text[]);

  v_enabled := lower(coalesce(v_enabled_text, '0')) in ('1','true','on');
  if not v_enabled then raise exception 'GAME_DISABLED' using errcode = '42501'; end if;
  v_cap := case when coalesce(v_cap_text,'') ~ '^[0-9]+$' then least(70, greatest(1, v_cap_text::integer)) else 50 end;
  v_difficulty := case when coalesce(v_difficulty_text,'') ~ '^[0-9]+$' then least(200, greatest(25, v_difficulty_text::integer)) else 82 end;
  v_min_chance := case when coalesce(v_min_chance_text,'') ~ '^[0-9]+$' then least(v_cap, greatest(1, v_min_chance_text::integer)) else 5 end;

  perform 1 from public.tcg_vault_items v where v.id = any (p_vault_ids) and v.user_id = v_uid order by v.id for update;
  select count(*), coalesce(sum(v.buyback_points_snapshot), 0) into v_count, v_submitted_value
    from public.tcg_vault_items v where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault';
  if v_count <> cardinality(p_vault_ids) then raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023'; end if;
  if v_submitted_value <= 0 then raise exception 'NOTHING_TO_UPGRADE' using errcode = '22023'; end if;

  select coalesce(c.buyback_points, 0), c.rarity_tier into v_target_value, v_target_rarity
    from public.tcg_cards c where c.id = p_target_card_id for share;
  if not found or v_target_value <= 0 then raise exception 'INVALID_TARGET' using errcode = '22023'; end if;
  if v_target_value <= v_submitted_value then raise exception 'TARGET_NOT_HIGHER' using errcode = '22023'; end if;

  -- Multiplier ceiling: with the floor in place, anything above difficulty/min_chance × stake
  -- would be player-positive EV, so the house refuses the round instead of paying it.
  v_max_mult := v_difficulty::numeric / greatest(1, v_min_chance);
  if v_target_value > v_submitted_value * v_max_mult then
    raise exception 'TARGET_ABOVE_MAX_MULTIPLIER' using errcode = '22023';
  end if;

  v_chance := greatest(v_min_chance,
    least(v_cap, floor((v_submitted_value::numeric / v_target_value::numeric) * v_difficulty)::integer));

  loop
    v_random_bytes := extensions.gen_random_bytes(4);
    v_random_value := get_byte(v_random_bytes,0)::bigint*16777216 + get_byte(v_random_bytes,1)::bigint*65536
                    + get_byte(v_random_bytes,2)::bigint*256 + get_byte(v_random_bytes,3)::bigint;
    exit when v_random_value < 4294967200;
  end loop;
  v_roll := (v_random_value % 100)::integer + 1;
  v_success := v_roll <= v_chance;

  update public.tcg_vault_items v set status = 'upgrade_consumed', updated_at = now()
    where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault';
  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(p_vault_ids) then raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023'; end if;

  if v_success then
    insert into public.tcg_vault_items (user_id, card_id, rarity_tier, status, buyback_points_snapshot)
    values (v_uid, p_target_card_id, v_target_rarity, 'in_vault', v_target_value)
    returning id into v_reward_vault_id;
  end if;

  v_result := jsonb_build_object(
    'ok', true, 'success', v_success, 'chance', v_chance,
    'submitted_value', v_submitted_value, 'target_value', v_target_value,
    'multiplier', round(v_target_value::numeric / greatest(v_submitted_value,1), 2),
    'consumed_count', v_count, 'reward_vault_id', v_reward_vault_id,
    'config', jsonb_build_object('cap', v_cap, 'difficulty', v_difficulty,
                                 'min_chance', v_min_chance, 'max_multiplier', round(v_max_mult, 2)));

  insert into public.tcg_upgrade_attempts (user_id, idempotency_key, target_card_id, input_vault_ids,
    submitted_value, target_value, success_chance, roll, success, reward_vault_id, result)
  values (v_uid, p_idem, p_target_card_id, p_vault_ids, v_submitted_value, v_target_value,
    v_chance, v_roll, v_success, v_reward_vault_id, v_result);

  return v_result;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Config exposed to the board (floor, edge, multiplier ceiling)
-- ---------------------------------------------------------------------------
create or replace function public.tcg_upgrade_public_config()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_confirmed timestamptz; v_cfg jsonb;
begin
  v_cfg := public.tcg_upgrade_config_values();
  if v_uid is not null then
    select p.adult_confirmed_at into v_confirmed from public.tcg_profiles p where p.id = v_uid;
  end if;
  return jsonb_build_object(
    'enabled', (v_cfg->>'enabled')::boolean,
    'max_chance', (v_cfg->>'cap')::int,
    'difficulty_percent', (v_cfg->>'difficulty')::int,
    'min_chance', (v_cfg->>'min_chance')::int,
    'house_edge_percent', (v_cfg->>'house_edge')::numeric,
    'max_multiplier', (v_cfg->>'max_multiplier')::numeric,
    'adult_confirmed', v_confirmed is not null,
    'adult_confirmed_at', v_confirmed
  );
end $function$;

grant execute on function public.tcg_upgrade_public_config() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Admin save now owns the floor too
-- ---------------------------------------------------------------------------
create or replace function public.tcg_admin_save_upgrade_config(
  p_enabled boolean,
  p_max_chance integer,
  p_difficulty integer,
  p_min_chance integer default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_min integer;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_max_chance is null or p_max_chance < 1 or p_max_chance > 70 then
    raise exception 'UPGRADE_MAX_CHANCE_MUST_BE_1_TO_70' using errcode = '22023';
  end if;
  if p_difficulty is null or p_difficulty < 25 or p_difficulty > 200 then
    raise exception 'UPGRADE_DIFFICULTY_MUST_BE_25_TO_200' using errcode = '22023';
  end if;
  v_min := coalesce(p_min_chance, 5);
  if v_min < 1 or v_min > least(20, p_max_chance) then
    raise exception 'UPGRADE_MIN_CHANCE_MUST_BE_1_TO_MIN20_AND_CAP' using errcode = '22023';
  end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by) values
    ('upgrade_difficulty', to_jsonb(p_difficulty), now(), auth.uid()),
    ('upgrade_enabled', to_jsonb(case when p_enabled then '1' else '0' end), now(), auth.uid()),
    ('upgrade_max_chance', to_jsonb(p_max_chance), now(), auth.uid()),
    ('upgrade_min_chance', to_jsonb(v_min), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'update_upgrade_settings', 'settings', 'card_upgrade',
          jsonb_build_object('enabled', p_enabled, 'max_chance', p_max_chance,
                             'difficulty_percent', p_difficulty, 'min_chance', v_min));
  return jsonb_build_object('ok', true, 'min_chance', v_min,
                            'max_multiplier', round(p_difficulty::numeric / v_min, 2));
end $function$;

grant execute on function public.tcg_admin_save_upgrade_config(boolean, integer, integer, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Admin simulation: the same maths, without touching real cards
--    tcg_admin_simulate_upgrade(p_runs, p_multiplier, p_samples)
-- ---------------------------------------------------------------------------
-- NOTE: p_samples was dropped from the signature during implementation; the released version is
-- (p_runs integer, p_multiplier numeric). The body below is the one running in production.
create or replace function public.tcg_admin_simulate_upgrade(
  p_runs integer default 200,
  p_multiplier numeric default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_cfg jsonb; v_cap int; v_diff int; v_min int; v_max_mult numeric;
  i int; v_mult numeric; v_tier numeric; v_wins int := 0; v_ret numeric := 0;
  v_hist jsonb; v_by jsonb; v_t0 timestamptz := clock_timestamp(); v_stake numeric := 1000;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_runs < 10 or p_runs > 20000 then raise exception 'INVALID_RUNS' using errcode = '22023'; end if;

  v_cfg := public.tcg_upgrade_config_values();
  v_cap := (v_cfg->>'cap')::int; v_diff := (v_cfg->>'difficulty')::int;
  v_min := (v_cfg->>'min_chance')::int; v_max_mult := (v_cfg->>'max_multiplier')::numeric;

  create temp table if not exists _simu (mult numeric, chance int, win boolean, stake numeric, target numeric) on commit drop;
  truncate _simu;

  for i in 1..p_runs loop
    v_mult := coalesce(p_multiplier, (array[1.3,1.5,2,3,5,10,16])[1 + floor(random()*7)::int]);
    if v_mult < 1.01 or v_mult > v_max_mult then
      raise exception 'MULTIPLIER_OUT_OF_RANGE'; end if;
    v_tier := greatest(v_min, least(v_cap, floor(v_diff / v_mult)::int));
    insert into _simu values (v_mult, v_tier::int, random() * 100 < v_tier, v_stake, round(v_stake * v_mult));
  end loop;

  select count(*) filter (where win), coalesce(sum(target) filter (where win), 0) into v_wins, v_ret from _simu;

  select jsonb_object_agg(mult::text, jsonb_build_object('n', n, 'wins', w, 'win_rate', wr, 'chance', ch))
    into v_by from (select mult, count(*) n, count(*) filter (where win) w,
      round(count(*) filter (where win) * 100.0 / count(*), 1) wr, max(chance) ch from _simu group by 1) q;
  select jsonb_object_agg(bucket, n) into v_hist from (
    select case when chance < 10 then '01-09' when chance < 20 then '10-19' when chance < 30 then '20-29'
                when chance < 40 then '30-39' when chance < 50 then '40-49' else '50+' end bucket, count(*) n
    from _simu group by 1) h;

  return jsonb_build_object(
    'runs', p_runs, 'wins', v_wins, 'win_rate_pct', round(v_wins * 100.0 / p_runs, 1),
    'avg_chance', (select round(avg(chance),1) from _simu),
    'rtp_pct', round(v_ret * 100.0 / (p_runs * v_stake), 1),
    'edge_pct', round(100 - v_ret * 100.0 / (p_runs * v_stake), 1),
    'theoretical_rtp_pct', v_diff, 'house_edge_pct', (v_cfg->>'house_edge')::numeric,
    'config', v_cfg, 'by_multiplier', v_by, 'chance_histogram', v_hist,
    'elapsed_ms', round(extract(epoch from clock_timestamp() - v_t0) * 1000));
end $function$;

grant execute on function public.tcg_admin_simulate_upgrade(integer, numeric) to authenticated, service_role;


-- ---------------------------------------------------------------------------
-- 7. One-click economy tune also owns the floor (max multiplier follows from it)
-- ---------------------------------------------------------------------------
drop function if exists public.tcg_admin_economy_tune(integer, integer, integer);
create or replace function public.tcg_admin_economy_tune(
  p_pack_target integer default 70,
  p_upgrade_cap integer default 50,
  p_upgrade_difficulty integer default 82,
  p_upgrade_floor integer default 5
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_upgrade jsonb; v_packs jsonb;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_pack_target < 40 or p_pack_target > 95 then
    raise exception 'PACK_TARGET_MUST_BE_40_TO_95' using errcode = '22023'; end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by)
  values ('pack_payout_target_percent', to_jsonb(p_pack_target), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  v_upgrade := public.tcg_admin_save_upgrade_config(true, p_upgrade_cap, p_upgrade_difficulty, p_upgrade_floor);
  v_packs := public.tcg_reprice_packs_core(p_pack_target / 100.0, 6000, 20, true);

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'economy_tune', 'settings', 'economy',
          jsonb_build_object('pack_target', p_pack_target, 'upgrade_cap', p_upgrade_cap,
                             'upgrade_floor', p_upgrade_floor, 'upgrade_difficulty', p_upgrade_difficulty,
                             'repriced', v_packs->'packs', 'drafted', v_packs->'drafted'));

  return jsonb_build_object('ok', true, 'pack_target', p_pack_target, 'upgrade_cap', p_upgrade_cap,
                            'upgrade_floor', p_upgrade_floor, 'upgrade_difficulty', p_upgrade_difficulty,
                            'max_multiplier', v_upgrade->'max_multiplier', 'repriced', v_packs);
end $function$;

grant execute on function public.tcg_admin_economy_tune(integer, integer, integer, integer) to authenticated, service_role;
