-- 2026-11-30 · Round 52 · Arcade pack 2: four stateful games (points-only).
--
-- Hi-Lo, Tower, Blackjack and Chicken share one rounds table. The `state` column holds
-- everything the player must not see mid-round (tower mine rows, chicken killer lanes,
-- the blackjack deck and hole card) and is excluded from the column grant, exactly like
-- Card Mines' mine_positions; `progress` carries the public game state for resume.
-- Hi-Lo deals its first card at stake time and Blackjack deals both hands at stake
-- time, so those rounds are committed from the start (abandoning forfeits); Tower and
-- Chicken reveal nothing until the first step, so untouched rounds refund instead.

create table if not exists public.tcg_arcade_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game text not null check (game in ('hilo','tower','blackjack','chicken')),
  idempotency_key text not null,
  stake_value bigint not null,
  edge_percent numeric not null default 0,
  state jsonb not null default '{}'::jsonb,
  progress jsonb not null default '{}'::jsonb,
  acted boolean not null default false,
  status text not null default 'alive' check (status in ('alive','busted','cashed','cancelled')),
  payout_value bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists tcg_arcade_rounds_idem
  on public.tcg_arcade_rounds (user_id, game, idempotency_key);
create index if not exists tcg_arcade_rounds_open
  on public.tcg_arcade_rounds (user_id, game, status) where status = 'alive';

alter table public.tcg_arcade_rounds enable row level security;
drop policy if exists "own arcade read" on public.tcg_arcade_rounds;
create policy "own arcade read" on public.tcg_arcade_rounds
  for select using (user_id = auth.uid() or public.tcg_is_staff());

-- column-level lockdown: everything except the secret `state` is readable by its owner
revoke all on public.tcg_arcade_rounds from anon, authenticated, public;
grant select (
  id, user_id, game, idempotency_key, stake_value, edge_percent, progress,
  acted, status, payout_value, created_at, updated_at
) on public.tcg_arcade_rounds to authenticated;
grant all on public.tcg_arcade_rounds to service_role;

-- ---------------------------------------------------------------------------
-- Helpers (internal: no client grants)
-- ---------------------------------------------------------------------------
/** The public face of a round: identity, status and the non-secret progress. */
create or replace function public.tcg_arcade_view(p_r public.tcg_arcade_rounds)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('ok', true, 'round_id', p_r.id, 'game', p_r.game,
    'status', p_r.status, 'stake_value', p_r.stake_value,
    'payout_value', p_r.payout_value, 'progress', p_r.progress);
$$;

/** Write the shared ledger row for a settled arcade round. */
create or replace function public.tcg_arcade_record(
  p_uid uuid, p_game text, p_idem text, p_stake bigint, p_payout bigint, p_detail jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (p_uid, p_game, p_idem, p_stake, p_stake, 0, p_payout, p_payout,
    p_payout > p_stake, p_detail)
  on conflict (user_id, game, idempotency_key) do nothing;
end $function$;

/** Take an additional stake mid-round (blackjack double). */
create or replace function public.tcg_arcade_take_more(
  p_uid uuid, p_amount bigint, p_game text, p_idem text, p_note text
) returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_before bigint; v_after bigint;
begin
  if coalesce(p_amount, 0) <= 0 then return; end if;
  select w.balance_points into v_before from public.tcg_wallets w where w.user_id = p_uid for update;
  if coalesce(v_before, 0) < p_amount then raise exception 'INSUFFICIENT_POINTS' using errcode = '22023'; end if;
  v_after := v_before - p_amount;
  update public.tcg_wallets set balance_points = v_after, updated_at = now() where user_id = p_uid;
  insert into public.tcg_ledger (user_id, delta_points, balance_before, balance_after, kind,
    ref_type, ref_id, idempotency_key, note, actor_id)
  values (p_uid, -p_amount, v_before, v_after, p_game, p_game, p_idem,
    'ledger:' || p_game || ':' || p_idem || ':more', p_note, p_uid);
end $function$;

/** Close a previous live round of one game: untouched Tower/Chicken rounds refund,
    anything already committed (dealt cards, steps taken) forfeits as a bust. */
create or replace function public.tcg_arcade_close_previous(p_uid uuid, p_game text)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_r public.tcg_arcade_rounds; v_stake_total bigint;
begin
  for v_r in select * from public.tcg_arcade_rounds r
    where r.user_id = p_uid and r.game = p_game and r.status = 'alive' for update
  loop
    if not v_r.acted then
      perform public.tcg_payout_points(p_uid, v_r.stake_value, p_game, v_r.idempotency_key,
        p_game || ' refund (round replaced)');
      update public.tcg_arcade_rounds
        set status = 'cancelled', payout_value = v_r.stake_value, updated_at = now()
        where id = v_r.id;
    else
      v_stake_total := coalesce((v_r.state->>'stake_total')::bigint, v_r.stake_value);
      update public.tcg_arcade_rounds
        set status = 'busted', payout_value = 0, updated_at = now()
        where id = v_r.id;
      perform public.tcg_arcade_record(p_uid, p_game, v_r.idempotency_key, v_stake_total, 0,
        jsonb_build_object('ok', true, 'game', p_game, 'won', false,
          'stake_value', v_stake_total, 'abandoned', true,
          'multiplier', coalesce((v_r.progress->>'multiplier')::numeric, 0),
          'payout_points', 0));
    end if;
  end loop;
end $function$;

-- ---------------------------------------------------------------------------
-- HI-LO: a rank (2..A as 0..12) is dealt; guess the next rank higher or lower.
-- Step multiplier = (1 - edge) x 13 / (ranks that win the guess); an equal rank
-- loses either way. Cash out any time after the first correct guess.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_hilo_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_edge numeric; v_max_stake bigint; v_min bigint; v_rank integer;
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
  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'hilo', p_idem, p_points, v_edge,
    jsonb_build_object('rank', v_rank),
    jsonb_build_object('rank', v_rank, 'streak', 0, 'multiplier', 1,
      'history', jsonb_build_array(v_rank)),
    true)
  returning * into v_cached;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_hilo_guess(p_round_id uuid, p_dir text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_rank integer; v_count integer; v_step numeric; v_next integer; v_win boolean;
  v_mult numeric; v_streak integer; v_payout bigint;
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
  v_step := round((1 - v_r.edge_percent / 100) * 13::numeric / v_count, 4);
  v_next := public.tcg_rand_int(13) - 1;
  v_win := (p_dir = 'higher' and v_next > v_rank) or (p_dir = 'lower' and v_next < v_rank);
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);
  v_streak := coalesce((v_r.progress->>'streak')::integer, 0);

  if not v_win then
    update public.tcg_arcade_rounds set status = 'busted', payout_value = 0,
      state = jsonb_build_object('rank', v_next),
      progress = progress || jsonb_build_object('rank', v_next, 'bust', true,
        'history', (v_r.progress->'history') || to_jsonb(v_next)),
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
    state = jsonb_build_object('rank', v_next),
    progress = jsonb_build_object('rank', v_next, 'streak', v_streak, 'multiplier', v_mult,
      'history', (v_r.progress->'history') || to_jsonb(v_next)),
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

create or replace function public.tcg_hilo_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_mult numeric; v_streak integer; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'hilo' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cap := (public.tcg_stake_config()->>'hilo_max_multiplier')::numeric;
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);
  v_streak := coalesce((v_r.progress->>'streak')::integer, 0);
  if v_streak <= 0 then raise exception 'NO_PICKS_YET' using errcode = '22023'; end if;

  v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
  perform public.tcg_payout_points(v_uid, v_payout, 'hilo', v_r.idempotency_key, 'hilo cash-out x' || v_mult);
  update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
    where id = v_r.id returning * into v_r;
  perform public.tcg_arcade_record(v_uid, 'hilo', v_r.idempotency_key, v_r.stake_value, v_payout,
    jsonb_build_object('ok', true, 'game', 'hilo', 'won', v_payout > v_r.stake_value,
      'stake_value', v_r.stake_value, 'streak', v_streak, 'multiplier', v_mult,
      'payout_points', v_payout));
  return public.tcg_arcade_view(v_r) || jsonb_build_object('payout_points', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- TOWER: 9 floors; each floor hides one mine among the tiles (3 normal, 2 hard).
-- Multiplier after n floors = (1 - edge) x (tiles / (tiles - 1))^n.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_tower_start(
  p_points bigint, p_difficulty text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_edge numeric; v_max_stake bigint; v_min bigint; v_tiles integer; v_mines integer[];
begin
  v_uid := public.tcg_game_guard('tower', 'tower_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':tower:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'tower' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'tower');

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'tower_edge_percent')::numeric;
  v_max_stake := (v_cfg->>'tower_max_stake')::bigint;
  v_min := (v_cfg->>'min_points')::bigint;
  if p_difficulty is null or p_difficulty not in ('normal','hard') then raise exception 'INVALID_DIFFICULTY' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'tower', p_idem);

  v_tiles := case when p_difficulty = 'hard' then 2 else 3 end;
  select array_agg(public.tcg_rand_int(v_tiles) - 1 order by g) into v_mines
    from generate_series(1, 9) as g;

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'tower', p_idem, p_points, v_edge,
    jsonb_build_object('mines', to_jsonb(v_mines), 'tiles', v_tiles),
    jsonb_build_object('floor', 0, 'tiles', v_tiles, 'difficulty', p_difficulty,
      'picks', '[]'::jsonb, 'multiplier', 1),
    false)
  returning * into v_cached;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_tower_pick(p_round_id uuid, p_tile integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_floor integer; v_tiles integer; v_mine integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'tower' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'mines', case when v_r.status in ('busted','cashed') then v_r.state->'mines' else null end,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cap := (public.tcg_stake_config()->>'tower_max_multiplier')::numeric;
  v_floor := coalesce((v_r.progress->>'floor')::integer, 0);
  v_tiles := (v_r.state->>'tiles')::integer;
  if p_tile is null or p_tile < 0 or p_tile >= v_tiles then raise exception 'TILE_OUT_OF_RANGE' using errcode = '22023'; end if;
  v_mine := (v_r.state->'mines'->>v_floor)::integer;
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);

  if p_tile = v_mine then
    update public.tcg_arcade_rounds set status = 'busted', payout_value = 0, acted = true,
      progress = progress || jsonb_build_object('hit_floor', v_floor, 'hit_tile', p_tile),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'tower', v_r.idempotency_key, v_r.stake_value, 0,
      jsonb_build_object('ok', true, 'game', 'tower', 'won', false,
        'stake_value', v_r.stake_value, 'floors', v_floor, 'multiplier', v_mult,
        'payout_points', 0));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('hit', true,
      'mines', v_r.state->'mines',
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_floor := v_floor + 1;
  v_mult := round((1 - v_r.edge_percent / 100) * power(v_tiles::numeric / (v_tiles - 1), v_floor), 4);
  update public.tcg_arcade_rounds set acted = true,
    progress = jsonb_build_object('floor', v_floor, 'tiles', v_tiles,
      'difficulty', v_r.progress->>'difficulty',
      'picks', (v_r.progress->'picks') || to_jsonb(p_tile), 'multiplier', v_mult),
    updated_at = now()
    where id = v_r.id returning * into v_r;

  if v_floor >= 9 then
    v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
    perform public.tcg_payout_points(v_uid, v_payout, 'tower', v_r.idempotency_key, 'tower clear x' || v_mult);
    update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'tower', v_r.idempotency_key, v_r.stake_value, v_payout,
      jsonb_build_object('ok', true, 'game', 'tower', 'won', v_payout > v_r.stake_value,
        'stake_value', v_r.stake_value, 'floors', v_floor, 'multiplier', v_mult,
        'payout_points', v_payout));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('payout_points', v_payout,
      'auto_cash', true, 'mines', v_r.state->'mines',
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  return public.tcg_arcade_view(v_r) || jsonb_build_object(
    'potential', floor(v_r.stake_value * least(v_mult, v_cap)),
    'next_multiplier', round((1 - v_r.edge_percent / 100) * power(v_tiles::numeric / (v_tiles - 1), v_floor + 1), 4),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_tower_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_floor integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'tower' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'mines', case when v_r.status in ('busted','cashed') then v_r.state->'mines' else null end,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cap := (public.tcg_stake_config()->>'tower_max_multiplier')::numeric;
  v_floor := coalesce((v_r.progress->>'floor')::integer, 0);
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);

  if v_floor <= 0 then
    perform public.tcg_payout_points(v_uid, v_r.stake_value, 'tower', v_r.idempotency_key,
      'tower refund (cancelled)');
    update public.tcg_arcade_rounds set status = 'cancelled', payout_value = v_r.stake_value, updated_at = now()
      where id = v_r.id returning * into v_r;
    return public.tcg_arcade_view(v_r) || jsonb_build_object('refunded', true,
      'payout_points', v_r.stake_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
  perform public.tcg_payout_points(v_uid, v_payout, 'tower', v_r.idempotency_key, 'tower cash-out x' || v_mult);
  update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
    where id = v_r.id returning * into v_r;
  perform public.tcg_arcade_record(v_uid, 'tower', v_r.idempotency_key, v_r.stake_value, v_payout,
    jsonb_build_object('ok', true, 'game', 'tower', 'won', v_payout > v_r.stake_value,
      'stake_value', v_r.stake_value, 'floors', v_floor, 'multiplier', v_mult,
      'payout_points', v_payout));
  return public.tcg_arcade_view(v_r) || jsonb_build_object('payout_points', v_payout,
    'mines', v_r.state->'mines',
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- CHICKEN: cross up to 20 steps; each step hides one killer lane (4/3/2 lanes
-- by difficulty). Multiplier after n steps = (1 - edge) x (lanes/(lanes-1))^n.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_chicken_start(
  p_points bigint, p_difficulty text, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_edge numeric; v_max_stake bigint; v_min bigint; v_lanes integer; v_killers integer[];
begin
  v_uid := public.tcg_game_guard('chicken', 'chicken_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':chicken:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'chicken' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'chicken');

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'chicken_edge_percent')::numeric;
  v_max_stake := (v_cfg->>'chicken_max_stake')::bigint;
  v_min := (v_cfg->>'min_points')::bigint;
  if p_difficulty is null or p_difficulty not in ('easy','medium','hard') then raise exception 'INVALID_DIFFICULTY' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'chicken', p_idem);

  v_lanes := case p_difficulty when 'easy' then 4 when 'medium' then 3 else 2 end;
  select array_agg(public.tcg_rand_int(v_lanes) - 1 order by g) into v_killers
    from generate_series(1, 20) as g;

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'chicken', p_idem, p_points, v_edge,
    jsonb_build_object('killers', to_jsonb(v_killers), 'lanes', v_lanes),
    jsonb_build_object('step', 0, 'lanes', v_lanes, 'difficulty', p_difficulty,
      'path', '[]'::jsonb, 'multiplier', 1),
    false)
  returning * into v_cached;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_chicken_step(p_round_id uuid, p_lane integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_step integer; v_lanes integer; v_killer integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'chicken' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'killers', case when v_r.status in ('busted','cashed') then v_r.state->'killers' else null end,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cap := (public.tcg_stake_config()->>'chicken_max_multiplier')::numeric;
  v_step := coalesce((v_r.progress->>'step')::integer, 0);
  v_lanes := (v_r.state->>'lanes')::integer;
  if p_lane is null or p_lane < 0 or p_lane >= v_lanes then raise exception 'LANE_OUT_OF_RANGE' using errcode = '22023'; end if;
  v_killer := (v_r.state->'killers'->>v_step)::integer;
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);

  if p_lane = v_killer then
    update public.tcg_arcade_rounds set status = 'busted', payout_value = 0, acted = true,
      progress = progress || jsonb_build_object('hit_step', v_step, 'hit_lane', p_lane),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'chicken', v_r.idempotency_key, v_r.stake_value, 0,
      jsonb_build_object('ok', true, 'game', 'chicken', 'won', false,
        'stake_value', v_r.stake_value, 'steps', v_step, 'multiplier', v_mult,
        'payout_points', 0));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('hit', true,
      'killers', v_r.state->'killers',
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_step := v_step + 1;
  v_mult := round((1 - v_r.edge_percent / 100) * power(v_lanes::numeric / (v_lanes - 1), v_step), 4);
  update public.tcg_arcade_rounds set acted = true,
    progress = jsonb_build_object('step', v_step, 'lanes', v_lanes,
      'difficulty', v_r.progress->>'difficulty',
      'path', (v_r.progress->'path') || to_jsonb(p_lane), 'multiplier', v_mult),
    updated_at = now()
    where id = v_r.id returning * into v_r;

  if v_step >= 20 then
    v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
    perform public.tcg_payout_points(v_uid, v_payout, 'chicken', v_r.idempotency_key, 'chicken clear x' || v_mult);
    update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
      where id = v_r.id returning * into v_r;
    perform public.tcg_arcade_record(v_uid, 'chicken', v_r.idempotency_key, v_r.stake_value, v_payout,
      jsonb_build_object('ok', true, 'game', 'chicken', 'won', v_payout > v_r.stake_value,
        'stake_value', v_r.stake_value, 'steps', v_step, 'multiplier', v_mult,
        'payout_points', v_payout));
    return public.tcg_arcade_view(v_r) || jsonb_build_object('payout_points', v_payout,
      'auto_cash', true, 'killers', v_r.state->'killers',
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  return public.tcg_arcade_view(v_r) || jsonb_build_object(
    'potential', floor(v_r.stake_value * least(v_mult, v_cap)),
    'next_multiplier', round((1 - v_r.edge_percent / 100) * power(v_lanes::numeric / (v_lanes - 1), v_step + 1), 4),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_chicken_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds; v_cap numeric;
  v_step integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'chicken' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'killers', case when v_r.status in ('busted','cashed') then v_r.state->'killers' else null end,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  v_cap := (public.tcg_stake_config()->>'chicken_max_multiplier')::numeric;
  v_step := coalesce((v_r.progress->>'step')::integer, 0);
  v_mult := coalesce((v_r.progress->>'multiplier')::numeric, 1);

  if v_step <= 0 then
    perform public.tcg_payout_points(v_uid, v_r.stake_value, 'chicken', v_r.idempotency_key,
      'chicken refund (cancelled)');
    update public.tcg_arcade_rounds set status = 'cancelled', payout_value = v_r.stake_value, updated_at = now()
      where id = v_r.id returning * into v_r;
    return public.tcg_arcade_view(v_r) || jsonb_build_object('refunded', true,
      'payout_points', v_r.stake_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_payout := floor(v_r.stake_value * least(v_mult, v_cap));
  perform public.tcg_payout_points(v_uid, v_payout, 'chicken', v_r.idempotency_key, 'chicken cash-out x' || v_mult);
  update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout, updated_at = now()
    where id = v_r.id returning * into v_r;
  perform public.tcg_arcade_record(v_uid, 'chicken', v_r.idempotency_key, v_r.stake_value, v_payout,
    jsonb_build_object('ok', true, 'game', 'chicken', 'won', v_payout > v_r.stake_value,
      'stake_value', v_r.stake_value, 'steps', v_step, 'multiplier', v_mult,
      'payout_points', v_payout));
  return public.tcg_arcade_view(v_r) || jsonb_build_object('payout_points', v_payout,
    'killers', v_r.state->'killers',
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ---------------------------------------------------------------------------
-- BLACKJACK: single 52-card deck drawn server-side at stake time (codes 0-51;
-- code % 13 = rank 2..10,J,Q,K,A; code / 13 = suit). Blackjack pays 3:2, dealer
-- stands on all 17s, double takes a second stake for exactly one more card.
-- ---------------------------------------------------------------------------
create or replace function public.tcg_bj_value(p_hand integer[])
returns integer language plpgsql immutable set search_path = public, pg_temp as $function$
declare v_total integer := 0; v_aces integer := 0; c integer; r integer;
begin
  if p_hand is null then return 0; end if;
  foreach c in array p_hand loop
    r := c % 13;
    if r <= 8 then v_total := v_total + r + 2;
    elsif r <= 11 then v_total := v_total + 10;
    else v_total := v_total + 11; v_aces := v_aces + 1; end if;
  end loop;
  while v_total > 21 and v_aces > 0 loop
    v_total := v_total - 10; v_aces := v_aces - 1;
  end loop;
  return v_total;
end $function$;

/** Dealer draws to 17, the hand is compared and settled. Internal. */
create or replace function public.tcg_bj_finish(p_r public.tcg_arcade_rounds)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_deck integer[]; v_pos integer; v_player integer[]; v_dealer integer[];
  v_total bigint; v_pv integer; v_dv integer;
  v_result text; v_payout bigint; v_status text;
begin
  v_deck := (select array_agg(x::integer) from jsonb_array_elements_text(p_r.state->'deck') as x);
  v_pos := (p_r.state->>'pos')::integer;
  v_player := (select array_agg(x::integer) from jsonb_array_elements_text(p_r.progress->'player') as x);
  v_dealer := (select array_agg(x::integer) from jsonb_array_elements_text(p_r.state->'dealer') as x);
  v_total := (p_r.state->>'stake_total')::bigint;
  v_pv := public.tcg_bj_value(v_player);
  v_dv := public.tcg_bj_value(v_dealer);
  while v_dv < 17 loop
    v_dealer := v_dealer || v_deck[v_pos];
    v_pos := v_pos + 1;
    v_dv := public.tcg_bj_value(v_dealer);
  end loop;

  if v_dv > 21 then v_result := 'dealer_bust'; v_payout := v_total * 2; v_status := 'cashed';
  elsif v_pv > v_dv then v_result := 'win'; v_payout := v_total * 2; v_status := 'cashed';
  elsif v_pv = v_dv then v_result := 'push'; v_payout := v_total; v_status := 'cashed';
  else v_result := 'lose'; v_payout := 0; v_status := 'busted';
  end if;

  if v_payout > 0 then
    perform public.tcg_payout_points(p_r.user_id, v_payout, 'blackjack',
      p_r.idempotency_key, 'blackjack ' || v_result);
  end if;
  update public.tcg_arcade_rounds set
    state = state || jsonb_build_object('dealer', to_jsonb(v_dealer), 'pos', v_pos),
    progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
      'dealer_value', v_dv, 'player_value', v_pv, 'result', v_result),
    status = v_status, payout_value = v_payout, updated_at = now()
    where id = p_r.id returning * into p_r;
  perform public.tcg_arcade_record(p_r.user_id, 'blackjack', p_r.idempotency_key, v_total, v_payout,
    jsonb_build_object('ok', true, 'game', 'blackjack', 'won', v_payout > v_total,
      'stake_value', v_total, 'result', v_result, 'player_value', v_pv,
      'dealer_value', v_dv,
      'multiplier', round(v_payout::numeric / nullif(v_total, 0), 4),
      'payout_points', v_payout));
  return public.tcg_arcade_view(p_r) || jsonb_build_object('result', v_result,
    'payout_points', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = p_r.user_id));
end $function$;

create or replace function public.tcg_blackjack_start(
  p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_arcade_rounds;
  v_max_stake bigint; v_min bigint;
  v_deck integer[]; v_player integer[]; v_dealer integer[];
  v_pv integer; v_dv integer; v_payout bigint;
begin
  v_uid := public.tcg_game_guard('blackjack', 'blackjack_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':blackjack:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'blackjack' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'blackjack');

  v_cfg := public.tcg_stake_config();
  v_max_stake := (v_cfg->>'blackjack_max_stake')::bigint;
  v_min := (v_cfg->>'min_points')::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'blackjack', p_idem);

  select array_agg(c) into v_deck
    from (select c from generate_series(0, 51) as c
          order by public.tcg_rand_int(100000000)) s;
  v_player := array[v_deck[1], v_deck[3]];
  v_dealer := array[v_deck[2], v_deck[4]];
  v_pv := public.tcg_bj_value(v_player);
  v_dv := public.tcg_bj_value(v_dealer);

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'blackjack', p_idem, p_points, 0,
    jsonb_build_object('deck', to_jsonb(v_deck), 'pos', 5,
      'dealer', to_jsonb(v_dealer), 'doubled', false, 'stake_total', p_points),
    jsonb_build_object('player', to_jsonb(v_player), 'dealer_up', v_dealer[1],
      'player_value', v_pv, 'doubled', false, 'stake_total', p_points),
    true)
  returning * into v_cached;

  -- naturals settle immediately
  if v_pv = 21 or v_dv = 21 then
    if v_pv = 21 and v_dv = 21 then
      v_payout := p_points;
      update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout,
        progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
          'dealer_value', v_dv, 'result', 'push'), updated_at = now()
        where id = v_cached.id returning * into v_cached;
      perform public.tcg_payout_points(v_uid, v_payout, 'blackjack', p_idem, 'blackjack push');
      perform public.tcg_arcade_record(v_uid, 'blackjack', p_idem, p_points, v_payout,
        jsonb_build_object('ok', true, 'game', 'blackjack', 'won', false,
          'stake_value', p_points, 'result', 'push', 'player_value', v_pv,
          'dealer_value', v_dv, 'multiplier', 1, 'payout_points', v_payout));
      return public.tcg_arcade_view(v_cached) || jsonb_build_object('result', 'push',
        'payout_points', v_payout,
        'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    elsif v_pv = 21 then
      v_payout := floor(p_points * 2.5);
      update public.tcg_arcade_rounds set status = 'cashed', payout_value = v_payout,
        progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
          'dealer_value', v_dv, 'result', 'blackjack'), updated_at = now()
        where id = v_cached.id returning * into v_cached;
      perform public.tcg_payout_points(v_uid, v_payout, 'blackjack', p_idem, 'blackjack natural');
      perform public.tcg_arcade_record(v_uid, 'blackjack', p_idem, p_points, v_payout,
        jsonb_build_object('ok', true, 'game', 'blackjack', 'won', true,
          'stake_value', p_points, 'result', 'blackjack', 'player_value', v_pv,
          'dealer_value', v_dv, 'multiplier', 2.5, 'payout_points', v_payout));
      return public.tcg_arcade_view(v_cached) || jsonb_build_object('result', 'blackjack',
        'payout_points', v_payout,
        'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    else
      update public.tcg_arcade_rounds set status = 'busted', payout_value = 0,
        progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
          'dealer_value', v_dv, 'result', 'dealer_blackjack'), updated_at = now()
        where id = v_cached.id returning * into v_cached;
      perform public.tcg_arcade_record(v_uid, 'blackjack', p_idem, p_points, 0,
        jsonb_build_object('ok', true, 'game', 'blackjack', 'won', false,
          'stake_value', p_points, 'result', 'dealer_blackjack', 'player_value', v_pv,
          'dealer_value', v_dv, 'multiplier', 0, 'payout_points', 0));
      return public.tcg_arcade_view(v_cached) || jsonb_build_object('result', 'dealer_blackjack',
        'payout_points', 0,
        'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    end if;
  end if;

  return public.tcg_arcade_view(v_cached) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_blackjack_action(p_round_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_arcade_rounds;
  v_deck integer[]; v_pos integer; v_player integer[]; v_dealer integer[];
  v_pv integer; v_total bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'blackjack' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  if p_action is null or p_action not in ('hit','stand','double') then
    raise exception 'INVALID_ACTION' using errcode = '22023';
  end if;

  v_deck := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'deck') as x);
  v_pos := (v_r.state->>'pos')::integer;
  v_player := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.progress->'player') as x);
  v_dealer := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'dealer') as x);
  v_total := (v_r.state->>'stake_total')::bigint;

  if p_action = 'double' then
    if (v_r.state->>'doubled')::boolean or cardinality(v_player) <> 2 then
      raise exception 'INVALID_ACTION' using errcode = '22023';
    end if;
    perform public.tcg_arcade_take_more(v_uid, v_r.stake_value, 'blackjack',
      v_r.idempotency_key, 'blackjack double');
    v_total := v_total + v_r.stake_value;
    v_player := v_player || v_deck[v_pos];
    v_pos := v_pos + 1;
    v_pv := public.tcg_bj_value(v_player);
    update public.tcg_arcade_rounds set
      state = state || jsonb_build_object('pos', v_pos, 'doubled', true, 'stake_total', v_total),
      progress = progress || jsonb_build_object('player', to_jsonb(v_player),
        'player_value', v_pv, 'doubled', true, 'stake_total', v_total),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    if v_pv > 21 then
      update public.tcg_arcade_rounds set status = 'busted', payout_value = 0,
        progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
          'dealer_value', public.tcg_bj_value(v_dealer), 'result', 'bust'),
        updated_at = now()
        where id = v_r.id returning * into v_r;
      perform public.tcg_arcade_record(v_uid, 'blackjack', v_r.idempotency_key, v_total, 0,
        jsonb_build_object('ok', true, 'game', 'blackjack', 'won', false,
          'stake_value', v_total, 'result', 'bust', 'player_value', v_pv,
          'dealer_value', public.tcg_bj_value(v_dealer), 'multiplier', 0, 'payout_points', 0));
      return public.tcg_arcade_view(v_r) || jsonb_build_object('result', 'bust',
        'payout_points', 0,
        'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    end if;
    select * into v_r from public.tcg_arcade_rounds where id = p_round_id;
    return public.tcg_bj_finish(v_r);
  end if;

  if p_action = 'hit' then
    v_player := v_player || v_deck[v_pos];
    v_pos := v_pos + 1;
    v_pv := public.tcg_bj_value(v_player);
    update public.tcg_arcade_rounds set
      state = state || jsonb_build_object('pos', v_pos),
      progress = progress || jsonb_build_object('player', to_jsonb(v_player),
        'player_value', v_pv),
      updated_at = now()
      where id = v_r.id returning * into v_r;
    if v_pv > 21 then
      update public.tcg_arcade_rounds set status = 'busted', payout_value = 0,
        progress = progress || jsonb_build_object('dealer', to_jsonb(v_dealer),
          'dealer_value', public.tcg_bj_value(v_dealer), 'result', 'bust'),
        updated_at = now()
        where id = v_r.id returning * into v_r;
      perform public.tcg_arcade_record(v_uid, 'blackjack', v_r.idempotency_key, v_total, 0,
        jsonb_build_object('ok', true, 'game', 'blackjack', 'won', false,
          'stake_value', v_total, 'result', 'bust', 'player_value', v_pv,
          'dealer_value', public.tcg_bj_value(v_dealer), 'multiplier', 0, 'payout_points', 0));
      return public.tcg_arcade_view(v_r) || jsonb_build_object('result', 'bust',
        'payout_points', 0,
        'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
    end if;
    if v_pv = 21 then
      select * into v_r from public.tcg_arcade_rounds where id = p_round_id;
      return public.tcg_bj_finish(v_r);
    end if;
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  -- stand
  return public.tcg_bj_finish(v_r);
end $function$;

-- RPC grants: helpers stay internal, only the game entry points are executable
revoke all on function public.tcg_arcade_view(public.tcg_arcade_rounds) from public, anon, authenticated;
revoke all on function public.tcg_arcade_record(uuid, text, text, bigint, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.tcg_arcade_take_more(uuid, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.tcg_arcade_close_previous(uuid, text) from public, anon, authenticated;
revoke all on function public.tcg_bj_value(integer[]) from public, anon, authenticated;
revoke all on function public.tcg_bj_finish(public.tcg_arcade_rounds) from public, anon, authenticated;
revoke all on function public.tcg_hilo_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_hilo_guess(uuid, text) from public, anon, authenticated;
revoke all on function public.tcg_hilo_cashout(uuid) from public, anon, authenticated;
revoke all on function public.tcg_tower_start(bigint, text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_tower_pick(uuid, integer) from public, anon, authenticated;
revoke all on function public.tcg_tower_cashout(uuid) from public, anon, authenticated;
revoke all on function public.tcg_chicken_start(bigint, text, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_chicken_step(uuid, integer) from public, anon, authenticated;
revoke all on function public.tcg_chicken_cashout(uuid) from public, anon, authenticated;
revoke all on function public.tcg_blackjack_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_blackjack_action(uuid, text) from public, anon, authenticated;
grant execute on function public.tcg_hilo_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_hilo_guess(uuid, text) to authenticated;
grant execute on function public.tcg_hilo_cashout(uuid) to authenticated;
grant execute on function public.tcg_tower_start(bigint, text, text, boolean) to authenticated;
grant execute on function public.tcg_tower_pick(uuid, integer) to authenticated;
grant execute on function public.tcg_tower_cashout(uuid) to authenticated;
grant execute on function public.tcg_chicken_start(bigint, text, text, boolean) to authenticated;
grant execute on function public.tcg_chicken_step(uuid, integer) to authenticated;
grant execute on function public.tcg_chicken_cashout(uuid) to authenticated;
grant execute on function public.tcg_blackjack_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_blackjack_action(uuid, text) to authenticated;
