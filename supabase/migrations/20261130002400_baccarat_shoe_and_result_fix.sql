-- Round 64 fix: Baccarat deals from a real 8-deck shoe (no duplicate card
-- within a hand — the old independent draws could show e.g. two 6♠ in one
-- hand), and the stored result is classified by who actually won the bet:
-- a Banker win at a 1-point stake pays stake + floor(0.95) = stake back, which
-- the old profit-based classifier mislabelled as a push ("เสมอ").

create or replace function public.tcg_baccarat_play(
  p_points bigint,
  p_side text,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_side text := lower(coalesce(p_side, ''));
  v_detail jsonb;
  -- six distinct cards from a 416-card shoe, in deal order
  v_idx int[] := '{}';
  v_suits int[] := '{}'; v_ranks int[] := '{}';
  v_p_suits int[] := '{}'; v_p_ranks int[] := '{}';
  v_b_suits int[] := '{}'; v_b_ranks int[] := '{}';
  v_pt int := 0; v_bt int := 0;
  v_p3 boolean := false; v_p3v int := -1;
  c_idx int; k int;
  v_winner text; v_payout bigint; v_won boolean; v_result text;
  v_player_hand jsonb; v_banker_hand jsonb;
begin
  v_uid := public.tcg_game_guard('baccarat', 'baccarat_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':baccarat:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'baccarat' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg ->> 'min_points')::bigint;
  v_max_stake := (v_cfg ->> 'baccarat_max_stake')::bigint;
  if v_side not in ('player', 'banker', 'tie') then raise exception 'INVALID_SIDE' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'baccarat', p_idem);

  -- Draw six distinct shoe cards (index -> suit (idx/13)%4, rank idx%13+1).
  while coalesce(array_length(v_idx, 1), 0) < 6 loop
    c_idx := public.tcg_rand_int(416) - 1;
    if not (c_idx = any (v_idx)) then
      v_idx := v_idx || c_idx;
    end if;
  end loop;
  for k in 1..6 loop
    v_suits := v_suits || ((v_idx[k] / 13) % 4);
    v_ranks := v_ranks || (v_idx[k] % 13 + 1);
  end loop;

  -- Dealing order P1, B1, P2, B2.
  v_p_suits := array[v_suits[1], v_suits[3]]; v_p_ranks := array[v_ranks[1], v_ranks[3]];
  v_b_suits := array[v_suits[2], v_suits[4]]; v_b_ranks := array[v_ranks[2], v_ranks[4]];

  v_pt := (least(v_p_ranks[1], 10) % 10 + least(v_p_ranks[2], 10) % 10) % 10;
  v_bt := (least(v_b_ranks[1], 10) % 10 + least(v_b_ranks[2], 10) % 10) % 10;

  if v_pt < 8 and v_bt < 8 then
    if v_pt <= 5 then
      v_p3v := least(v_ranks[5], 10) % 10;
      v_p_suits := v_p_suits || v_suits[5]; v_p_ranks := v_p_ranks || v_ranks[5];
      v_pt := (v_pt + v_p3v) % 10;
      v_p3 := true;
    end if;

    if not v_p3 then
      if v_bt <= 5 then
        v_b_suits := v_b_suits || v_suits[5]; v_b_ranks := v_b_ranks || v_ranks[5];
        v_bt := (v_bt + least(v_ranks[5], 10) % 10) % 10;
      end if;
    elsif (v_bt <= 2)
       or (v_bt = 3 and v_p3v <> 8)
       or (v_bt = 4 and v_p3v between 2 and 7)
       or (v_bt = 5 and v_p3v between 4 and 7)
       or (v_bt = 6 and v_p3v in (6, 7)) then
      v_b_suits := v_b_suits || v_suits[6]; v_b_ranks := v_b_ranks || v_ranks[6];
      v_bt := (v_bt + least(v_ranks[6], 10) % 10) % 10;
    end if;
  end if;

  v_winner := case when v_pt > v_bt then 'player' when v_bt > v_pt then 'banker' else 'tie' end;

  v_payout := case
    when v_side = v_winner and v_side = 'player' then p_points * 2
    when v_side = v_winner and v_side = 'banker' then p_points + floor(p_points * 0.95)::bigint
    when v_side = v_winner and v_side = 'tie' then p_points * 9
    when v_winner = 'tie' and v_side in ('player', 'banker') then p_points
    else 0
  end;
  -- Classify by the bet, not the profit: at a 1-point stake a Banker win pays
  -- exactly the stake back (commission rounding) and is still a win.
  v_result := case
    when v_side = v_winner then 'win'
    when v_winner = 'tie' then 'push'
    else 'lose'
  end;
  v_won := v_side = v_winner or (v_winner = 'tie' and v_side in ('player', 'banker'));

  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'baccarat', p_idem, 'baccarat ' || v_result);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('suit', s, 'rank', r) order by ord), '[]'::jsonb)
    into v_player_hand
    from unnest(v_p_suits, v_p_ranks) with ordinality as u(s, r, ord);
  select coalesce(jsonb_agg(jsonb_build_object('suit', s, 'rank', r) order by ord), '[]'::jsonb)
    into v_banker_hand
    from unnest(v_b_suits, v_b_ranks) with ordinality as u(s, r, ord);

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'baccarat',
    'bet_side', v_side, 'winner', v_winner, 'result', v_result, 'won', v_won,
    'player_hand', v_player_hand, 'banker_hand', v_banker_hand,
    'player_total', v_pt, 'banker_total', v_bt,
    'stake_value', p_points, 'payout_points', v_payout,
    'profit_points', v_payout - p_points
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'baccarat', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;
