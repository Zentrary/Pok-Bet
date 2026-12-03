-- Casino pack, part 6: Bingo 75 (up to four cards, 40-ball draw).
--
-- The browser buys card intentions only. The server generates standard 75-ball
-- cards and the draw sequence, finds each card's first completed line and pays
-- the published speed table. All randomness, card generation and settlement are
-- server-side; the client only animates the returned draw.

alter table public.tcg_arcade_rounds drop constraint if exists tcg_arcade_rounds_game_check;
alter table public.tcg_arcade_rounds add constraint tcg_arcade_rounds_game_check
  check (game in ('hilo','tower','blackjack','chicken','pokdeng','videopoker','bingo'));

insert into public.tcg_settings (key, value) values
  ('bingo_enabled', 'true'::jsonb),
  ('bingo_max_stake', to_jsonb(100000))
on conflict (key) do nothing;

/** One standard 75-ball card as 25 row-major cells; centre is free (0). */
create or replace function public.tcg_bingo_card()
returns integer[] language plpgsql volatile set search_path = public, pg_temp as $function$
declare
  v_cols integer[] := '{}'::integer[];
  v_pick integer[];
  v_card integer[] := '{}'::integer[];
  r integer; c integer;
begin
  for c in 0..4 loop
    select array_agg(n) into v_pick
      from (select n from generate_series(c * 15 + 1, c * 15 + 15) as n
            order by public.tcg_rand_int(100000000)) s;
    v_cols := v_cols || v_pick[1:5];
  end loop;
  for r in 0..4 loop
    for c in 0..4 loop
      if r = 2 and c = 2 then
        v_card := v_card || 0;
      else
        v_card := v_card || v_cols[c * 5 + r + 1];
      end if;
    end loop;
  end loop;
  return v_card;
end $function$;

/** Ball count when the first row/column/diagonal completes; 0 if none in the draws. */
create or replace function public.tcg_bingo_first_line(p_card integer[], p_draws integer[])
returns integer language plpgsql immutable set search_path = public, pg_temp as $function$
declare
  v_pos integer[] := array_fill(999, array[76]);
  v_line integer[];
  v_best integer := 999;
  v_complete integer;
  v_at integer;
  i integer;
begin
  for i in 1..cardinality(p_draws) loop
    v_pos[p_draws[i]] := i;
  end loop;
  for v_line in
    select cells from (values
      (array[0,1,2,3,4]), (array[5,6,7,8,9]), (array[10,11,12,13,14]),
      (array[15,16,17,18,19]), (array[20,21,22,23,24]),
      (array[0,5,10,15,20]), (array[1,6,11,16,21]), (array[2,7,12,17,22]),
      (array[3,8,13,18,23]), (array[4,9,14,19,24]),
      (array[0,6,12,18,24]), (array[4,8,12,16,20])
    ) as lines(cells)
  loop
    v_complete := 0;
    foreach i in array v_line loop
      if p_card[i + 1] = 0 then continue; end if;
      v_at := v_pos[p_card[i + 1]];
      if v_at >= 999 then v_complete := 999; exit; end if;
      if v_at > v_complete then v_complete := v_at; end if;
    end loop;
    if v_complete < v_best then v_best := v_complete; end if;
  end loop;
  if v_best >= 999 then return 0; end if;
  return v_best;
end $function$;

create or replace function public.tcg_bingo_play(
  p_cards integer,
  p_stake_per_card bigint,
  p_idem text,
  p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid;
  v_cfg jsonb;
  v_min bigint;
  v_max_stake bigint;
  v_cached jsonb;
  v_total_stake bigint;
  v_draws integer[];
  v_card integer[];
  v_cards jsonb := '[]'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_line integer;
  v_mult_num integer;
  v_mult_den integer;
  v_card_payout bigint;
  v_payout bigint := 0;
  v_best integer := 0;
  v_detail jsonb;
  i integer;
begin
  v_uid := public.tcg_game_guard('bingo', 'bingo_enabled');
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  if p_cards is null or p_cards < 1 or p_cards > 4 then
    raise exception 'INVALID_CARDS' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':bingo:' || p_idem, 0));

  select detail into v_cached from public.tcg_game_rounds
    where user_id = v_uid and game = 'bingo' and idempotency_key = p_idem;
  if found then
    return v_cached || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := greatest(2, (v_cfg->>'min_points')::bigint);
  v_max_stake := least(100000, greatest(2, public.tcg_setting_num('bingo_max_stake', 100000)))::bigint;
  if coalesce(p_stake_per_card, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_stake_per_card > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;
  if p_stake_per_card % 2 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;

  v_total_stake := p_stake_per_card * p_cards;
  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_total_stake, 'bingo', p_idem);

  select array_agg(n) into v_draws
    from (select n from generate_series(1, 75) as n order by public.tcg_rand_int(100000000)) s;
  v_draws := v_draws[1:40];

  for i in 1..p_cards loop
    v_card := public.tcg_bingo_card();
    v_line := public.tcg_bingo_first_line(v_card, v_draws);
    if v_line between 1 and 20 then v_mult_num := 17; v_mult_den := 1;
    elsif v_line between 21 and 25 then v_mult_num := 5; v_mult_den := 1;
    elsif v_line between 26 and 30 then v_mult_num := 2; v_mult_den := 1;
    elsif v_line between 31 and 35 then v_mult_num := 1; v_mult_den := 1;
    elsif v_line between 36 and 40 then v_mult_num := 1; v_mult_den := 2;
    else v_mult_num := 0; v_mult_den := 1;
    end if;
    v_card_payout := (p_stake_per_card * v_mult_num) / v_mult_den;
    v_payout := v_payout + v_card_payout;
    if v_line > 0 and (v_best = 0 or v_line < v_best) then v_best := v_line; end if;
    v_cards := v_cards || to_jsonb(v_card);
    v_results := v_results || jsonb_build_object(
      'card', to_jsonb(v_card), 'line_ball', v_line,
      'multiplier_num', v_mult_num, 'multiplier_den', v_mult_den,
      'payout', v_card_payout);
  end loop;

  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'bingo', p_idem,
      'bingo ' || p_cards || ' cards, best line ' || coalesce(nullif(v_best, 0), 0));
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'bingo', 'won', v_payout > v_total_stake,
    'stake_value', v_total_stake, 'stake_per_card', p_stake_per_card,
    'card_count', p_cards, 'draws', to_jsonb(v_draws),
    'cards', v_results, 'best_line', v_best,
    'payout_points', v_payout, 'multiplier', case when v_total_stake > 0 then round(v_payout::numeric / v_total_stake, 4) else 0 end);

  perform public.tcg_arcade_record(v_uid, 'bingo', p_idem, v_total_stake, v_payout, v_detail);

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

revoke all on function public.tcg_bingo_card() from public, anon, authenticated;
revoke all on function public.tcg_bingo_first_line(integer[], integer[]) from public, anon, authenticated;
revoke all on function public.tcg_bingo_play(integer, bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.tcg_bingo_play(integer, bigint, text, boolean) to authenticated;