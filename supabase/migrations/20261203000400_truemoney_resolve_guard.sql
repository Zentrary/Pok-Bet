-- Staff must not resolve a claim while the server route may still be waiting
-- on the provider. The route itself uses tcg_angpao_complete_claim(), not this
-- admin wrapper, so this guard does not delay automatic crediting.
create or replace function public.tcg_admin_resolve_angpao_claim(
  p_claim_id uuid,
  p_amount numeric,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_status text;
  v_updated_at timestamptz;
begin
  if not public.tcg_is_staff() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_note is null or char_length(trim(p_note)) < 5 then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;

  select status, updated_at into v_status, v_updated_at
  from public.tcg_angpao_claims
  where id = p_claim_id;

  if v_status is null then
    raise exception 'CLAIM_NOT_FOUND' using errcode = '22023';
  end if;
  if v_status = 'processing' and v_updated_at > now() - interval '5 minutes' then
    raise exception 'CLAIM_STILL_PROCESSING' using errcode = '22023';
  end if;

  return public.tcg_angpao_credit_claim(
    p_claim_id,
    p_amount,
    'ADMIN_VERIFIED',
    null,
    auth.uid(),
    trim(p_note)
  );
end;
$function$;

revoke all on function public.tcg_admin_resolve_angpao_claim(uuid, numeric, text) from public, anon;
grant execute on function public.tcg_admin_resolve_angpao_claim(uuid, numeric, text) to authenticated, service_role;