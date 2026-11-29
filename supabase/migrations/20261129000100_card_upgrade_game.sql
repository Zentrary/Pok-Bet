begin;

-- Submitted cards are kept as history in the vault but become permanently unavailable.
alter table public.tcg_vault_items
  drop constraint if exists tcg_vault_items_status_check;

alter table public.tcg_vault_items
  add constraint tcg_vault_items_status_check
  check (status = any (array[
    'in_vault',
    'buyback_sold',
    'shipping_pending',
    'shipped',
    'delivered',
    'upgrade_consumed'
  ]::text[]));

create table if not exists public.tcg_upgrade_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.tcg_profiles(id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  target_card_id text not null references public.tcg_cards(id),
  input_vault_ids uuid[] not null,
  submitted_value bigint not null check (submitted_value > 0),
  target_value integer not null check (target_value > 0),
  success_chance smallint not null check (success_chance between 1 and 70),
  roll smallint not null check (roll between 1 and 100),
  success boolean not null,
  reward_vault_id uuid references public.tcg_vault_items(id) on delete set null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  constraint tcg_upgrade_attempts_value_check check (target_value > submitted_value),
  constraint tcg_upgrade_attempts_roll_check check (success = (roll <= success_chance)),
  constraint tcg_upgrade_attempts_user_idempotency_key unique (user_id, idempotency_key)
);

alter table public.tcg_upgrade_attempts enable row level security;
revoke all on table public.tcg_upgrade_attempts from public, anon, authenticated;
grant select on table public.tcg_upgrade_attempts to authenticated;

create policy tcg_upgrade_attempts_admin_read
  on public.tcg_upgrade_attempts
  for select
  to authenticated
  using (public.tcg_is_admin());

insert into public.tcg_settings (key, value)
values
  ('upgrade_enabled', '"0"'::jsonb),
  ('upgrade_max_chance', '70'::jsonb),
  ('upgrade_difficulty', '100'::jsonb)
on conflict (key) do nothing;

-- Validate the odds settings in the database as well as in the admin form.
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
  end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by)
  values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = auth.uid();

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'upsert_setting', 'settings', p_key, jsonb_build_object('value', p_value));

  return jsonb_build_object('ok', true);
end;
$function$;

-- Save the three coupled game settings atomically from the admin form.
create or replace function public.tcg_admin_save_upgrade_config(
  p_enabled boolean,
  p_max_chance integer,
  p_difficulty integer
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not tcg_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_max_chance is null or p_max_chance < 1 or p_max_chance > 70 then
    raise exception 'UPGRADE_MAX_CHANCE_MUST_BE_1_TO_70' using errcode = '22023';
  end if;
  if p_difficulty is null or p_difficulty < 25 or p_difficulty > 200 then
    raise exception 'UPGRADE_DIFFICULTY_MUST_BE_25_TO_200' using errcode = '22023';
  end if;

  insert into public.tcg_settings (key, value, updated_at, updated_by)
  values
    ('upgrade_difficulty', to_jsonb(p_difficulty), now(), auth.uid()),
    ('upgrade_enabled', to_jsonb(case when p_enabled then '1' else '0' end), now(), auth.uid()),
    ('upgrade_max_chance', to_jsonb(p_max_chance), now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (
    auth.uid(),
    'admin',
    'update_upgrade_settings',
    'settings',
    'card_upgrade',
    jsonb_build_object(
      'enabled', p_enabled,
      'max_chance', p_max_chance,
      'difficulty_percent', p_difficulty
    )
  );

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.tcg_admin_save_upgrade_config(boolean, integer, integer) from public, anon;
grant execute on function public.tcg_admin_save_upgrade_config(boolean, integer, integer) to authenticated;

create or replace function public.tcg_upgrade_public_config()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_enabled_text text;
  v_cap_text text;
  v_difficulty_text text;
  v_enabled boolean;
  v_cap integer;
  v_difficulty integer;
begin
  select
    max(s.value #>> '{}') filter (where s.key = 'upgrade_enabled'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_max_chance'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_difficulty')
  into v_enabled_text, v_cap_text, v_difficulty_text
  from public.tcg_settings s
  where s.key = any (array['upgrade_enabled', 'upgrade_max_chance', 'upgrade_difficulty']::text[]);

  v_enabled := lower(coalesce(v_enabled_text, '0')) in ('1', 'true', 'on');
  v_cap := case
    when coalesce(v_cap_text, '') ~ '^[0-9]+$' then least(70, greatest(1, v_cap_text::integer))
    else 70
  end;
  v_difficulty := case
    when coalesce(v_difficulty_text, '') ~ '^[0-9]+$' then least(200, greatest(25, v_difficulty_text::integer))
    else 100
  end;

  return jsonb_build_object(
    'enabled', v_enabled,
    'max_chance', v_cap,
    'difficulty_percent', v_difficulty
  );
end;
$function$;

revoke all on function public.tcg_upgrade_public_config() from public;
grant execute on function public.tcg_upgrade_public_config() to anon, authenticated;

create or replace function public.tcg_upgrade_cards(
  p_vault_ids uuid[],
  p_target_card_id text,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_cached jsonb;
  v_cached_target text;
  v_cached_inputs uuid[];
  v_enabled_text text;
  v_cap_text text;
  v_difficulty_text text;
  v_enabled boolean;
  v_cap integer;
  v_difficulty integer;
  v_age smallint;
  v_count integer := 0;
  v_submitted_value bigint := 0;
  v_target_value integer := 0;
  v_target_rarity text;
  v_chance integer := 0;
  v_roll integer := 0;
  v_random_bytes bytea;
  v_random_value bigint;
  v_success boolean := false;
  v_reward_vault_id uuid;
  v_updated integer := 0;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;

  -- Serialize retries of the same operation so duplicate requests cannot consume twice.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idem, 0));
  select a.result, a.target_card_id, a.input_vault_ids
    into v_cached, v_cached_target, v_cached_inputs
    from public.tcg_upgrade_attempts a
    where a.user_id = v_uid and a.idempotency_key = p_idem;
  if found then
    if p_vault_ids is null
       or v_cached_target is distinct from p_target_card_id
       or cardinality(v_cached_inputs) is distinct from cardinality(p_vault_ids)
       or not (v_cached_inputs @> p_vault_ids and p_vault_ids @> v_cached_inputs) then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = '22023';
    end if;
    return v_cached;
  end if;

  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  if p_vault_ids is null or cardinality(p_vault_ids) is null or cardinality(p_vault_ids) = 0 then
    raise exception 'NO_ITEMS' using errcode = '22023';
  end if;
  if cardinality(p_vault_ids) > 10 then
    raise exception 'TOO_MANY_ITEMS' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_vault_ids) as submitted(id) where submitted.id is null)
     or (select count(distinct submitted.id) from unnest(p_vault_ids) as submitted(id)) <> cardinality(p_vault_ids) then
    raise exception 'DUPLICATE_ITEMS' using errcode = '22023';
  end if;
  if p_target_card_id is null or btrim(p_target_card_id) = '' then
    raise exception 'INVALID_TARGET' using errcode = '22023';
  end if;

  select p.age into v_age
    from public.tcg_profiles p
    where p.id = v_uid and p.status = 'active'
    for share;
  if not found then
    raise exception 'ACCOUNT_INACTIVE' using errcode = '42501';
  end if;
  if v_age is null or v_age < 18 then
    raise exception 'AGE_RESTRICTED' using errcode = '42501';
  end if;

  perform 1
    from public.tcg_settings s
    where s.key = any (array['upgrade_enabled', 'upgrade_max_chance', 'upgrade_difficulty']::text[])
    order by s.key
    for share;

  select
    max(s.value #>> '{}') filter (where s.key = 'upgrade_enabled'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_max_chance'),
    max(s.value #>> '{}') filter (where s.key = 'upgrade_difficulty')
  into v_enabled_text, v_cap_text, v_difficulty_text
  from public.tcg_settings s
  where s.key = any (array['upgrade_enabled', 'upgrade_max_chance', 'upgrade_difficulty']::text[]);

  v_enabled := lower(coalesce(v_enabled_text, '0')) in ('1', 'true', 'on');
  if not v_enabled then
    raise exception 'GAME_DISABLED' using errcode = '42501';
  end if;
  v_cap := case
    when coalesce(v_cap_text, '') ~ '^[0-9]+$' then least(70, greatest(1, v_cap_text::integer))
    else 70
  end;
  v_difficulty := case
    when coalesce(v_difficulty_text, '') ~ '^[0-9]+$' then least(200, greatest(25, v_difficulty_text::integer))
    else 100
  end;

  -- Lock only this user's submitted vault rows, then re-check every status server-side.
  perform 1
    from public.tcg_vault_items v
    where v.id = any (p_vault_ids) and v.user_id = v_uid
    order by v.id
    for update;

  select count(*), coalesce(sum(v.buyback_points_snapshot), 0)
    into v_count, v_submitted_value
    from public.tcg_vault_items v
    where v.id = any (p_vault_ids)
      and v.user_id = v_uid
      and v.status = 'in_vault';
  if v_count <> cardinality(p_vault_ids) then
    raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023';
  end if;
  if v_submitted_value <= 0 then
    raise exception 'NOTHING_TO_UPGRADE' using errcode = '22023';
  end if;

  select coalesce(c.buyback_points, 0), c.rarity_tier
    into v_target_value, v_target_rarity
    from public.tcg_cards c
    where c.id = p_target_card_id
    for share;
  if not found or v_target_value <= 0 then
    raise exception 'INVALID_TARGET' using errcode = '22023';
  end if;
  if v_target_value <= v_submitted_value then
    raise exception 'TARGET_NOT_HIGHER' using errcode = '22023';
  end if;

  -- Odds are proportional to submitted value, modified by the admin difficulty,
  -- and then clamped again in SQL so the result can never exceed 70 percent.
  v_chance := greatest(
    1,
    least(v_cap, floor((v_submitted_value::numeric / v_target_value::numeric) * v_difficulty)::integer)
  );

  -- Use unbiased rejection sampling over 32 cryptographically random bits.
  loop
    v_random_bytes := extensions.gen_random_bytes(4);
    v_random_value :=
      get_byte(v_random_bytes, 0)::bigint * 16777216 +
      get_byte(v_random_bytes, 1)::bigint * 65536 +
      get_byte(v_random_bytes, 2)::bigint * 256 +
      get_byte(v_random_bytes, 3)::bigint;
    exit when v_random_value < 4294967200;
  end loop;
  v_roll := (v_random_value % 100)::integer + 1;
  v_success := v_roll <= v_chance;

  update public.tcg_vault_items v
    set status = 'upgrade_consumed', updated_at = now()
    where v.id = any (p_vault_ids)
      and v.user_id = v_uid
      and v.status = 'in_vault';
  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(p_vault_ids) then
    raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023';
  end if;

  if v_success then
    insert into public.tcg_vault_items (user_id, card_id, rarity_tier, status, buyback_points_snapshot)
    values (v_uid, p_target_card_id, v_target_rarity, 'in_vault', v_target_value)
    returning id into v_reward_vault_id;
  end if;

  v_result := jsonb_build_object(
    'ok', true,
    'success', v_success,
    'chance', v_chance,
    'submitted_value', v_submitted_value,
    'target_value', v_target_value,
    'consumed_count', v_count,
    'reward_vault_id', v_reward_vault_id
  );

  insert into public.tcg_upgrade_attempts (
    user_id,
    idempotency_key,
    target_card_id,
    input_vault_ids,
    submitted_value,
    target_value,
    success_chance,
    roll,
    success,
    reward_vault_id,
    result
  )
  values (
    v_uid,
    p_idem,
    p_target_card_id,
    p_vault_ids,
    v_submitted_value,
    v_target_value,
    v_chance,
    v_roll,
    v_success,
    v_reward_vault_id,
    v_result
  );

  return v_result;
end;
$function$;

revoke all on function public.tcg_upgrade_cards(uuid[], text, text, boolean) from public, anon;
grant execute on function public.tcg_upgrade_cards(uuid[], text, text, boolean) to authenticated;

commit;
