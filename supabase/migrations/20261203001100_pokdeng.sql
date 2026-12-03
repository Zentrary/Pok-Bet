-- Casino pack, part 4: Pok Deng (two-card Thai showdown, optional third card).
--
-- Deal RPC locks the stake and commits a shuffled 52-card deck inside the secret
-- arcade-round state. The action RPC reveals the player's choice, runs the dealer
-- tableau (draw 0-4, stand 5-9), settles the 3:5 / special-multiplier paytable and
-- records the round. The browser only sees the player's cards and the dealer upcard
-- until the hand is decided.

alter table public.tcg_arcade_rounds drop constraint if exists tcg_arcade_rounds_game_check;
alter table public.tcg_arcade_rounds add constraint tcg_arcade_rounds_game_check
  check (game in ('hilo','tower','blackjack','chicken','pokdeng'));

insert into public.tcg_settings (key, value) values
  ('pokdeng_enabled', 'true'::jsonb),
  ('pokdeng_max_stake', to_jsonb(100000))
on conflict (key) do nothing;

/** Last digit of the hand total (A=1, 2-9 face, 10/J/Q/K=0). */
create or replace function public.tcg_pokdeng_value(p_cards integer[])
returns integer language sql immutable set search_path = public, pg_temp as $function$
  select (coalesce(sum(case when ((c % 13) + 1) >= 10 then 0 else (c % 13) + 1 end), 0) % 10)::integer
  from unnest(coalesce(p_cards, '{}'::integer[])) as c;
$function$;

/** Three distinct ranks in sequence; Ace plays low (A-2-3) or high (Q-K-A). */
create or replace function public.tcg_pokdeng_straight(p_cards integer[])
returns boolean language plpgsql immutable set search_path = public, pg_temp as $function$
declare v_ranks integer[];
begin
  select array_agg(distinct ((c % 13) + 1)) into v_ranks
    from unnest(coalesce(p_cards, '{}'::integer[])) as c;
  if cardinality(v_ranks) <> 3 then return false; end if;
  if (select max(r) - min(r) from unnest(v_ranks) as r) = 2 then return true; end if;
  return v_ranks @> array[1,12,13] and cardinality(v_ranks) = 3;
end $function$;

/** Special-hand multiplier applied to the 6:5 win profit. */
create or replace function public.tcg_pokdeng_multiplier(p_cards integer[])
returns integer language plpgsql immutable set search_path = public, pg_temp as $function$
declare
  v_ranks integer[]; v_suits integer[]; v_counts integer[];
  v_value integer; v_flush boolean; v_straight boolean;
begin
  select array_agg((c % 13) + 1), array_agg(c / 13)
    into v_ranks, v_suits from unnest(p_cards) as c;
  if cardinality(p_cards) = 2 then
    v_value := public.tcg_pokdeng_value(p_cards);
    if v_ranks[1] = v_ranks[2] then return 2; end if;                    -- pair
    if v_suits[1] = v_suits[2] then return 2; end if;                    -- deng
    if v_value in (8,9) then return 2; end if;                            -- pok
    return 1;
  end if;
  if cardinality(p_cards) = 3 then
    select array_agg(cnt) into v_counts from (
      select count(*) as cnt from unnest(v_ranks) as r group by r
    ) s;
    if 3 = any(v_counts) then return 15; end if;                          -- three of a kind
    v_flush := v_suits[1] = v_suits[2] and v_suits[2] = v_suits[3];
    v_straight := public.tcg_pokdeng_straight(p_cards);
    if v_straight and v_flush then return 8; end if;                      -- straight flush
    if v_straight or v_flush then return 3; end if;
    if v_ranks[1] >= 11 and v_ranks[2] >= 11 and v_ranks[3] >= 11 then return 3; end if;
    return 1;
  end if;
  return 1;
end $function$;

/** Internal settlement: caller already holds the round lock and verified ownership. */
create or replace function public.tcg_pokdeng_finish(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_r public.tcg_arcade_rounds;
  v_deck integer[]; v_pos integer; v_player integer[]; v_dealer integer[];
  v_pv integer; v_dv integer; v_pm integer; v_dm integer;
  v_stake bigint; v_payout bigint := 0; v_profit bigint := 0;
  v_result text;
begin
  select * into v_r from public.tcg_arcade_rounds where id = p_round_id for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'result', v_r.progress->>'result',
      'payout_points', v_r.payout_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_r.user_id));
  end if;

  v_deck := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'deck') as x);
  v_pos := (v_r.state->>'pos')::integer;
  v_player := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.progress->'player') as x);
  v_dealer := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'dealer') as x);
  v_stake := v_r.stake_value;

  -- A natural on either side ends the hand before any draw.
  if not (
    (cardinality(v_player) = 2 and public.tcg_pokdeng_value(v_player) >= 8)
    or public.tcg_pokdeng_value(v_dealer) >= 8
  ) then
    if public.tcg_pokdeng_value(v_dealer) <= 4 then
      v_dealer := v_dealer || v_deck[v_pos];
      v_pos := v_pos + 1;
    end if;
  end if;

  v_pv := public.tcg_pokdeng_value(v_player);
  v_dv := public.tcg_pokdeng_value(v_dealer);
  v_pm := public.tcg_pokdeng_multiplier(v_player);
  v_dm := public.tcg_pokdeng_multiplier(v_dealer);

  if v_pv > v_dv then
    v_result := 'win';
    v_profit := (v_stake * 3 * v_pm) / 5;
    v_payout := v_stake + v_profit;
  elsif v_pv < v_dv then
    v_result := 'lose';
    v_payout := 0;
  else
    v_result := 'push';
    v_payout := v_stake;
  end if;

  if v_payout > 0 then
    perform public.tcg_payout_points(v_r.user_id, v_payout, 'pokdeng', v_r.idempotency_key,
      'pokdeng ' || v_result);
  end if;

  update public.tcg_arcade_rounds set
    state = state || jsonb_build_object('dealer', to_jsonb(v_dealer), 'pos', v_pos),
    progress = progress || jsonb_build_object(
      'player', to_jsonb(v_player), 'dealer', to_jsonb(v_dealer),
      'player_value', v_pv, 'dealer_value', v_dv,
      'player_multiplier', v_pm, 'dealer_multiplier', v_dm,
      'result', v_result, 'profit', v_profit),
    status = case when v_result = 'lose' then 'busted' else 'cashed' end,
    payout_value = v_payout,
    acted = true,
    updated_at = now()
    where id = v_r.id
    returning * into v_r;

  perform public.tcg_arcade_record(v_r.user_id, 'pokdeng', v_r.idempotency_key, v_stake, v_payout,
    jsonb_build_object(
      'ok', true, 'game', 'pokdeng', 'won', v_result = 'win',
      'stake_value', v_stake, 'result', v_result,
      'player', to_jsonb(v_player), 'dealer', to_jsonb(v_dealer),
      'player_value', v_pv, 'dealer_value', v_dv,
      'player_multiplier', v_pm, 'dealer_multiplier', v_dm,
      'profit', v_profit, 'multiplier', v_pm,
      'payout_points', v_payout));

  return public.tcg_arcade_view(v_r) || jsonb_build_object(
    'result', v_result,
    'payout_points', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_r.user_id));
end $function$;

create or replace function public.tcg_pokdeng_deal(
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
  v_player integer[];
  v_dealer integer[];
  v_pv integer;
  v_dv integer;
  v_round public.tcg_arcade_rounds;
begin
  v_uid := public.tcg_game_guard('pokdeng', 'pokdeng_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':pokdeng:' || p_idem, 0));

  select * into v_cached from public.tcg_arcade_rounds r
    where r.user_id = v_uid and r.game = 'pokdeng' and r.idempotency_key = p_idem;
  if found then
    return public.tcg_arcade_view(v_cached) || jsonb_build_object(
      'result', v_cached.progress->>'result',
      'payout_points', v_cached.payout_value,
      'replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  perform public.tcg_arcade_close_previous(v_uid, 'pokdeng');

  v_cfg := public.tcg_stake_config();
  v_min := greatest(5, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(5, public.tcg_setting_num('pokdeng_max_stake', 100000)))::bigint;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  if p_points % 5 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'pokdeng', p_idem);

  select array_agg(c) into v_deck
    from (select c from generate_series(0, 51) as c order by public.tcg_rand_int(100000000)) s;
  v_player := array[v_deck[1], v_deck[3]];
  v_dealer := array[v_deck[2], v_deck[4]];
  v_pv := public.tcg_pokdeng_value(v_player);
  v_dv := public.tcg_pokdeng_value(v_dealer);

  insert into public.tcg_arcade_rounds (user_id, game, idempotency_key, stake_value,
    edge_percent, state, progress, acted)
  values (v_uid, 'pokdeng', p_idem, p_points, 5.5,
    jsonb_build_object('deck', to_jsonb(v_deck), 'pos', 5, 'dealer', to_jsonb(v_dealer)),
    jsonb_build_object('player', to_jsonb(v_player), 'dealer_up', v_dealer[1],
      'player_value', v_pv, 'stake', p_points),
    false)
  returning * into v_round;

  -- Pok 8 / Pok 9 is a natural: no draw, settle immediately.
  if v_pv >= 8 or v_dv >= 8 then
    return public.tcg_pokdeng_finish(v_round.id);
  end if;

  return public.tcg_arcade_view(v_round) || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

create or replace function public.tcg_pokdeng_action(p_round_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid();
  v_r public.tcg_arcade_rounds;
  v_deck integer[]; v_pos integer; v_player integer[];
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_arcade_rounds r
    where r.id = p_round_id and r.user_id = v_uid and r.game = 'pokdeng' for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return public.tcg_arcade_view(v_r) || jsonb_build_object(
      'result', v_r.progress->>'result',
      'payout_points', v_r.payout_value,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;
  if p_action is null or p_action not in ('draw','stand') then
    raise exception 'INVALID_ACTION' using errcode = '22023';
  end if;

  if p_action = 'draw' then
    v_deck := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.state->'deck') as x);
    v_pos := (v_r.state->>'pos')::integer;
    v_player := (select array_agg(x::integer) from jsonb_array_elements_text(v_r.progress->'player') as x);
    v_player := v_player || v_deck[v_pos];
    update public.tcg_arcade_rounds set
      state = state || jsonb_build_object('pos', v_pos + 1),
      progress = progress || jsonb_build_object('player', to_jsonb(v_player),
        'player_value', public.tcg_pokdeng_value(v_player)),
      acted = true,
      updated_at = now()
      where id = v_r.id;
  end if;

  return public.tcg_pokdeng_finish(p_round_id);
end $function$;

revoke all on function public.tcg_pokdeng_value(integer[]) from public, anon, authenticated;
revoke all on function public.tcg_pokdeng_straight(integer[]) from public, anon, authenticated;
revoke all on function public.tcg_pokdeng_multiplier(integer[]) from public, anon, authenticated;
revoke all on function public.tcg_pokdeng_finish(uuid) from public, anon, authenticated;
revoke all on function public.tcg_pokdeng_deal(bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_pokdeng_action(uuid, text) from public, anon, authenticated;
grant execute on function public.tcg_pokdeng_deal(bigint, text, boolean) to authenticated;
grant execute on function public.tcg_pokdeng_action(uuid, text) to authenticated;