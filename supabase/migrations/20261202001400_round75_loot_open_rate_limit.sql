-- Round 75 (security pass) — rate-limit the loot box RPC.
--
-- The client already commits every roll server-side, so inspecting the page reveals nothing.
-- What was still open was volume: an anon/authenticated key could hammer `tcg_loot_open` in a
-- loop and drain a wallet (or probe the weight table statistically) as fast as the network
-- allowed. This wraps the original function instead of rewriting it — the rename keeps the
-- body untouched, so the audited roll/payout logic cannot be altered by a copy-paste slip.
--
-- Rules:
--   * 40 opens per rolling 60 s per user (a human batch of 5 at ~2 s per open is far below)
--   * an idempotent REPLAY of an already-settled key is never counted or blocked, so a flaky
--     connection retrying the same open still gets its result back
--   * the inner function is only executable by service_role afterwards, otherwise a caller
--     could simply bypass the wrapper by naming tcg_loot_open_v1

alter function public.tcg_loot_open(uuid, text, boolean) rename to tcg_loot_open_v1;

revoke all on function public.tcg_loot_open_v1(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.tcg_loot_open_v1(uuid, text, boolean) to service_role;

create or replace function public.tcg_loot_open(
  p_box_id uuid,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid;
  v_recent int;
begin
  v_uid := auth.uid();

  -- Replays must pass untouched: same key = same settled result, even at the rate ceiling.
  if v_uid is not null and not exists (
    select 1 from public.tcg_game_rounds
     where user_id = v_uid and game = 'lootbox' and idempotency_key = p_idem
  ) then
    select count(*) into v_recent
      from public.tcg_game_rounds
     where user_id = v_uid
       and game = 'lootbox'
       and created_at > now() - interval '60 seconds';
    if v_recent >= 40 then
      raise exception 'RATE_LIMITED' using errcode = '54000';
    end if;
  end if;

  return public.tcg_loot_open_v1(p_box_id, p_idem, p_legal_confirmed);
end;
$function$;

revoke all on function public.tcg_loot_open(uuid, text, boolean) from public;
grant execute on function public.tcg_loot_open(uuid, text, boolean) to anon, authenticated, service_role;
