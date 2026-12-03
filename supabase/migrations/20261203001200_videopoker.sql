-- Casino pack, part 5: Video Poker (Jacks or Better, five-card draw).
--
-- Start RPC takes the stake and commits a shuffled deck + five-card hand in
-- the secret arcade state. The draw RPC validates the hold positions, replaces
-- the other cards once, evaluates the final hand and settles the published
-- 7/5 Jacks-or-Better paytable. The browser never sees the remaining deck.

alter table public.tcg_arcade_rounds drop constraint if exists tcg_arcade_rounds_game_check;
alter table public.tcg_arcade_rounds add constraint tcg_arcade_rounds_game_check
  check (game in ('hilo','tower','blackjack','chicken','pokdeng','videopoker'));

insert into public.tcg_settings (key, value) values
  ('videopoker_enabled', 'true'::jsonb),
  ('videopoker_max_stake', to_jsonb(100000))
on conflict (key) do nothing;

/** Evaluate a five-card hand into {key, multiplier}. Total-return paytable. */
create or replace function public.tcg_videopoker_eval(p_cards integer[])
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $function$
declare
  v_ranks integer[]; v_suits integer[]; v_counts integer[];
  v_distinct integer; v_min integer; v_max integer;
  v_flush boolean; v_straight boolean; v_royal boolean;
  v_key text := 'none'; v_mult integer := 0;
begin
  if cardinality(p_cards) <> 5 then
    return jsonb_build_object('key', 'none', 'multiplier', 0);
  end if;
  select array_agg((c % 13) + 2), array_agg(c / 13)
    into v_ranks, v_suits from unnest(p_cards) as c;
  select array_agg(cnt order by cnt desc, rank desc) into v_counts from (
    select (c % 13) + 2 as rank, count(*) as cnt from unnest(p_cards) as c group by 1
  ) s;
  select count(distinct r), min(r), max(r) into v_distinct, v_min, v_max from unnest(v_ranks) as r;

  v_flush := v_suits[1] = v_suits[2] and v_suits[2] = v_suits[3]
         and v_suits[3] = v_suits[4] and v_suits[4] = v_suits[5];
  v_straight := v_distinct = 5 and (
    v_max - v_min = 4 or v_ranks @> array[2,3,4,5,14]
  );
  v_royal := v_flush and v_ranks @> array[10,11,12,13,14];

  if v_royal then v_key := 'royal'; v_mult := 250;
  elsif v_flush and v_straight then v_key := 'straightFlush'; v_mult := 50;
  elsif v_counts[1] = 4 then v_key := 'quads'; v_mult := 25;
  elsif v_counts[1] = 3 and v_counts[2] = 2 then v_key := 'fullHouse'; v_mult := 7;
  elsif v_flush then v_key := 'flush'; v_mult := 5;
  elsif v_straight then v_key := 'straight'; v_mult := 4;
  elsif v_counts[1] = 3 then v_key := 'trips'; v_mult := 3;
  elsif v_counts[1] = 2 and v_counts[2] = 2 then v_key := 'twoPair'; v_mult := 2;
  elsif v_counts[1] = 2 then
    if exists (
      select 1 from unnest(v_ranks) as r
      where r >= 11 and (select count(*) from unnest(v_ranks) as x where x = r) = 2
    ) then
      v_key := 'jacks'; v_mult := 1;
    end if;
  end if;

  return jsonb_build_object('key', v_key, 'multiplier', v_mult);
end $function$;

create or replace function public.tcg_videopoker_start(
  p_points bigint,
  p_idem text,
  p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid;
  v_cfg jsonb;
  v_min bigint;
  v_max_stake bigint;
  v_cached public.tcg_arcade_rounds;
  v_deck integer[];
  v_hand integer[];
  v_round public.tcg_arcade_rounds;
begin
  v_uid := public.tcg_game_guard('videopoker', 'videopoker_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':videopoker:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'videopoker' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object(
      'result', v_cached.progress->>'hand_key',
      'payout_points', v_cached.payout_value,
      'replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'videopoker');

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg->>'min_points')::bigint;
  v_max_stake := least(100000, greatest(1, public.tcg_setting_num('videopoker_max_stake', 100000)))::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'videopoker', p_idem);

  select array_agg(c) into v_deck
    from (select c from generate_series(0, 51) as c order by public.tcg_rand_int(100000000)) s;
  v_hand := array[v_deck[1], v_deck[2], v_deck[3], v_deck[4], v_deck[5]];

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'videopoker', p_idem, p_points, 4,
    jsonb_build_object('deck', to_jsonb(v_deck), 'pos', 6),
    jsonb_build_object('hand', to_jsonb(v_hand), 'stake', p_points),
    false)
  returning * into v_round;

  return public.tcg_arcade_view(v_round) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_videopoker_draw(p_round_id uuid, p_holds jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid();
  v_r public.tcg_arcade_rounds;
  v_deck integer[]; v_pos integer; v_hand integer[]; v_next integer[] := '{}'::integer[];
  v_holds integer[] := '{}'::integer[];
  v_eval jsonb; v_mult integer; v_payout bigint := 0;
  i integer;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'videopoker' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'result', v_r.progress->>'hand_key',
      'payout_points', v_r.payout_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  if p_holds is null then p_holds := '[]'::jsonb; end if;
  if jsonb_typeof(p_holds) <> 'array' or jsonb_array_length(p_holds) > 5 then
    raise exception 'INVALID_HOLDS' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements_text(p_holds) as h where h !~ '^[0-4]$') then
    raise exception 'INVALID_HOLDS' using errcode = '22023';
  end if;
  select coalesce(array_agg(h::integer), '{}'::integer[]) into v_holds
    from jsonb_array_elements_text(p_holds) as h;
  if cardinality(v_holds) <> (select count(distinct h) from unnest(v_holds) as h) then
    raise exception 'INVALID_HOLDS' using errcode = '22023';
  end if;

  v_deck := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'deck') as x);
  v_pos := (v_r.state->>'pos')::integer;
  v_hand := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.progress->'hand') as x);

  for i in 0..4 loop
    if i = any(v_holds) then
      v_next := v_next || v_hand[i + 1];
    else
      v_next := v_next || v_deck[v_pos];
      v_pos := v_pos + 1;
    end if;
  end loop;

  v_eval := public.tcg_videopoker_eval(v_next);
  v_mult := (v_eval->>'multiplier')::integer;
  v_payout := v_r.stake_value * v_mult;

  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'videopoker', v_r.idempotency_key,
      'videopoker ' || (v_eval->>'key'));
  end if;

  update public.tcg_arcade_rounds set
    state = state || jsonb_build_object('pos', v_pos),
    progress = progress || jsonb_build_object(
      'hand', to_jsonb(v_next), 'holds', to_jsonb(v_holds),
      'hand_key', v_eval->>'key', 'multiplier', v_mult),
    status = case when v_payout > 0 then 'cashed' else 'busted' end,
    payout_value = v_payout,
    acted = true,
    updated_at = now()
    where id = v_r.id
    returning * into v_r;

  perform public.tcg_arcade_record(v_uid, 'videopoker', v_r.idempotency_key, v_r.stake_value, v_payout,
    jsonb_build_object(
      'ok', true, 'game', 'videopoker', 'won', v_payout > v_r.stake_value,
      'stake_value', v_r.stake_value, 'result', v_eval->>'key',
      'hand', to_jsonb(v_next), 'holds', to_jsonb(v_holds),
      'hand_key', v_eval->>'key', 'multiplier', v_mult,
      'payout_points', v_payout));

  return public.tcg_arcade_view(v_r) || jsonb_build_object(
    'result', v_eval->>'key',
    'payout_points', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_videopoker_eval(integer[]) from public, anon, authenticated;
revoke all on function public.tcg_videopoker_start(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_videopoker_draw(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.tcg_videopoker_start(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_videopoker_draw(uuid, jsonb) to authenticated;