-- The TrueMoney receiving wallet is an operational setting, not a secret.
-- Keep it admin-only in tcg_settings (it is deliberately absent from the
-- public settings whitelist) and validate it at the database boundary.
insert into public.tcg_settings (key, value, updated_at)
values ('truemoney_receiver_phone', '""'::jsonb, now())
on conflict (key) do nothing;

create or replace function public.tcg_admin_upsert_setting(p_key text, p_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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