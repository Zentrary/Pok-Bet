-- 2026-11-30 · Round 44 · Crash: 10x finer steps so the multiplier flows from the first second
--
-- The crash ladder used to advance one server step every ~1.1s, so the counter sat at 0.00
-- for the whole first step and then jumped. The step is now ~100ms of game time. Nothing
-- about the odds changes:
--
--   * survival per fine step is s^(1/10) where s = 1 − edge/100, so surviving 10 fine steps
--     has probability exactly s — the same as surviving 1 old step;
--   * the multiplier after n fine steps is (1/s)^(n/10) — the same exponential curve,
--     sampled 10x more often (the shape every crash site draws: slow at the bottom,
--     accelerating as it grows);
--   * death_step is drawn from the same cryptographic uniform with ln(s)/10 in place of
--     ln(s), which is the identical geometric distribution in fine units;
--   * the bust-multiplier distribution, the max-multiplier cap and the payout formula are
--     therefore unchanged, and RTP is identical.
--
-- Signatures are unchanged, so all EXECUTE grants are preserved. Rounds left alive by the
-- old scale are converted (×10) at the end; a converted round can climb at most ~0.9 old
-- steps further than it would have, which is negligible and player-favourable.

-- ── death draw, in fine steps ─────────────────────────────────────────────────────────────
create or replace function public.tcg_crash_death_step(p_max integer, p_edge numeric)
returns integer language sql volatile security definer set search_path = public, pg_temp as $$
  -- p(death at fine step k) = s'^(k-1) * (1-s'), s' = s^(1/10), s = 1 - edge/100
  with r as (select (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 as u),
       s as (select 1 - least(0.5, greatest(0.005, p_edge)) / 100 as surv),
       geo as (
         select floor(ln(1 - u) / (ln(surv) / 10))::int + 1 as k from r, s
       )
  select least(coalesce(k, p_max), p_max) from geo;
$$;

-- ── start: max_step and next_multiplier in fine units ─────────────────────────────────────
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
      'multiplier', null, 'replayed', true);
  end if;

  -- only one live round at a time; an abandoned round is closed before a new one opens
  perform public.tcg_crash_abandon(v_uid);

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'crash_edge_percent')::numeric;
  v_max_mult := (v_cfg->>'crash_max_multiplier')::numeric;
  v_max_stake := (v_cfg->>'crash_max_stake')::bigint;
  -- CHANGED (Round 44): the step at which the curve reaches the cap, in fine steps (÷10 slope)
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
    -- CHANGED (Round 44): the next multiplier is one FINE step up the same curve
    'next_multiplier', round(power(1 / (1 - v_edge / 100), 0.1), 4),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ── step: multipliers are (1/s)^(fine_steps/10) ───────────────────────────────────────────
create or replace function public.tcg_crash_step(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_mult numeric; v_survive boolean;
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

  -- death_step k means the round dies *entering* fine step k, so reaching k-1 is safe
  v_survive := (v_r.survives_to + 1) < v_r.death_step;

  if v_survive then
    update public.tcg_crash_rounds
      set survives_to = survives_to + 1,
          crash_step = survives_to + 1,
          updated_at = now()
      where id = v_r.id
      returning * into v_r;
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to::numeric / 10), 4);
    return jsonb_build_object('ok', true, 'status', 'alive', 'step', v_r.survives_to,
      'multiplier', v_mult,
      'payout_value', floor(v_r.stake_value * v_mult),
      'next_multiplier', round(power(1 / (1 - v_r.edge_percent / 100), (v_r.survives_to::numeric + 1) / 10), 4));
  else
    update public.tcg_crash_rounds
      set status = 'busted', crash_step = survives_to + 1, payout_value = 0, updated_at = now()
      where id = v_r.id returning * into v_r;
    -- the bust happens ON the next multiplier: that is the number the player must see
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), (v_r.survives_to::numeric + 1) / 10), 4);
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
      payout_points, payout_value, won, detail)
    values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
      0, 0, false, jsonb_build_object('ok', true, 'game', 'crash', 'won', false,
        'stake_value', v_r.stake_value, 'step', v_r.survives_to, 'multiplier', v_mult))
    on conflict (user_id, game, idempotency_key) do nothing;
    return jsonb_build_object('ok', true, 'status', 'busted', 'step', v_r.survives_to,
      'multiplier', v_mult, 'payout_value', 0);
  end if;
end $function$;

-- ── cash out: pays at the fine-step multiplier ────────────────────────────────────────────
create or replace function public.tcg_crash_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_payout bigint; v_mult numeric; v_result jsonb;
  v_max numeric;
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
  if v_r.survives_to = 0 then raise exception 'NOTHING_TO_CASH' using errcode = '22023'; end if;

  v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to::numeric / 10), 4);
  -- never pay above the configured ceiling, even if the ladder ran long
  v_max := (public.tcg_stake_config()->>'crash_max_multiplier')::numeric;
  if v_max is not null and v_mult > v_max then v_mult := v_max; end if;
  v_payout := least(floor(v_r.stake_value * v_mult), 100000000);

  perform public.tcg_payout_points(v_r.user_id, v_payout, 'crash', v_r.idempotency_key,
    'crash cash-out ×' || v_mult);
  update public.tcg_crash_rounds
    set status = 'cashed', cashed_out = true, payout_value = v_payout, updated_at = now()
    where id = v_r.id;

  v_result := jsonb_build_object('ok', true, 'game', 'crash', 'won', true, 'status', 'cashed',
    'step', v_r.survives_to, 'multiplier', v_mult, 'stake_value', v_r.stake_value,
    'payout_points', v_payout, 'payout_value', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
    v_payout, v_payout, true, v_result)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_result;
end $function$;

-- ── convert any round left alive on the old scale ─────────────────────────────────────────
update public.tcg_crash_rounds
   set death_step  = death_step * 10,
       survives_to = survives_to * 10,
       crash_step  = crash_step * 10,
       max_step    = max_step * 10
 where status = 'alive';
