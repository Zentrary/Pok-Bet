-- Hardening for the TrueMoney claim lifecycle:
--  * transient retries count toward the same hourly attempt budget
--  * staff cannot reject a claim while the route may still be in flight
--  * a late provider success can reopen an admin-rejected claim for review

create or replace function public.tcg_angpao_begin_claim(
  p_user uuid,
  p_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_profile public.tcg_profiles;
  v_existing public.tcg_angpao_claims;
  v_id uuid;
  v_attempts integer;
begin
  if p_user is null or p_fingerprint is null
     or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_CLAIM' using errcode = '22023';
  end if;

  select * into v_profile from public.tcg_profiles where id = p_user;
  if v_profile.id is null then
    raise exception 'PROFILE_MISSING' using errcode = '22023';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'ACCOUNT_SUSPENDED' using errcode = '42501';
  end if;

  select coalesce(sum(attempt_count), 0)::integer into v_attempts
  from public.tcg_angpao_claims
  where user_id = p_user
    and last_attempt_at > now() - interval '1 hour';

  select * into v_existing
  from public.tcg_angpao_claims
  where voucher_fingerprint = p_fingerprint;

  if v_existing.id is not null then
    if v_existing.user_id <> p_user then
      return jsonb_build_object('ok', false, 'code', 'VOUCHER_UNAVAILABLE');
    end if;

    if v_existing.status = 'succeeded' then
      return jsonb_build_object(
        'ok', true,
        'already_completed', true,
        'claim_id', v_existing.id,
        'amount_thb', v_existing.amount_thb,
        'points', v_existing.points,
        'topup_id', v_existing.topup_id
      );
    end if;

    if v_existing.status = 'processing' then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_IN_PROGRESS');
    end if;

    if v_existing.status = 'unknown' then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_OUTCOME_UNKNOWN');
    end if;

    if v_existing.provider_code in ('RATE_LIMITED', 'EXTERNAL_SERVER_ERROR', 'CLAIM_FAILED')
       and v_existing.last_attempt_at < now() - interval '30 seconds' then
      if v_attempts >= 5 then
        return jsonb_build_object('ok', false, 'code', 'TOPUP_RATE_LIMIT');
      end if;

      update public.tcg_angpao_claims
      set status = 'processing',
          provider_code = null,
          provider_request_id = null,
          provider_message = null,
          resolution_note = null,
          amount_thb = null,
          points = null,
          attempt_count = attempt_count + 1,
          last_attempt_at = now(),
          updated_at = now(),
          completed_at = null
      where id = v_existing.id
      returning id into v_id;

      return jsonb_build_object('ok', true, 'claim_id', v_id, 'retry', true);
    end if;

    return jsonb_build_object(
      'ok', false,
      'code', 'VOUCHER_NOT_ACCEPTED',
      'provider_code', v_existing.provider_code
    );
  end if;

  if v_attempts >= 5 then
    return jsonb_build_object('ok', false, 'code', 'TOPUP_RATE_LIMIT');
  end if;

  begin
    insert into public.tcg_angpao_claims (user_id, voucher_fingerprint)
    values (p_user, p_fingerprint)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'CLAIM_IN_PROGRESS');
  end;

  return jsonb_build_object('ok', true, 'claim_id', v_id);
end;
$function$;

create or replace function public.tcg_angpao_mark_claim(
  p_claim_id uuid,
  p_status text,
  p_provider_code text,
  p_provider_message text,
  p_provider_request_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_claim public.tcg_angpao_claims;
begin
  if p_status not in ('failed', 'unknown') then
    raise exception 'INVALID_CLAIM_STATUS' using errcode = '22023';
  end if;

  select * into v_claim
  from public.tcg_angpao_claims
  where id = p_claim_id
  for update;

  if v_claim.id is null then
    raise exception 'CLAIM_NOT_FOUND' using errcode = '22023';
  end if;

  if v_claim.status = 'succeeded' then
    return jsonb_build_object('ok', true, 'already_completed', true);
  end if;

  -- If staff closed a stale claim but the provider later proves the redeem
  -- succeeded, reopen it instead of leaving money without a matching credit.
  if v_claim.status = 'failed'
     and v_claim.provider_code = 'ADMIN_REJECTED'
     and p_status = 'unknown' then
    update public.tcg_angpao_claims
    set status = 'unknown',
        provider_code = left(p_provider_code, 80),
        provider_message = left(p_provider_message, 500),
        provider_request_id = left(p_provider_request_id, 120),
        resolution_note = concat_ws(' | ', resolution_note, 'Reopened after provider response'),
        updated_at = now(),
        completed_at = null
    where id = v_claim.id;

    return jsonb_build_object('ok', true, 'status', 'unknown', 'reopened', true);
  end if;

  if v_claim.status <> 'processing' then
    return jsonb_build_object('ok', false, 'code', 'CLAIM_NOT_PROCESSING');
  end if;

  update public.tcg_angpao_claims
  set status = p_status,
      provider_code = left(p_provider_code, 80),
      provider_message = left(p_provider_message, 500),
      provider_request_id = left(p_provider_request_id, 120),
      updated_at = now(),
      completed_at = case when p_status = 'failed' then now() else completed_at end
  where id = v_claim.id;

  return jsonb_build_object('ok', true, 'status', p_status);
end;
$function$;

create or replace function public.tcg_admin_reject_angpao_claim(
  p_claim_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_claim public.tcg_angpao_claims;
begin
  if not public.tcg_is_staff() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_claim
  from public.tcg_angpao_claims
  where id = p_claim_id
  for update;

  if v_claim.id is null then
    raise exception 'CLAIM_NOT_FOUND' using errcode = '22023';
  end if;
  if v_claim.status = 'succeeded' then
    raise exception 'CLAIM_ALREADY_CREDITED' using errcode = '22023';
  end if;
  if v_claim.status = 'failed' then
    return jsonb_build_object('ok', true, 'already_completed', true);
  end if;
  if v_claim.status = 'processing'
     and v_claim.updated_at > now() - interval '5 minutes' then
    raise exception 'CLAIM_STILL_PROCESSING' using errcode = '22023';
  end if;

  update public.tcg_angpao_claims
  set status = 'failed',
      provider_code = 'ADMIN_REJECTED',
      resolution_note = trim(p_reason),
      updated_at = now(),
      completed_at = now()
  where id = v_claim.id;

  insert into public.tcg_audit_logs (
    actor_id, actor_role, action, entity, entity_id, before, after
  ) values (
    auth.uid(),
    'staff',
    'truemoney_topup_reject',
    'angpao_claim',
    v_claim.id::text,
    to_jsonb(v_claim),
    jsonb_build_object('reason', trim(p_reason))
  );

  return jsonb_build_object('ok', true, 'status', 'failed');
end;
$function$;

revoke all on function public.tcg_angpao_begin_claim(uuid, text) from public, anon, authenticated;
revoke all on function public.tcg_angpao_mark_claim(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.tcg_admin_reject_angpao_claim(uuid, text) from public, anon;

grant execute on function public.tcg_angpao_begin_claim(uuid, text) to service_role;
grant execute on function public.tcg_angpao_mark_claim(uuid, text, text, text, text) to service_role;
grant execute on function public.tcg_admin_reject_angpao_claim(uuid, text) to authenticated, service_role;