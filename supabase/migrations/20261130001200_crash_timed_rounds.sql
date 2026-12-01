-- 2026-12-01 · Round 48 · Crash: real house edge (bust-on-entry) + clock-driven rounds
--
-- Two linked repairs, both owner-reported from live play:
--
-- 1) THE GAME PAID ~100% BACK. The death draw has always returned death_step >= 1, and the
--    multiplier grows at exactly the reciprocal of the survival probability, so
--    P(survive to multiplier M) = 1/M and the expected payout of cashing at ANY target was
--    the full stake. The Round 44 design note already said the edge was supposed to come
--    from "bust-on-entry rounds and the multiplier cap" — but bust-on-entry was never
--    implemented. It is now: with probability = edge (3%), death_step = 0 and the round
--    busts the moment it starts (the "CRASHED x0.00" every reference site shows).
--    P(survive to M) becomes (1 - edge) / M and RTP = 1 - edge = 97%, as configured.
--
-- 2) THE LADDER RAN ON RPC COUNT, NOT ON TIME. Every step was one `tcg_crash_step` call
--    and the client tick waited for the round trip, so the multiplier climbed at network
--    speed (2-5 steps/sec instead of 10), the display froze between hops, and auto
--    cash-out could only react after a poll. Rounds are now clock-driven: the current
--    step is floor((now - created_at) / 100ms), derived identically by start/step/cashout.
--    `tcg_crash_step` remains as the bust oracle (and keeps survives_to fresh for the
--    unfinished-round banner); the client animates the curve continuously from the
--    server start timestamp and cashes out against the server's own clock.
--
-- Signatures and grants are unchanged. A round left alive by the old build simply has
-- its step derived from its start time on the next call — it will almost always be past
-- its death step and settle as busted, which is what `tcg_crash_abandon` did anyway.

-- ── 1) death draw: bust-on-entry with probability = edge ─────────────────────────────
create or replace function public.tcg_crash_death_step(p_max integer, p_edge numeric)
returns integer language sql volatile security definer set search_path = public, pg_temp as $$
  -- p(death at fine step k) = s'^(k-1) * (1-s'), s' = s^(1/10), s = 1 - edge/100,
  -- plus p(death = 0) = edge (bust on entry — the house edge lives here).
  with r as (select (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 as u,
                    (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 as u_entry),
       s as (select 1 - least(0.5, greatest(0.005, p_edge / 100)) as surv,
                    least(0.5, greatest(0.005, p_edge / 100)) as edge_frac),
       geo as (
         select floor(ln(1 - u) / (ln(surv) / 10))::int + 1 as k from r, s
       )
  select case when r.u_entry < s.edge_frac then 0
              else least(coalesce(geo.k, p_max), p_max) end
  from r, s, geo;
$$;

-- ── 2) start: also return the server clock so the client can animate on it ───────────
create or replace function public.tcg_crash_start(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_crash_rounds; v_quote jsonb; v_stake bigint;
  v_edge numeric; v_max_mult numeric; v_max_stake bigint; v_max_step int; v_death int;
  v_result jsonb;
begin
  v_uid := public.tcg_game_guard('crash', 'crash_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':crash:' || p_idem, 0));

  select * into v_cached from public.tcg_crash_rounds r
    where r.user_id = v_uid and r.idempotency_key = p_idem;
  if found then
    return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_cached.stake_value,
      'max_step', v_cached.max_step, 'step', v_cached.survives_to, 'status', v_cached.status,
      'multiplier', null, 'replayed', true,
      -- CHANGED (Round 48): clock sync for the continuous display
      'started_at_ms', (extract(epoch from v_cached.created_at) * 1000)::bigint,
      'server_now_ms', (extract(epoch from now()) * 1000)::bigint,
      'step_ms', 100);
  end if;

  -- only one live round at a time; an abandoned round is closed before a new one opens
  perform public.tcg_crash_abandon(v_uid);

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'crash_edge_percent')::numeric;
  v_max_mult := (v_cfg->>'crash_max_multiplier')::numeric;
  v_max_stake := (v_cfg->>'crash_max_stake')::bigint;
  v_max_step := greatest(1, floor(ln(v_max_mult) / (ln(1 / (1 - v_edge / 100)) / 10))::int);

  v_quote := public.tcg_stake_quote(p_vault_ids, p_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_stake := (v_quote->>'stake_value')::bigint;
  if v_stake > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  v_death := public.tcg_crash_death_step(v_max_step, v_edge);
  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'crash', p_idem);

  insert into public.tcg_crash_rounds (user_id, idempotency_key, stake_value, points_in, cards_in,
    crash_step, max_step, edge_percent, stake_bonus_percent, death_step)
  values (v_uid, p_idem, v_stake, coalesce(p_points,0), coalesce(cardinality(p_vault_ids),0),
    0, v_max_step, v_edge, (v_quote->>'card_bonus_percent')::numeric, v_death)
  returning * into v_cached;

  return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_stake,
    'max_step', v_max_step, 'step', 0, 'status', 'alive', 'multiplier', 1.00,
    'next_multiplier', round(power(1 / (1 - v_edge / 100), 0.1), 4),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid),
    -- CHANGED (Round 48): clock sync for the continuous display
    'started_at_ms', (extract(epoch from v_cached.created_at) * 1000)::bigint,
    'server_now_ms', (extract(epoch from now()) * 1000)::bigint,
    'step_ms', 100);
end $function$;

-- ── 3) step: the bust oracle — current step comes from the clock ─────────────────────
create or replace function public.tcg_crash_step(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_mult numeric; v_step int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_crash_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return jsonb_build_object('ok', true, 'status', v_r.status, 'step', v_r.survives_to,
      'multiplier', round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to::numeric / 10), 4),
      'payout_value', v_r.payout_value);
  end if;

  -- CHANGED (Round 48): step = elapsed 100ms ticks since the round started (server clock).
  v_step := least(v_r.max_step, greatest(0, floor(extract(epoch from (now() - v_r.created_at)) * 10)::int));

  if v_step >= v_r.death_step then
    -- settle the bust at the committed death step (0 = bust on entry, pays nothing)
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.death_step::numeric / 10), 4);
    update public.tcg_crash_rounds
      set status = 'busted', crash_step = v_r.death_step, survives_to = v_r.death_step,
          payout_value = 0, updated_at = now()
      where id = v_r.id returning * into v_r;
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
      payout_points, payout_value, won, detail)
    values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
      0, 0, false, jsonb_build_object('ok', true, 'game', 'crash', 'won', false,
        'stake_value', v_r.stake_value, 'step', v_r.death_step, 'multiplier', v_mult,
        'bust_step', v_r.death_step))
    on conflict (user_id, game, idempotency_key) do nothing;
    return jsonb_build_object('ok', true, 'status', 'busted', 'step', v_r.death_step,
      'multiplier', v_mult, 'payout_value', 0);
  end if;

  if v_step > v_r.survives_to then
    update public.tcg_crash_rounds
      set survives_to = v_step, crash_step = v_step, updated_at = now()
      where id = v_r.id returning * into v_r;
  end if;
  v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_step::numeric / 10), 4);
  return jsonb_build_object('ok', true, 'status', 'alive', 'step', v_step,
    'multiplier', v_mult,
    'payout_value', floor(v_r.stake_value * v_mult),
    'next_multiplier', round(power(1 / (1 - v_r.edge_percent / 100), (v_step::numeric + 1) / 10), 4));
end $function$;

-- ── 4) cash out: settles against the same clock; a late cash-out settles the bust ────
create or replace function public.tcg_crash_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_payout bigint; v_mult numeric; v_result jsonb;
  v_max numeric; v_step int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_crash_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status = 'cashed' then
    return jsonb_build_object('ok', true, 'status', 'cashed', 'payout_points', v_r.payout_value,
      'multiplier', round(v_r.payout_value::numeric / greatest(v_r.stake_value, 1), 4));
  end if;
  if v_r.status <> 'alive' then
    raise exception 'ROUND_NOT_ALIVE' using errcode = '22023';
  end if;

  -- CHANGED (Round 48): the cash-out lands on the clock-derived step, exactly like the oracle.
  v_step := least(v_r.max_step, greatest(0, floor(extract(epoch from (now() - v_r.created_at)) * 10)::int));

  if v_step >= v_r.death_step then
    -- the round died before this cash-out arrived: settle the bust, pay nothing
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.death_step::numeric / 10), 4);
    update public.tcg_crash_rounds
      set status = 'busted', crash_step = v_r.death_step, survives_to = v_r.death_step,
          payout_value = 0, updated_at = now()
      where id = v_r.id;
    v_result := jsonb_build_object('ok', true, 'game', 'crash', 'won', false, 'status', 'busted',
      'step', v_r.death_step, 'multiplier', v_mult, 'stake_value', v_r.stake_value,
      'payout_points', 0, 'payout_value', 0,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
      payout_points, payout_value, won, detail)
    values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
      0, 0, false, jsonb_build_object('ok', true, 'game', 'crash', 'won', false,
        'stake_value', v_r.stake_value, 'step', v_r.death_step, 'multiplier', v_mult,
        'bust_step', v_r.death_step))
    on conflict (user_id, game, idempotency_key) do nothing;
    return v_result;
  end if;

  if v_step = 0 then raise exception 'NOTHING_TO_CASH' using errcode = '22023'; end if;

  v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_step::numeric / 10), 4);
  -- never pay above the configured ceiling, even if the ladder ran long
  v_max := (public.tcg_stake_config()->>'crash_max_multiplier')::numeric;
  if v_max is not null and v_mult > v_max then v_mult := v_max; end if;
  v_payout := least(floor(v_r.stake_value * v_mult), 100000000);

  perform public.tcg_payout_points(v_r.user_id, v_payout, 'crash', v_r.idempotency_key,
    'crash cash-out ×' || v_mult);
  update public.tcg_crash_rounds
    set status = 'cashed', cashed_out = true, survives_to = v_step, crash_step = v_step,
        payout_value = v_payout, updated_at = now()
    where id = v_r.id;

  v_result := jsonb_build_object('ok', true, 'game', 'crash', 'won', true, 'status', 'cashed',
    'step', v_step, 'multiplier', v_mult, 'stake_value', v_r.stake_value,
    'payout_points', v_payout, 'payout_value', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
    v_payout, v_payout, true, v_result)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_result;
end $function$;
