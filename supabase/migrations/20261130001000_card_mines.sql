-- 2026-11-30 · Round 46 · New game: Card Mines (กับระเบิดการ์ด) — design: docs/DESIGN-CARD-MINES.md
--
-- Points-only. A 20-tile board hides M mines (1–15, chosen per round); positions are drawn
-- with crypto randomness at start and committed server-side. Each safe pick raises the
-- multiplier by the fair combinatorial odds, discounted by the house edge:
--   multiplier(k safe picks) = (1 − edge) × C(20,k) / C(20−M,k), capped at mines_max_multiplier
-- so RTP is exactly 1 − edge (97% at the default 3) before cap/floor effects.
--
-- Security posture copied from the Crash post-mortem (Round 41): mine_positions lives in a
-- column the player role cannot read — table grants are revoked and only safe columns are
-- re-granted — because RLS alone does not hide columns. Positions are revealed only inside
-- RPC responses after the round has settled. The game starts DISABLED (mines_enabled = 0);
-- the owner flips it on after reviewing the playtest + RTP simulation in REPORT-ROUND-46.

insert into public.tcg_settings (key, value) values
  ('mines_enabled', '"0"'::jsonb),
  ('mines_edge_percent', to_jsonb(3)),
  ('mines_max_stake', to_jsonb(10000)),
  ('mines_max_multiplier', to_jsonb(250))
on conflict (key) do nothing;

-- expose the mines knobs to every board through the shared config (same clamps server-side)
create or replace function public.tcg_stake_config()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'card_bonus_percent',  least(50, greatest(0, public.tcg_setting_num('stake_card_bonus_percent', 5))),
    'min_points',          least(1000, greatest(1, public.tcg_setting_num('stake_min_points', 10)))::int,
    'max_value',           least(10000000, greatest(100, public.tcg_setting_num('stake_max_value', 100000)))::int,
    'daily_rounds',        least(10000, greatest(1, public.tcg_setting_num('game_daily_limit_rounds', 300)))::int,
    'exchange_to_points_bonus', least(50, greatest(0, public.tcg_setting_num('exchange_card_to_points_bonus', 5))),
    'exchange_to_card_fee',     least(50, greatest(0, public.tcg_setting_num('exchange_points_to_card_fee', 8))),
    'tradeup_fee_percent',      least(50, greatest(0, public.tcg_setting_num('tradeup_fee_percent', 10))),
    'tradeup_enabled',          public.tcg_game_enabled('tradeup_enabled'),
    'casebreak_enabled',        public.tcg_game_enabled('casebreak_enabled'),
    'casebreak_edge_percent',   least(50, greatest(0, public.tcg_setting_num('casebreak_edge_percent', 12))),
    'casebreak_max_cards',      least(200, greatest(5, public.tcg_setting_num('casebreak_max_cards', 50)))::int,
    'crash_enabled',            public.tcg_game_enabled('crash_enabled'),
    'crash_edge_percent',       least(20, greatest(0, public.tcg_setting_num('crash_edge_percent', 3))),
    'crash_max_multiplier',     least(100, greatest(2, public.tcg_setting_num('crash_max_multiplier', 25))),
    'crash_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('crash_max_stake', 20000)))::int,
    -- CHANGED (Round 46): Card Mines knobs
    'mines_enabled',            public.tcg_game_enabled('mines_enabled'),
    'mines_edge_percent',       least(20, greatest(0, public.tcg_setting_num('mines_edge_percent', 3))),
    'mines_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('mines_max_stake', 10000)))::int,
    'mines_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('mines_max_multiplier', 250))),
    'adult_required',           true
  );
$$;

-- the shared rounds ledger learns the new game name
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds
  add constraint tcg_game_rounds_game_check
  check (game in ('tradeup','casebreak','crash','exchange','mines'));

-- ---------------------------------------------------------------------------
-- Stateful round table. mine_positions is committed at start and must never be
-- readable by the player role (the Crash death_step lesson).
-- ---------------------------------------------------------------------------
create table if not exists public.tcg_mines_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  stake_value bigint not null,
  points_in bigint not null default 0,
  tiles integer not null default 20,
  mines_count integer not null,
  mine_positions integer[] not null,
  picks integer[] not null default '{}',
  edge_percent numeric not null,
  payout_value bigint not null default 0,
  status text not null default 'alive' check (status in ('alive','busted','cashed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists tcg_mines_rounds_idem
  on public.tcg_mines_rounds (user_id, idempotency_key);
create index if not exists tcg_mines_rounds_open
  on public.tcg_mines_rounds (user_id, status) where status = 'alive';

alter table public.tcg_mines_rounds enable row level security;
drop policy if exists "own mines read" on public.tcg_mines_rounds;
create policy "own mines read" on public.tcg_mines_rounds
  for select using (user_id = auth.uid() or public.tcg_is_staff());

-- column-level lockdown: everything except mine_positions is readable by its owner
revoke all on public.tcg_mines_rounds from anon, authenticated, public;
grant select (
  id, user_id, idempotency_key, stake_value, points_in, tiles, mines_count,
  picks, edge_percent, payout_value, status, created_at, updated_at
) on public.tcg_mines_rounds to authenticated;
grant all on public.tcg_mines_rounds to service_role;

-- ---------------------------------------------------------------------------
-- Helpers (internal: no client grants)
-- ---------------------------------------------------------------------------
/** Fair mines multiplier after k safe picks, discounted by edge and capped. */
create or replace function public.tcg_mines_multiplier(
  p_tiles integer, p_mines integer, p_picks integer, p_edge numeric, p_cap numeric
) returns numeric language plpgsql immutable set search_path = public, pg_temp as $function$
declare v_raw numeric := 1; i integer;
begin
  if p_picks <= 0 then return 1; end if;
  for i in 0 .. p_picks - 1 loop
    v_raw := v_raw * (p_tiles - i)::numeric / (p_tiles - p_mines - i);
  end loop;
  return round(least(p_cap, (1 - p_edge / 100) * v_raw), 4);
end $function$;

/** Close a previous live round when a new one starts: untouched rounds refund, played ones forfeit. */
create or replace function public.tcg_mines_close_previous(p_uid uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_r public.tcg_mines_rounds;
begin
  for v_r in select * from public.tcg_mines_rounds r
    where r.user_id = p_uid and r.status = 'alive' for update
  loop
    if cardinality(v_r.picks) = 0 then
      perform public.tcg_payout_points(p_uid, v_r.stake_value, 'mines', v_r.idempotency_key,
        'mines refund (round replaced)');
      update public.tcg_mines_rounds
        set status = 'cancelled', payout_value = v_r.stake_value, updated_at = now()
        where id = v_r.id;
    else
      update public.tcg_mines_rounds
        set status = 'busted', payout_value = 0, updated_at = now()
        where id = v_r.id;
      insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
        cards_in, payout_points, payout_value, won, detail)
      values (p_uid, 'mines', v_r.idempotency_key, v_r.stake_value, v_r.points_in,
        0, 0, 0, false, jsonb_build_object('ok', true, 'game', 'mines', 'won', false,
          'stake_value', v_r.stake_value, 'mines_count', v_r.mines_count,
          'picks_count', cardinality(v_r.picks), 'abandoned', true))
      on conflict (user_id, game, idempotency_key) do nothing;
    end if;
  end loop;
end $function$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.tcg_mines_start(
  p_points bigint, p_mines integer, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_mines_rounds;
  v_edge numeric; v_max_stake bigint; v_cap numeric; v_min bigint;
  v_positions integer[];
begin
  v_uid := public.tcg_game_guard('mines', 'mines_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':mines:' || p_idem, 0));

  select * into v_cached from public.tcg_mines_rounds r
    where r.user_id = v_uid and r.idempotency_key = p_idem;
  if found then
    return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_cached.stake_value,
      'tiles', v_cached.tiles, 'mines', v_cached.mines_count, 'picks', to_jsonb(v_cached.picks),
      'status', v_cached.status, 'payout_value', v_cached.payout_value, 'replayed', true);
  end if;

  perform public.tcg_mines_close_previous(v_uid);

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'mines_edge_percent')::numeric;
  v_max_stake := (v_cfg->>'mines_max_stake')::bigint;
  v_cap := (v_cfg->>'mines_max_multiplier')::numeric;
  v_min := (v_cfg->>'min_points')::bigint;

  if p_mines is null or p_mines < 1 or p_mines > 15 then raise exception 'INVALID_MINES' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  -- crypto-shuffled sample without replacement: order 20 tiles by crypto ints, take M
  select array_agg(p) into v_positions
    from (select p from generate_series(0, 19) as p
          order by public.tcg_rand_int(1000000) limit p_mines) s;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'mines', p_idem);

  insert into public.tcg_mines_rounds (user_id, idempotency_key, stake_value, points_in,
    tiles, mines_count, mine_positions, picks, edge_percent)
  values (v_uid, p_idem, p_points, p_points, 20, p_mines, v_positions, '{}'::integer[], v_edge)
  returning * into v_cached;

  return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_cached.stake_value,
    'tiles', 20, 'mines', p_mines, 'picks', to_jsonb(v_cached.picks), 'status', 'alive',
    'multiplier', 1,
    'next_multiplier', public.tcg_mines_multiplier(20, p_mines, 1, v_edge, v_cap),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_mines_pick(p_round_id uuid, p_tile integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_mines_rounds; v_cap numeric;
  v_k integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_mines_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  v_cap := (public.tcg_stake_config()->>'mines_max_multiplier')::numeric;
  v_k := cardinality(v_r.picks);

  if v_r.status <> 'alive' then
    return jsonb_build_object('ok', true, 'status', v_r.status, 'picks', to_jsonb(v_r.picks),
      'picks_count', v_k,
      'multiplier', public.tcg_mines_multiplier(v_r.tiles, v_r.mines_count, v_k, v_r.edge_percent, v_cap),
      'payout_value', v_r.payout_value,
      'mine_positions', case when v_r.status in ('busted', 'cashed')
                             then to_jsonb(v_r.mine_positions) else null end);
  end if;

  if p_tile is null or p_tile < 0 or p_tile >= v_r.tiles then
    raise exception 'TILE_OUT_OF_RANGE' using errcode = '22023';
  end if;
  if p_tile = any (v_r.picks) then
    raise exception 'TILE_ALREADY_PICKED' using errcode = '22023';
  end if;

  -- mine: the round busts; positions are revealed now that the round is over
  if p_tile = any (v_r.mine_positions) then
    v_mult := public.tcg_mines_multiplier(v_r.tiles, v_r.mines_count, v_k, v_r.edge_percent, v_cap);
    update public.tcg_mines_rounds
      set status = 'busted', payout_value = 0, updated_at = now()
      where id = v_r.id returning * into v_r;
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
      cards_in, payout_points, payout_value, won, detail)
    values (v_uid, 'mines', v_r.idempotency_key, v_r.stake_value, v_r.points_in,
      0, 0, 0, false, jsonb_build_object('ok', true, 'game', 'mines', 'won', false,
        'stake_value', v_r.stake_value, 'mines_count', v_r.mines_count,
        'picks_count', v_k, 'hit_tile', p_tile, 'multiplier', v_mult))
    on conflict (user_id, game, idempotency_key) do nothing;
    return jsonb_build_object('ok', true, 'status', 'busted', 'hit_tile', p_tile,
      'mine_positions', to_jsonb(v_r.mine_positions), 'picks', to_jsonb(v_r.picks),
      'picks_count', v_k, 'multiplier', v_mult, 'payout_value', 0,
      'stake_value', v_r.stake_value);
  end if;

  v_r.picks := v_r.picks || p_tile;
  v_k := v_k + 1;
  v_mult := public.tcg_mines_multiplier(v_r.tiles, v_r.mines_count, v_k, v_r.edge_percent, v_cap);

  -- every safe tile found: settle immediately at the top multiplier
  if v_k >= v_r.tiles - v_r.mines_count then
    v_payout := floor(v_r.stake_value * v_mult);
    perform public.tcg_payout_points(v_uid, v_payout, 'mines', v_r.idempotency_key,
      'mines full clear x' || v_mult);
    update public.tcg_mines_rounds
      set picks = v_r.picks, status = 'cashed', payout_value = v_payout, updated_at = now()
      where id = v_r.id returning * into v_r;
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
      cards_in, payout_points, payout_value, won, detail)
    values (v_uid, 'mines', v_r.idempotency_key, v_r.stake_value, v_r.points_in,
      0, v_payout, v_payout, true, jsonb_build_object('ok', true, 'game', 'mines', 'won', true,
        'stake_value', v_r.stake_value, 'mines_count', v_r.mines_count,
        'picks_count', v_k, 'multiplier', v_mult, 'auto_cash', true))
    on conflict (user_id, game, idempotency_key) do nothing;
    return jsonb_build_object('ok', true, 'status', 'cashed', 'picks', to_jsonb(v_r.picks),
      'picks_count', v_k, 'multiplier', v_mult, 'payout_points', v_payout,
      'mine_positions', to_jsonb(v_r.mine_positions),
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  update public.tcg_mines_rounds set picks = v_r.picks, updated_at = now() where id = v_r.id;
  return jsonb_build_object('ok', true, 'status', 'alive', 'picks', to_jsonb(v_r.picks),
    'picks_count', v_k, 'multiplier', v_mult,
    'next_multiplier', public.tcg_mines_multiplier(v_r.tiles, v_r.mines_count, v_k + 1, v_r.edge_percent, v_cap),
    'potential', floor(v_r.stake_value * v_mult), 'stake_value', v_r.stake_value);
end $function$;

create or replace function public.tcg_mines_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_mines_rounds; v_cap numeric;
  v_k integer; v_mult numeric; v_payout bigint;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_mines_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  v_cap := (public.tcg_stake_config()->>'mines_max_multiplier')::numeric;
  v_k := cardinality(v_r.picks);
  v_mult := public.tcg_mines_multiplier(v_r.tiles, v_r.mines_count, v_k, v_r.edge_percent, v_cap);

  if v_r.status <> 'alive' then
    return jsonb_build_object('ok', true, 'status', v_r.status, 'picks', to_jsonb(v_r.picks),
      'picks_count', v_k, 'multiplier', v_mult, 'payout_value', v_r.payout_value,
      'mine_positions', case when v_r.status in ('busted', 'cashed')
                             then to_jsonb(v_r.mine_positions) else null end);
  end if;

  -- nothing picked yet: cancelling is free — refund the stake, no ledger round is written
  if v_k = 0 then
    perform public.tcg_payout_points(v_uid, v_r.stake_value, 'mines', v_r.idempotency_key,
      'mines refund (cancelled)');
    update public.tcg_mines_rounds
      set status = 'cancelled', payout_value = v_r.stake_value, updated_at = now()
      where id = v_r.id;
    return jsonb_build_object('ok', true, 'status', 'cancelled', 'refunded', true,
      'picks_count', 0, 'multiplier', 1, 'stake_value', v_r.stake_value,
      'payout_points', v_r.stake_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_payout := floor(v_r.stake_value * v_mult);
  perform public.tcg_payout_points(v_uid, v_payout, 'mines', v_r.idempotency_key,
    'mines cash-out x' || v_mult);
  update public.tcg_mines_rounds
    set status = 'cashed', payout_value = v_payout, updated_at = now()
    where id = v_r.id returning * into v_r;
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'mines', v_r.idempotency_key, v_r.stake_value, v_r.points_in,
    0, v_payout, v_payout, true, jsonb_build_object('ok', true, 'game', 'mines', 'won', true,
      'stake_value', v_r.stake_value, 'mines_count', v_r.mines_count,
      'picks_count', v_k, 'multiplier', v_mult))
  on conflict (user_id, game, idempotency_key) do nothing;
  return jsonb_build_object('ok', true, 'status', 'cashed', 'picks', to_jsonb(v_r.picks),
    'picks_count', v_k, 'multiplier', v_mult, 'stake_value', v_r.stake_value,
    'payout_points', v_payout, 'mine_positions', to_jsonb(v_r.mine_positions),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- RPC grants: clients may execute the three game entry points, nothing internal
revoke all on function public.tcg_mines_start(bigint, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_mines_pick(uuid, integer) from public, anon, authenticated;
revoke all on function public.tcg_mines_cashout(uuid) from public, anon, authenticated;
revoke all on function public.tcg_mines_multiplier(integer, integer, integer, numeric, numeric) from public, anon, authenticated;
revoke all on function public.tcg_mines_close_previous(uuid) from public, anon, authenticated;
grant execute on function public.tcg_mines_start(bigint, integer, text, boolean) to authenticated;
grant execute on function public.tcg_mines_pick(uuid, integer) to authenticated;
grant execute on function public.tcg_mines_cashout(uuid) to authenticated;
