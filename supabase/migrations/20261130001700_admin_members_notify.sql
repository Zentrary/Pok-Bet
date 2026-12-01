-- Round 53: (item 1) admin member management — create/edit members, full detail +
-- history RPCs; (item 3) Discord webhook notifications with multiple webhooks
-- routed per event type.
--
-- Member create/update has to touch auth.users/auth.identities (email + password
-- live there), which the client cannot do — both are admin-guarded SECURITY
-- DEFINER RPCs writing an audit row, matching every other tcg_admin_* function.
-- New auth rows are inserted with exactly the shape GoTrue writes (identity
-- provider_id = email, identity_data {sub,email,email_verified}), so the
-- existing tcg_on_auth_user_created trigger builds profile + wallet as usual.
--
-- Notifications: one row per webhook (name, url, subscribed events, enabled).
-- Domain triggers on topups/withdrawals/profiles call tcg_notify_dispatch,
-- which fans out through pg_net (async — the money transaction never waits on
-- Discord and a dead webhook can never roll it back).

-- ---------------------------------------------------------------------------
-- Webhook registry (secrets: reachable only through the admin RPCs below)
-- ---------------------------------------------------------------------------
create table if not exists public.tcg_notify_webhooks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  events text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.tcg_notify_webhooks enable row level security;
-- no client policies on purpose: webhook URLs are secrets

/** Fan one event out to every subscribed, enabled webhook. Never raises. */
create or replace function public.tcg_notify_dispatch(p_event text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_hook record;
  v_color integer := case p_event
    when 'topup_new' then 3066993
    when 'topup_approved' then 3066993
    when 'topup_rejected' then 15158332
    when 'withdraw_new' then 16089675
    when 'withdraw_approved' then 3447003
    when 'withdraw_paid' then 3066993
    when 'withdraw_rejected' then 15158332
    when 'member_new' then 8149503
    else 8149503
  end;
begin
  for v_hook in
    select w.url from public.tcg_notify_webhooks w
    where w.enabled and p_event = any (w.events)
  loop
    begin
      perform net.http_post(
        url := v_hook.url,
        body := jsonb_build_object('embeds', jsonb_build_array(jsonb_build_object(
          'title', p_title,
          'description', p_body,
          'color', v_color,
          'timestamp', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        ))),
        headers := '{"Content-Type":"application/json"}'::jsonb
      );
    exception when others then
      null; -- one bad webhook must not affect the others or the caller
    end;
  end loop;
exception when others then
  null;
end $function$;

-- ---------------------------------------------------------------------------
-- Domain triggers
-- ---------------------------------------------------------------------------
create or replace function public.tcg_notify_topup()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  if tg_op = 'INSERT' then
    perform public.tcg_notify_dispatch('topup_new', 'คำขอเติมเงินใหม่',
      format('ผู้ใช้: %s%sจำนวน: %s บาท → %s พอยต์%sอ้างอิง: %s',
        coalesce(new.username_snapshot, '-'), E'\n',
        trim(to_char(new.amount_thb, 'FM999,999,990.00')), new.points, E'\n',
        coalesce(new.ref_code, '-')));
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.tcg_notify_dispatch('topup_approved', 'อนุมัติการเติมเงินแล้ว',
        format('ผู้ใช้: %s%sจำนวน: %s บาท → %s พอยต์%sอ้างอิง: %s',
          coalesce(new.username_snapshot, '-'), E'\n',
          trim(to_char(new.amount_thb, 'FM999,999,990.00')), new.points, E'\n',
          coalesce(new.ref_code, '-')));
    elsif new.status = 'rejected' then
      perform public.tcg_notify_dispatch('topup_rejected', 'ปฏิเสธคำขอเติมเงิน',
        format('ผู้ใช้: %s%sจำนวน: %s บาท%sอ้างอิง: %s%sเหตุผล: %s',
          coalesce(new.username_snapshot, '-'), E'\n',
          trim(to_char(new.amount_thb, 'FM999,999,990.00')), E'\n',
          coalesce(new.ref_code, '-'), E'\n', coalesce(new.reject_reason, '-')));
    end if;
  end if;
  return new;
end $function$;

create or replace function public.tcg_notify_withdrawal()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  if tg_op = 'INSERT' then
    perform public.tcg_notify_dispatch('withdraw_new', 'คำขอถอนเงินใหม่',
      format('ผู้ใช้: %s%sถอน: %s พอยต์ → %s บาท (รับจริง %s)%sธนาคาร: %s %s%sอ้างอิง: %s',
        coalesce(new.username_snapshot, '-'), E'\n',
        new.points_spent, trim(to_char(new.amount_thb, 'FM999,999,990.00')),
        trim(to_char(new.receive_thb, 'FM999,999,990.00')), E'\n',
        coalesce(new.bank_name, '-'), coalesce(new.account_no, '-'), E'\n',
        coalesce(new.ref_code, '-')));
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.tcg_notify_dispatch('withdraw_approved', 'อนุมัติคำขอถอนเงิน',
        format('ผู้ใช้: %s%sจำนวน: %s บาท%sอ้างอิง: %s',
          coalesce(new.username_snapshot, '-'), E'\n',
          trim(to_char(new.amount_thb, 'FM999,999,990.00')), E'\n',
          coalesce(new.ref_code, '-')));
    elsif new.status = 'paid' then
      perform public.tcg_notify_dispatch('withdraw_paid', 'จ่ายเงินถอนแล้ว',
        format('ผู้ใช้: %s%sจำนวน: %s บาท%sอ้างอิง: %s',
          coalesce(new.username_snapshot, '-'), E'\n',
          trim(to_char(new.amount_thb, 'FM999,999,990.00')), E'\n',
          coalesce(new.ref_code, '-')));
    elsif new.status in ('rejected', 'cancelled') then
      perform public.tcg_notify_dispatch('withdraw_rejected', 'ปฏิเสธคำขอถอนเงิน',
        format('ผู้ใช้: %s%sจำนวน: %s บาท%sอ้างอิง: %s%sเหตุผล: %s',
          coalesce(new.username_snapshot, '-'), E'\n',
          trim(to_char(new.amount_thb, 'FM999,999,990.00')), E'\n',
          coalesce(new.ref_code, '-'), E'\n', coalesce(new.reject_reason, '-')));
    end if;
  end if;
  return new;
end $function$;

create or replace function public.tcg_notify_member()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  perform public.tcg_notify_dispatch('member_new', 'สมาชิกใหม่สมัครเข้ามา',
    format('ชื่อผู้ใช้: %s%sอีเมล: %s',
      new.username, E'\n',
      coalesce((select email from auth.users where id = new.id), '-')));
  return new;
end $function$;

drop trigger if exists trg_notify_topup on public.tcg_topups;
create trigger trg_notify_topup after insert or update of status on public.tcg_topups
  for each row execute function public.tcg_notify_topup();

drop trigger if exists trg_notify_withdrawal on public.tcg_withdrawals;
create trigger trg_notify_withdrawal after insert or update of status on public.tcg_withdrawals
  for each row execute function public.tcg_notify_withdrawal();

drop trigger if exists trg_notify_member on public.tcg_profiles;
create trigger trg_notify_member after insert on public.tcg_profiles
  for each row execute function public.tcg_notify_member();

-- ---------------------------------------------------------------------------
-- Notification admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.tcg_admin_notify_list()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'url', w.url, 'events', to_jsonb(w.events),
      'enabled', w.enabled, 'created_at', w.created_at) order by w.created_at)
    from public.tcg_notify_webhooks w
  ), '[]'::jsonb);
end $function$;

create or replace function public.tcg_admin_notify_save(
  p_id uuid, p_name text, p_url text, p_events text[], p_enabled boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_allowed text[] := array['topup_new','topup_approved','topup_rejected','withdraw_new',
                            'withdraw_approved','withdraw_paid','withdraw_rejected','member_new'];
  v_events text[];
  v_row public.tcg_notify_webhooks;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'NAME_REQUIRED' using errcode = '22023'; end if;
  if p_url !~ '^https://(canary\.|ptb\.)?(discord\.com|discordapp\.com)/api/webhooks/' then
    raise exception 'INVALID_WEBHOOK_URL' using errcode = '22023';
  end if;
  select coalesce(array_agg(e), '{}') into v_events
    from unnest(coalesce(p_events, '{}')) as e where e = any (v_allowed);

  if p_id is null then
    insert into public.tcg_notify_webhooks (name, url, events, enabled, updated_by)
    values (trim(p_name), trim(p_url), v_events, coalesce(p_enabled, true), auth.uid())
    returning * into v_row;
  else
    update public.tcg_notify_webhooks
      set name = trim(p_name), url = trim(p_url), events = v_events,
          enabled = coalesce(p_enabled, true), updated_at = now(), updated_by = auth.uid()
      where id = p_id
      returning * into v_row;
    if not found then raise exception 'WEBHOOK_NOT_FOUND' using errcode = '22023'; end if;
  end if;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'notify_webhook_save', 'notify_webhook', v_row.id::text,
          jsonb_build_object('name', v_row.name, 'events', to_jsonb(v_row.events), 'enabled', v_row.enabled));
  return jsonb_build_object('ok', true, 'id', v_row.id, 'name', v_row.name, 'url', v_row.url,
                            'events', to_jsonb(v_row.events), 'enabled', v_row.enabled);
end $function$;

create or replace function public.tcg_admin_notify_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  delete from public.tcg_notify_webhooks where id = p_id;
  if not found then raise exception 'WEBHOOK_NOT_FOUND' using errcode = '22023'; end if;
  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id)
  values (auth.uid(), 'admin', 'notify_webhook_delete', 'notify_webhook', p_id::text);
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.tcg_admin_notify_test(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_url text;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select url into v_url from public.tcg_notify_webhooks where id = p_id;
  if v_url is null then raise exception 'WEBHOOK_NOT_FOUND' using errcode = '22023'; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('embeds', jsonb_build_array(jsonb_build_object(
      'title', 'ทดสอบการแจ้งเตือน',
      'description', 'PokBet เชื่อมต่อ Discord webhook นี้สำเร็จ — การแจ้งเตือนจริงจะตามมาตามประเภทที่เลือกไว้',
      'color', 8149503,
      'timestamp', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ))),
    headers := '{"Content-Type":"application/json"}'::jsonb
  );
  return jsonb_build_object('ok', true);
end $function$;

-- ---------------------------------------------------------------------------
-- Member admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.tcg_admin_create_user(
  p_email text, p_password text, p_username text, p_display_name text, p_role text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_id uuid := gen_random_uuid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_uname text := lower(trim(coalesce(p_username, '')));
  v_role text := coalesce(nullif(trim(p_role), ''), 'customer');
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'INVALID_EMAIL' using errcode = '22023'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'PASSWORD_TOO_SHORT' using errcode = '22023'; end if;
  if v_uname !~ '^[a-z0-9_.]{3,20}$' then raise exception 'INVALID_USERNAME' using errcode = '22023'; end if;
  if v_role not in ('customer', 'staff', 'admin') then raise exception 'INVALID_ROLE' using errcode = '22023'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'EMAIL_TAKEN' using errcode = '22023';
  end if;
  if exists (select 1 from public.tcg_profiles where username = v_uname::citext) then
    raise exception 'USERNAME_TAKEN' using errcode = '22023';
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('username', v_uname,
      'display_name', coalesce(nullif(trim(p_display_name), ''), v_uname)),
    false, false, now(), now());

  -- identities.email is a generated column (lower(identity_data->>'email')): never written
  insert into auth.identities (user_id, provider, provider_id, identity_data, created_at, updated_at)
  values (v_id, 'email', v_email,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    now(), now());

  -- the signup trigger has already created profile + wallet as a customer
  if v_role <> 'customer' then
    update public.tcg_profiles set role = v_role, updated_at = now() where id = v_id;
  end if;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'user_create', 'user', v_id::text,
          jsonb_build_object('username', v_uname, 'email', v_email, 'role', v_role));
  return jsonb_build_object('ok', true, 'user_id', v_id, 'username', v_uname, 'email', v_email);
end $function$;

create or replace function public.tcg_admin_update_user(
  p_user uuid,
  p_username text default null,
  p_email text default null,
  p_password text default null,
  p_display_name text default null,
  p_first_name text default null,
  p_last_name text default null,
  p_nickname text default null,
  p_phone text default null,
  p_age integer default null,
  p_adult_confirmed boolean default null,
  p_role text default null,
  p_status text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_changed text[] := '{}';
  v_email text := case when p_email is null then null else lower(trim(p_email)) end;
  v_uname text := case when p_username is null then null else lower(trim(p_username)) end;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.tcg_profiles where id = p_user) then
    raise exception 'USER_NOT_FOUND' using errcode = '22023';
  end if;

  if v_uname is not null then
    if v_uname !~ '^[a-z0-9_.]{3,20}$' then raise exception 'INVALID_USERNAME' using errcode = '22023'; end if;
    if exists (select 1 from public.tcg_profiles where username = v_uname::citext and id <> p_user) then
      raise exception 'USERNAME_TAKEN' using errcode = '22023';
    end if;
    v_changed := array_append(v_changed, 'username');
  end if;
  if v_email is not null then
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'INVALID_EMAIL' using errcode = '22023'; end if;
    if exists (select 1 from auth.users where lower(email) = v_email and id <> p_user) then
      raise exception 'EMAIL_TAKEN' using errcode = '22023';
    end if;
    v_changed := array_append(v_changed, 'email');
  end if;
  if p_password is not null and p_password <> '' then
    if length(p_password) < 6 then raise exception 'PASSWORD_TOO_SHORT' using errcode = '22023'; end if;
    v_changed := array_append(v_changed, 'password');
  end if;
  if p_role is not null and p_role not in ('customer', 'staff', 'admin') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'banned') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  update public.tcg_profiles set
    username = coalesce(v_uname::citext, username),
    display_name = coalesce(p_display_name, display_name),
    first_name = coalesce(p_first_name, first_name),
    last_name = coalesce(p_last_name, last_name),
    nickname = coalesce(p_nickname, nickname),
    phone = coalesce(p_phone, phone),
    age = coalesce(p_age::smallint, age),
    adult_confirmed_at = case
      when p_adult_confirmed is null then adult_confirmed_at
      when p_adult_confirmed then coalesce(adult_confirmed_at, now())
      else null end,
    role = coalesce(p_role, role),
    status = coalesce(p_status, status),
    updated_at = now()
  where id = p_user;

  if v_email is not null then
    update auth.users set email = v_email, updated_at = now() where id = p_user;
    update auth.identities
      set provider_id = v_email,
          identity_data = identity_data || jsonb_build_object('email', v_email),
          updated_at = now()
      where user_id = p_user and provider = 'email';
  end if;
  if p_password is not null and p_password <> '' then
    update auth.users
      set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
      where id = p_user;
  end if;

  if p_display_name is not null then v_changed := array_append(v_changed, 'display_name'); end if;
  if p_first_name is not null then v_changed := array_append(v_changed, 'first_name'); end if;
  if p_last_name is not null then v_changed := array_append(v_changed, 'last_name'); end if;
  if p_nickname is not null then v_changed := array_append(v_changed, 'nickname'); end if;
  if p_phone is not null then v_changed := array_append(v_changed, 'phone'); end if;
  if p_age is not null then v_changed := array_append(v_changed, 'age'); end if;
  if p_adult_confirmed is not null then v_changed := array_append(v_changed, 'adult_confirmed'); end if;
  if p_role is not null then v_changed := array_append(v_changed, 'role'); end if;
  if p_status is not null then v_changed := array_append(v_changed, 'status'); end if;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', 'user_update', 'user', p_user::text,
          jsonb_build_object('changed', to_jsonb(v_changed)));
  return jsonb_build_object('ok', true, 'changed', to_jsonb(v_changed));
end $function$;

/** Everything the member detail page opens with, in one guarded call. */
create or replace function public.tcg_admin_user_detail(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_profile public.tcg_profiles;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into v_profile from public.tcg_profiles where id = p_user;
  if not found then raise exception 'USER_NOT_FOUND' using errcode = '22023'; end if;
  return jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'email', (select email from auth.users where id = p_user),
    'wallet', coalesce((
      select jsonb_build_object('balance_points', w.balance_points,
                                'lifetime_topped_up', w.lifetime_topped_up)
      from public.tcg_wallets w where w.user_id = p_user), '{}'::jsonb),
    'stats', jsonb_build_object(
      'rounds', (select count(*) from public.tcg_game_rounds where user_id = p_user),
      'wagered', (select coalesce(sum(stake_value), 0) from public.tcg_game_rounds where user_id = p_user),
      'paid_out', (select coalesce(sum(payout_value), 0) from public.tcg_game_rounds where user_id = p_user),
      'topups_thb', (select coalesce(sum(amount_thb), 0) from public.tcg_topups where user_id = p_user and status = 'approved'),
      'topup_count', (select count(*) from public.tcg_topups where user_id = p_user),
      'withdrawals_thb', (select coalesce(sum(amount_thb), 0) from public.tcg_withdrawals where user_id = p_user and status in ('approved', 'paid')),
      'withdraw_count', (select count(*) from public.tcg_withdrawals where user_id = p_user),
      'vault_items', (select count(*) from public.tcg_vault_items where user_id = p_user and status = 'in_vault')
    ),
    'addresses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label', a.label, 'recipient', a.recipient, 'phone', a.phone, 'line1', a.line1,
        'subdistrict', a.subdistrict, 'district', a.district, 'province', a.province,
        'postcode', a.postcode, 'is_default', a.is_default) order by a.created_at)
      from public.tcg_addresses a where a.user_id = p_user), '[]'::jsonb)
  );
end $function$;

/** One history stream for the member detail tabs. */
create or replace function public.tcg_admin_user_history(p_user uuid, p_kind text, p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_limit integer := greatest(1, least(200, coalesce(p_limit, 50)));
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_kind = 'rounds' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'created_at', r.created_at, 'game', r.game, 'won', r.won,
        'stake_value', r.stake_value, 'payout_value', r.payout_value) order by r.created_at desc)
      from (select * from public.tcg_game_rounds where user_id = p_user
            order by created_at desc limit v_limit) r), '[]'::jsonb);
  elsif p_kind = 'ledger' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'created_at', l.created_at, 'kind', l.kind, 'delta_points', l.delta_points,
        'balance_after', l.balance_after, 'note', l.note) order by l.created_at desc)
      from (select * from public.tcg_ledger where user_id = p_user
            order by created_at desc limit v_limit) l), '[]'::jsonb);
  elsif p_kind = 'topups' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'created_at', t.created_at, 'ref_code', t.ref_code, 'amount_thb', t.amount_thb,
        'points', t.points, 'status', t.status) order by t.created_at desc)
      from (select * from public.tcg_topups where user_id = p_user
            order by created_at desc limit v_limit) t), '[]'::jsonb);
  elsif p_kind = 'withdrawals' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'created_at', w.created_at, 'ref_code', w.ref_code, 'points_spent', w.points_spent,
        'amount_thb', w.amount_thb, 'receive_thb', w.receive_thb, 'status', w.status,
        'bank_name', w.bank_name, 'account_no', w.account_no, 'account_name', w.account_name)
        order by w.created_at desc)
      from (select * from public.tcg_withdrawals where user_id = p_user
            order by created_at desc limit v_limit) w), '[]'::jsonb);
  end if;
  raise exception 'INVALID_KIND' using errcode = '22023';
end $function$;

-- ---------------------------------------------------------------------------
-- Grants: helpers stay internal, admin entry points open to signed-in callers
-- (each one re-checks tcg_is_admin()).
-- ---------------------------------------------------------------------------
revoke all on function public.tcg_notify_dispatch(text, text, text) from public, anon, authenticated;
revoke all on function public.tcg_notify_topup() from public, anon, authenticated;
revoke all on function public.tcg_notify_withdrawal() from public, anon, authenticated;
revoke all on function public.tcg_notify_member() from public, anon, authenticated;
revoke all on function public.tcg_admin_notify_list() from public, anon;
revoke all on function public.tcg_admin_notify_save(uuid, text, text, text[], boolean) from public, anon;
revoke all on function public.tcg_admin_notify_delete(uuid) from public, anon;
revoke all on function public.tcg_admin_notify_test(uuid) from public, anon;
revoke all on function public.tcg_admin_create_user(text, text, text, text, text) from public, anon;
revoke all on function public.tcg_admin_update_user(uuid, text, text, text, text, text, text, text, text, integer, boolean, text, text) from public, anon;
revoke all on function public.tcg_admin_user_detail(uuid) from public, anon;
revoke all on function public.tcg_admin_user_history(uuid, text, integer) from public, anon;
grant execute on function public.tcg_admin_notify_list() to authenticated;
grant execute on function public.tcg_admin_notify_save(uuid, text, text, text[], boolean) to authenticated;
grant execute on function public.tcg_admin_notify_delete(uuid) to authenticated;
grant execute on function public.tcg_admin_notify_test(uuid) to authenticated;
grant execute on function public.tcg_admin_create_user(text, text, text, text, text) to authenticated;
grant execute on function public.tcg_admin_update_user(uuid, text, text, text, text, text, text, text, text, integer, boolean, text, text) to authenticated;
grant execute on function public.tcg_admin_user_detail(uuid) to authenticated;
grant execute on function public.tcg_admin_user_history(uuid, text, integer) to authenticated;
