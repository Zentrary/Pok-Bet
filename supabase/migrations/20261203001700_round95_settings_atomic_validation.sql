-- Round 95 follow-up: atomic per-game settings saves, aligned validation and
-- correct zero-profit handling for 1-point Pok Deng hands.

-- The admin toggle contract is the same "1"/"0" string used by every other game.
update public.tcg_settings s
   set value = to_jsonb(case when public.tcg_game_enabled(s.key) then '1' else '0' end),
       updated_at = now()
 where s.key in (
   'roulette_enabled', 'sicbo_enabled', 'updown_enabled', 'pokdeng_enabled',
   'videopoker_enabled', 'bingo_enabled', 'fish_enabled'
 );

-- Atomic batch save: every changed key for a game is validated against the
-- pending values first, so a min/max pair can be narrowed in one save without
-- tripping over the old row halfway through.
create or replace function public.tcg_admin_upsert_settings(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_key text;
  v_value jsonb;
  v_other_key text;
  v_other numeric;
  v_count integer := 0;
begin
  if not public.tcg_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if jsonb_typeof(p_settings) is distinct from 'object' then
    raise exception 'SETTINGS_MUST_BE_OBJECT' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_settings) loop
    if v_key = 'upgrade_max_chance' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 1
        or (v_value #>> '{}')::numeric > 70
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'UPGRADE_MAX_CHANCE_MUST_BE_1_TO_70' using errcode = '22023';
      end if;
    elsif v_key = 'upgrade_difficulty' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 25
        or (v_value #>> '{}')::numeric > 200
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'UPGRADE_DIFFICULTY_MUST_BE_25_TO_200' using errcode = '22023';
      end if;
    elsif v_key = 'upgrade_enabled' then
      if jsonb_typeof(v_value) is distinct from 'string'
        or (v_value #>> '{}') not in ('0', '1') then
        raise exception 'UPGRADE_ENABLED_MUST_BE_0_OR_1' using errcode = '22023';
      end if;
    elsif v_key = 'truemoney_receiver_phone' then
      if jsonb_typeof(v_value) is distinct from 'string'
        or (
          (v_value #>> '{}') <> ''
          and (v_value #>> '{}') !~ '^0[0-9]{9}$'
        ) then
        raise exception 'TRUEMONEY_PHONE_MUST_BE_10_DIGITS_STARTING_WITH_0' using errcode = '22023';
      end if;
    elsif v_key in (
      'roulette_enabled', 'sicbo_enabled', 'updown_enabled', 'pokdeng_enabled',
      'videopoker_enabled', 'bingo_enabled', 'fish_enabled'
    ) then
      if not (
        (jsonb_typeof(v_value) = 'string' and (v_value #>> '{}') in ('0', '1'))
        or jsonb_typeof(v_value) = 'boolean'
      ) then
        raise exception 'CASINO_ENABLED_MUST_BE_0_OR_1' using errcode = '22023';
      end if;
    elsif v_key ~ '^[a-z0-9]+_(min|max)_stake$' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 1
        or (v_value #>> '{}')::numeric > 100000
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'CASINO_STAKE_LIMIT_MUST_BE_1_TO_100000' using errcode = '22023';
      end if;
      if v_key like '%\_min\_stake' then
        v_other_key := regexp_replace(v_key, '_min_stake$', '_max_stake');
        v_other := case
          when p_settings ? v_other_key then (p_settings ->> v_other_key)::numeric
          else (select (s.value #>> '{}')::numeric from public.tcg_settings s where s.key = v_other_key)
        end;
        if (v_value #>> '{}')::numeric > coalesce(v_other, 100000) then
          raise exception 'CASINO_MIN_STAKE_EXCEEDS_MAX' using errcode = '22023';
        end if;
      else
        v_other_key := regexp_replace(v_key, '_max_stake$', '_min_stake');
        v_other := case
          when p_settings ? v_other_key then (p_settings ->> v_other_key)::numeric
          else (select (s.value #>> '{}')::numeric from public.tcg_settings s where s.key = v_other_key)
        end;
        if (v_value #>> '{}')::numeric < coalesce(v_other, 10) then
          raise exception 'CASINO_MAX_STAKE_BELOW_MIN' using errcode = '22023';
        end if;
      end if;
    elsif v_key = 'bingo_max_cards' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 1
        or (v_value #>> '{}')::numeric > 4
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'BINGO_MAX_CARDS_MUST_BE_1_TO_4' using errcode = '22023';
      end if;
    elsif v_key = 'bingo_ball_limit' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 10
        or (v_value #>> '{}')::numeric > 40
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'BINGO_BALL_LIMIT_MUST_BE_10_TO_40' using errcode = '22023';
      end if;
    elsif v_key in (
      'bingo_tier1_max_ball', 'bingo_tier2_max_ball',
      'bingo_tier3_max_ball', 'bingo_tier4_max_ball'
    ) then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 1
        or (v_value #>> '{}')::numeric > 40
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'BINGO_TIER_BALL_MUST_BE_1_TO_40' using errcode = '22023';
      end if;
    elsif v_key = 'pokdeng_dealer_draw_max' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 0
        or (v_value #>> '{}')::numeric > 9
        or trunc((v_value #>> '{}')::numeric) <> (v_value #>> '{}')::numeric then
        raise exception 'POKDENG_DEALER_DRAW_MUST_BE_0_TO_9' using errcode = '22023';
      end if;
    elsif v_key ~ '^(roulette|sicbo|updown|pokdeng|videopoker|bingo|fish)_' then
      if jsonb_typeof(v_value) is distinct from 'number'
        or (v_value #>> '{}')::numeric < 0
        or (v_value #>> '{}')::numeric > 1000000 then
        raise exception 'CASINO_ECONOMY_VALUE_OUT_OF_RANGE' using errcode = '22023';
      end if;
      if v_key ~ '_(chance|percent)$' and (v_value #>> '{}')::numeric > 100 then
        raise exception 'CASINO_RATE_MUST_BE_0_TO_100' using errcode = '22023';
      end if;
    end if;
  end loop;

  -- Bingo's tier boundaries must stay ordered even when edited one at a time.
  if p_settings ?| array[
    'bingo_tier1_max_ball', 'bingo_tier2_max_ball',
    'bingo_tier3_max_ball', 'bingo_tier4_max_ball', 'bingo_ball_limit'
  ] then
    if not (
      coalesce((p_settings ->> 'bingo_tier1_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier1_max_ball', 20)) <
      coalesce((p_settings ->> 'bingo_tier2_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier2_max_ball', 25))
      and coalesce((p_settings ->> 'bingo_tier2_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier2_max_ball', 25)) <
      coalesce((p_settings ->> 'bingo_tier3_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier3_max_ball', 30))
      and coalesce((p_settings ->> 'bingo_tier3_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier3_max_ball', 30)) <
      coalesce((p_settings ->> 'bingo_tier4_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier4_max_ball', 35))
      and coalesce((p_settings ->> 'bingo_tier4_max_ball')::numeric,
        public.tcg_setting_num('bingo_tier4_max_ball', 35)) <=
      coalesce((p_settings ->> 'bingo_ball_limit')::numeric,
        public.tcg_setting_num('bingo_ball_limit', 40))
    ) then
      raise exception 'BINGO_TIERS_MUST_BE_ASCENDING' using errcode = '22023';
    end if;
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_settings) loop
    insert into public.tcg_settings (key, value, updated_at, updated_by)
    values (v_key, v_value, now(), auth.uid())
    on conflict (key) do update
      set value = excluded.value,
          updated_at = now(),
          updated_by = auth.uid();

    insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
    values (
      auth.uid(), 'admin', 'upsert_setting', 'settings', v_key,
      jsonb_build_object('value', v_value)
    );
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$function$;

revoke all on function public.tcg_admin_upsert_settings(jsonb) from public, anon;
grant execute on function public.tcg_admin_upsert_settings(jsonb) to authenticated, service_role;

create or replace function public.tcg_admin_upsert_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  return public.tcg_admin_upsert_settings(jsonb_build_object(p_key, p_value));
end;
$function$;

-- Keep the public config booleans unambiguous for browsers; the enabled parser
-- also accepts legacy boolean rows.
create or replace function public.__arena_patch_fn_95(p_name text, p_old text, p_new text)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = p_name;
  if v_def is null then raise exception 'function % not found', p_name; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'pattern missing in %: %', p_name, left(p_old, 100);
  end if;
  execute replace(v_def, p_old, p_new);
end $function$;

select public.__arena_patch_fn_95(
  'tcg_pokdeng_finish',
  $old$v_profit := greatest(1, floor((v_stake * public.tcg_setting_int('pokdeng_win_profit_percent', 60, 0, 500) * v_pm) / 100.0))::bigint;$old$,
  $new$v_profit := floor((v_stake * public.tcg_setting_int('pokdeng_win_profit_percent', 60, 0, 500) * v_pm) / 100.0)::bigint;
    if v_profit = 0 and v_pm > 0
      and public.tcg_setting_int('pokdeng_win_profit_percent', 60, 0, 500) > 0 then
      v_profit := 1;
    end if;$new$
);

drop function public.__arena_patch_fn_95(text, text, text);
