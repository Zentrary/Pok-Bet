-- 2026-12-01 · Round 56 · Hi-Lo: rank-only calls — a tie never loses again.
--
-- Owner report (with screenshots): a 10 followed by another 10 busted the round
-- ("ผิด! -100 พอยต์"), and the big card's suit did not match the same card in the
-- history strip (A♥ up top, A♠ below). Two root causes:
--   1. The old rule was "an equal rank loses either way". The comparison itself
--      only ever used the rank, but a tie was scored as a loss, which reads to
--      the player as the suit deciding the round. New rule: an equal rank is a
--      push — the tied card simply becomes the current card, streak and
--      multiplier are untouched, and the player calls again. Because ties no
--      longer lose, fair odds are computed over the 12 ranks that differ from
--      the current one: step = (1 - edge) x 12 / (ranks that win), and the win
--      chance shown to the player is count / 12.
--   2. Suits were invented client-side from (rank + position), with the big
--      card and the history strip using different positions for the same card.
--      The server now deals a real suit with every card and stores it in the
--      public progress (`suits`, parallel to `history`), so one card renders
--      with one suit everywhere. Rounds started before this migration have no
--      `suits` array; the guess function backfills it deterministically so the
--      strip and the big card agree there too.

create or replace function public.tcg_hilo_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_edge numeric; v_max_stake bigint; v_min bigint; v_rank integer; v_suit integer;
begin
  v_uid := public.tcg_game_guard('hilo', 'hilo_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':hilo:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'hilo' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'hilo');

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'hilo_edge_percent')::numeric;
  v_max_stake := (v_cfg->>'hilo_max_stake')::bigint;
  v_min := (v_cfg->>'min_points')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'hilo', p_idem);

  v_rank := public.tcg_rand_int(13) - 1;
  v_suit := public.tcg_rand_int(4) - 1;
  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'hilo', p_idem, p_points, v_edge,
    jsonb_build_object('rank', v_rank, 'suit', v_suit),
    jsonb_build_object('rank', v_rank, 'suit', v_suit, 'streak', 0, 'multiplier', 1,
      'history', jsonb_build_array(v_rank), 'suits', jsonb_build_array(v_suit)),
    true)
  returning * into v_cached;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_hilo_guess(p_round_id uuid, p_dir text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_rank integer; v_count integer; v_step numeric; v_next integer; v_nsuit integer; v_win boolean;
  v_mult numeric; v_streak integer; v_payout bigint;
  v_hist jsonb; v_suits jsonb;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'hilo' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  if p_dir is null or p_dir not in ('higher','lower') then raise exception 'INVALID_GUESS' using errcode = '22023'; end if;

  v_cap := (public.tcg_stake_config()->>'hilo_max_multiplier')::numeric;
  v_rank := (v_r.state->>'rank')::integer;
  v_count := case when p_dir = 'higher' then 12 - v_rank else v_rank end;
  if v_count <= 0 then raise exception 'INVALID_GUESS' using errcode = '22023'; end if;
  -- Round 56: ties push instead of losing, so the price is over the 12 other ranks.
  v_step := round((1 - v_r.edge_percent / 100) * 12::numeric / v_count, 4);
  v_next := public.tcg_rand_int(13) - 1;
  v_nsuit := public.tcg_rand_int(4) - 1;
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);
  v_streak := coalesce((v_r.progress->>'streak')::integer, 0);

  v_hist := coalesce(v_r.progress->'history', '[]'::jsonb) || to_jsonb(v_next);
  -- Backfill suits for pre-Round-56 rounds so the strip and the big card agree.
  v_suits := coalesce(v_r.progress->'suits', (
    select coalesce(jsonb_agg(((h.val)::integer + h.ord - 1) % 4 order by h.ord), '[]'::jsonb)
    from jsonb_array_elements_text(coalesce(v_r.progress->'history', '[]'::jsonb))
      with ordinality as h(val, ord)
  )) || to_jsonb(v_nsuit);

  -- A tie is a push: the tied card becomes the current card, nothing else moves.
  if v_next = v_rank then
    update public.tcg_arcade_rounds set
      state = jsonb_build_object('rank', v_next, 'suit', v_nsuit),
      progress = jsonb_build_object('rank', v_next, 'suit', v_nsuit, 'streak', v_streak,
        'multiplier', v_mult, 'history', v_hist, 'suits', v_suits),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    return public.tcg_arcade_view(v_r) || jsonb_build_object('tie', true,
      'step_multiplier', v_step,
      'potential', floor(v_r.stake_value * least(v_mult, v_cap)),
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_win := (p_dir = 'higher' and v_next > v_rank) or (p_dir = 'lower' and v_next < v_rank);

  if not v_win then
    update public.tcg_arcade_rounds set status = 'busted', payout_value = 0,
      state = jsonb_build_object('rank', v_next, 'suit', v_nsuit),
      progress = progress || jsonb_build_object('rank', v_next, 'suit', v_nsuit, 'bust', true,
        'history', v_hist, 'suits', v_suits),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'hilo', v_r.idempotency_key, v_r.stake_value, 0,
      jsonb_build_object('ok', true, 'game', 'hilo', 'won', false,
        'stake_value', v_r.stake_value, 'streak', v_streak, 'multiplier', v_mult,
        'payout_points', 0));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('won_step', false,
      'step_multiplier', v_step,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_mult := round(v_mult * v_step, 4);
  v_streak := v_streak + 1;
  update public.tcg_arcade_rounds set
    state = jsonb_build_object('rank', v_next, 'suit', v_nsuit),
    progress = jsonb_build_object('rank', v_next, 'suit', v_nsuit, 'streak', v_streak,
      'multiplier', v_mult, 'history', v_hist, 'suits', v_suits),
    updated_at = now()
    where id = v_r.id returning * into v_r;

  -- the ladder tops out at 25 correct guesses: settle immediately
  if v_streak >= 25 then
    v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
    perform public.tcg_payout_points(v_uid, v_payout, 'hilo', v_r.idempotency_key, 'hilo x' || v_mult);
    update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'hilo', v_r.idempotency_key, v_r.stake_value, v_payout,
      jsonb_build_object('ok', true, 'game', 'hilo', 'won', v_payout > v_r.stake_value,
        'stake_value', v_r.stake_value, 'streak', v_streak, 'multiplier', v_mult,
        'payout_points', v_payout));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('won_step', true,
      'step_multiplier', v_step, 'payout_points', v_payout, 'auto_cash', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  return public.tcg_arcade_view(v_r) || jsonb_build_object('won_step', true,
    'step_multiplier', v_step,
    'potential', floor(v_r.stake_value * least(v_mult, v_cap)),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;
