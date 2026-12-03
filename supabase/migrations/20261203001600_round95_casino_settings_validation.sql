-- Validate per-game casino economy settings at the privileged admin boundary.
create or replace function public.tcg_admin_upsert_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  if not tcg_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_key = 'upgrade_max_chance' then
    if jsonb_typeof(p_value) is distinct from 'number'
      or (p_value #>> '{}')::numeric < 1
      or (p_value #>> '{}')::numeric > 70
      or trunc((p_value #>> '{}')::numeric) <> (p_value #>> '{}')::numeric then
      raise exception 'UPGRADE_MAX_CHANCE_MUST_BE_1_TO_70' using errcode = '22023';
    end if;
  elsif p_key = 'upgrade_difficulty' then
    if jsonb_typeof(p_value) is distinct from 'number'
      or (p_value #>> '{}')::numeric < 25
      or (p_value #>> '{}')::numeric > 200
      or trunc((p_value #>> '{}')::numeric) <> (p_value #>> '{}')::numeric then
      raise exception 'UPGRADE_DIFFICULTY_MUST_BE_25_TO_200' using errcode = '22023';
    end if;
  elsif p_key = 'upgrade_enabled' then
    if jsonb_typeof(p_value) is distinct from 'string'
      or (p_value #>> '{}') not in ('0', '1') then
      raise exception 'UPGRADE_ENABLED_MUST_BE_0_OR_1' using errcode = '22023';
    end if;
  elsif p_key = 'truemoney_receiver_phone' then
    if jsonb_typeof(p_value) is distinct from 'string'
      or (
        (p_value #>> '{}') <> ''
        and (p_value #>> '{}') !~ '^0[0-9]{9}$'
      ) then
      raise exception 'TRUEMONEY_PHONE_MUST_BE_10_DIGITS_STARTING_WITH_0' using errcode = '22023';
    end if;
  elsif p_key in (
    'roulette_enabled', 'sicbo_enabled', 'updown_enabled', 'pokdeng_enabled',
    'videopoker_enabled', 'bingo_enabled', 'fish_enabled'
  ) then
    if jsonb_typeof(p_value) is distinct from 'boolean' then
      raise exception 'CASINO_ENABLED_MUST_BE_BOOLEAN' using errcode = '22023';
    end if;
  elsif p_key ~ '^[a-z0-9]+_(min|max)_stake$' then
    if jsonb_typeof(p_value) is distinct from 'number'
      or (p_value #>> '{}')::numeric < 1
      or (p_value #>> '{}')::numeric > 1000000
      or trunc((p_value #>> '{}')::numeric) <> (p_value #>> '{}')::numeric then
      raise exception 'CASINO_STAKE_LIMIT_MUST_BE_1_TO_1000000' using errcode = '22023';
    end if;
    if p_key like '%\_min\_stake' then
      if (p_value #>> '{}')::bigint > coalesce((
        select (s.value #>> '{}')::bigint from public.tcg_settings s
        where s.key = regexp_replace(p_key, '_min_stake$', '_max_stake')
      ), 100000) then
        raise exception 'CASINO_MIN_STAKE_EXCEEDS_MAX' using errcode = '22023';
      end if;
    elsif (p_value #>> '{}')::bigint < coalesce((
      select (s.value #>> '{}')::bigint from public.tcg_settings s
      where s.key = regexp_replace(p_key, '_max_stake$', '_min_stake')
    ), 10) then
      raise exception 'CASINO_MAX_STAKE_BELOW_MIN' using errcode = '22023';
    end if;
  elsif p_key in (
    'bingo_max_cards', 'bingo_ball_limit', 'bingo_tier1_max_ball',
    'bingo_tier2_max_ball', 'bingo_tier3_max_ball', 'bingo_tier4_max_ball',
    'pokdeng_dealer_draw_max'
  ) then
    if jsonb_typeof(p_value) is distinct from 'number'
      or (p_value #>> '{}')::numeric < 1
      or (p_value #>> '{}')::numeric > 100
      or trunc((p_value #>> '{}')::numeric) <> (p_value #>> '{}')::numeric then
      raise exception 'CASINO_COUNT_MUST_BE_1_TO_100' using errcode = '22023';
    end if;
  elsif p_key ~ '^(roulette|sicbo|updown|pokdeng|videopoker|bingo|fish)_' then
    if jsonb_typeof(p_value) is distinct from 'number'
      or (p_value #>> '{}')::numeric < 0
      or (p_value #>> '{}')::numeric > 1000000 then
      raise exception 'CASINO_ECONOMY_VALUE_OUT_OF_RANGE' using errcode = '22023';
    end if;
    if p_key ~ '_(chance|percent)$' and (p_value #>> '{}')::numeric > 100 then
      raise exception 'CASINO_RATE_MUST_BE_0_TO_100' using errcode = '22023';
    end if;
  end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by)
  values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = auth.uid();

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (
    auth.uid(),
    'admin',
    'upsert_setting',
    'settings',
    p_key,
    jsonb_build_object('value', p_value)
  );

  return jsonb_build_object('ok', true);
end;
$function$;