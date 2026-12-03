-- Fruit Reels — a compact 3×3, five-line classic slot.
--
-- Legal sources:
--   * JohannesL2/slot-game (MIT) — https://github.com/JohannesL2/slot-game
--   * "Pixel art slot machine" by Vircon32 (Carra), CC-BY 4.0
--     https://opengameart.org/content/pixel-art-slot-machine
--
-- The upstream browser game is NOT embedded and its client RNG is not used. Outcomes are
-- resolved here in Postgres with the same wallet helpers as every other PokBet game:
--   tcg_game_guard       → auth, age, enabled switch, daily limit
--   tcg_stake_take       → atomic point debit + ledger row
--   tcg_payout_points    → atomic point credit + ledger row
-- One paid spin = one idempotency key = one settled tcg_game_rounds row. A retry with the
-- same key returns the stored result and never charges or pays twice.
--
-- Maths: independent weighted cells, 5 fixed lines, BAR is wild, cherries pay 1/2/3 from
-- the left, every other symbol pays 3 of a kind from the left. Exact expected return of
-- the weights and pays below is 96.07399% per line before any bankroll/session effects.

insert into public.tcg_settings (key, value) values
  ('fruit_reels_enabled', 'true'::jsonb),
  ('fruit_reels_max_stake', to_jsonb(2500))
on conflict (key) do nothing;

-- The shared rounds table is a closed list of game keys.
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array['tradeup','casebreak','crash','exchange','mines','plinko','limbo',
                            'dice','wheel','keno','coinflip','hilo','tower','blackjack',
                            'chicken','baccarat','lootbox','slot','fruit-reels']));

-- Private maths: weights and pays live together so the public paytable cannot leak the
-- reel distribution. RLS has no policies; only security-definer functions can read it.
create table if not exists public.tcg_fruit_reels (
  symbol text primary key,
  weight integer not null check (weight > 0),
  pay1 numeric not null default 0 check (pay1 >= 0),
  pay2 numeric not null default 0 check (pay2 >= 0),
  pay3 numeric not null default 0 check (pay3 >= 0)
);

alter table public.tcg_fruit_reels enable row level security;
revoke all on public.tcg_fruit_reels from public, anon, authenticated;

insert into public.tcg_fruit_reels (symbol, weight, pay1, pay2, pay3) values
  ('orange',     18, 0, 0,  9),
  ('pear',       17, 0, 0, 12),
  ('watermelon', 15, 0, 0, 14),
  ('bar',         2, 0, 0, 100),
  ('coconut',    13, 0, 0, 19),
  ('seven',       8, 0, 0, 48),
  ('bell',       11, 0, 0, 24),
  ('cherry',     15, 2, 7, 28)
on conflict (symbol) do update
  set weight = excluded.weight,
      pay1 = excluded.pay1,
      pay2 = excluded.pay2,
      pay3 = excluded.pay3;

/** Cryptographically seeded weighted cell. Each reel is independent. */
create or replace function public.tcg_fruit_draw_symbol()
returns text language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_total integer;
  v_pick integer;
  v_acc integer := 0;
  rec record;
begin
  select coalesce(sum(weight), 0) into v_total from public.tcg_fruit_reels;
  if v_total <= 0 then raise exception 'FRUIT_REELS_EMPTY'; end if;
  v_pick := public.tcg_rand_int(v_total);
  for rec in select symbol, weight from public.tcg_fruit_reels order by symbol loop
    v_acc := v_acc + rec.weight;
    if v_pick <= v_acc then return rec.symbol; end if;
  end loop;
  return 'orange';
end $function$;

/** Nine cells in reel-major order: reel 1 rows 1..3, then reels 2 and 3. */
create or replace function public.tcg_fruit_draw_grid()
returns text[] language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_grid text[] := '{}';
  v_reel integer;
  v_row integer;
begin
  for v_reel in 0..2 loop
    for v_row in 0..2 loop
      v_grid := v_grid || public.tcg_fruit_draw_symbol();
    end loop;
  end loop;
  return v_grid;
end $function$;

/**
 * Evaluate the paid prefix of each active line. A line pays left→right only.
 * BAR is wild; three BARs pay the top prize, otherwise leading BARs complete the first
 * non-BAR symbol. Cherries pay for 1, 2 or 3; all other symbols need 3.
 */
create or replace function public.tcg_fruit_eval(
  p_grid text[], p_coin integer, p_lines integer
) returns jsonb language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_patterns text[] := array['111','000','222','012','210'];
  v_syms text[];
  v_base text;
  v_count integer;
  v_i integer;
  v_reel integer;
  v_row integer;
  v_pay record;
  v_multi numeric;
  v_linewin integer;
  v_total integer := 0;
  v_hits jsonb := '[]'::jsonb;
begin
  if p_grid is null or cardinality(p_grid) <> 9 then
    raise exception 'INVALID_GRID';
  end if;
  if p_lines < 1 or p_lines > 5 then raise exception 'INVALID_LINES'; end if;

  for v_i in 1..p_lines loop
    v_syms := '{}';
    for v_reel in 0..2 loop
      v_row := substr(v_patterns[v_i], v_reel + 1, 1)::integer;
      v_syms := v_syms || p_grid[v_reel * 3 + v_row + 1];
    end loop;

    if v_syms[1] = 'bar' and v_syms[2] = 'bar' and v_syms[3] = 'bar' then
      v_base := 'bar';
      v_count := 3;
    else
      v_base := null;
      v_count := 0;
      for v_reel in 1..3 loop
        if v_base is null and v_syms[v_reel] <> 'bar' then
          v_base := v_syms[v_reel];
        end if;
        if v_base is null then
          v_count := v_count + 1; -- leading wild
        elsif v_syms[v_reel] = v_base or v_syms[v_reel] = 'bar' then
          v_count := v_count + 1;
        else
          exit;
        end if;
      end loop;
    end if;

    if v_base is not null then
      select pay1, pay2, pay3 into v_pay from public.tcg_fruit_reels where symbol = v_base;
      if found then
        v_multi := case
          when v_base = 'cherry' then case v_count when 1 then v_pay.pay1 when 2 then v_pay.pay2 else v_pay.pay3 end
          when v_count = 3 then v_pay.pay3
          else 0
        end;
        v_linewin := round(v_multi * p_coin)::integer;
        if v_linewin > 0 then
          v_total := v_total + v_linewin;
          v_hits := v_hits || jsonb_build_object(
            'line', v_i, 'symbol', v_base, 'count', v_count, 'win', v_linewin);
        end if;
      end if;
    end if;
  end loop;

  return jsonb_build_object('total_win', v_total, 'hits', v_hits);
end $function$;

create or replace function public.tcg_fruit_reels_spin(
  p_coin integer, p_lines integer, p_idem text
) returns jsonb language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid;
  v_cost integer;
  v_grid text[];
  v_eval jsonb;
  v_win integer;
  v_recent integer;
  v_detail jsonb;
  v_max_stake integer;
begin
  v_uid := public.tcg_game_guard('fruit-reels', 'fruit_reels_enabled');

  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_coin is null or p_coin not in (10, 25, 50, 100, 250, 500) then
    raise exception 'INVALID_COIN' using errcode = '22023';
  end if;
  if p_lines is null or p_lines < 1 or p_lines > 5 then
    raise exception 'INVALID_LINES' using errcode = '22023';
  end if;

  v_max_stake := least(100000, greatest(10, public.tcg_setting_num('fruit_reels_max_stake', 2500)))::integer;
  v_cost := p_coin * p_lines;
  if v_cost > v_max_stake then
    raise exception 'STAKE_ABOVE_MAX' using errcode = '22023';
  end if;

  -- Serialize retries of one spin before checking/writing the round.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':fruit-reels:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
   where user_id = v_uid and game = 'fruit-reels' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object(
      'replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  select count(*) into v_recent from public.tcg_game_rounds
   where user_id = v_uid and game = 'fruit-reels' and created_at > now() - interval '60 seconds';
  if v_recent >= 30 then raise exception 'RATE_LIMITED' using errcode = '54000'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_cost, 'fruit-reels', p_idem);

  v_grid := public.tcg_fruit_draw_grid();
  v_eval := public.tcg_fruit_eval(v_grid, p_coin, p_lines);
  v_win := (v_eval->>'total_win')::integer;
  if v_win > 0 then
    perform public.tcg_payout_points(v_uid, v_win, 'fruit-reels', p_idem, 'Fruit Reels win');
  end if;

  v_detail := jsonb_build_object(
    'ok', true,
    'game', 'fruit-reels',
    'coin', p_coin,
    'lines', p_lines,
    'cost', v_cost,
    'grid', to_jsonb(v_grid),
    'hits', v_eval->'hits',
    'total_win', v_win,
    'won', v_win >= v_cost
  );

  insert into public.tcg_game_rounds
    (user_id, game, idempotency_key, stake_value, points_in, cards_in,
     payout_points, payout_value, won, detail)
  values
    (v_uid, 'fruit-reels', p_idem, v_cost, v_cost, 0,
     v_win, v_win, v_win >= v_cost, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

/** Public rules only. Weights never leave the private table. */
create or replace function public.tcg_fruit_reels_public_info()
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled', public.tcg_game_enabled('fruit_reels_enabled'),
    'rtp', 96.07,
    'max_lines', 5,
    'coins', jsonb_build_array(10, 25, 50, 100, 250, 500),
    'max_stake', least(100000, greatest(10, public.tcg_setting_num('fruit_reels_max_stake', 2500)))::integer,
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'symbol', symbol, 'pay1', pay1, 'pay2', pay2, 'pay3', pay3) order by pay3 desc), '[]'::jsonb)
      from public.tcg_fruit_reels
    )
  );
$function$;

revoke all on function public.tcg_fruit_draw_symbol() from public, anon, authenticated;
revoke all on function public.tcg_fruit_draw_grid() from public, anon, authenticated;
revoke all on function public.tcg_fruit_eval(text[], integer, integer) from public, anon, authenticated;
revoke all on function public.tcg_fruit_reels_spin(integer, integer, text) from public, anon;
grant execute on function public.tcg_fruit_reels_spin(integer, integer, text) to authenticated;
grant execute on function public.tcg_fruit_reels_public_info() to anon, authenticated;
grant execute on function public.tcg_fruit_draw_symbol() to service_role;
grant execute on function public.tcg_fruit_draw_grid() to service_role;
grant execute on function public.tcg_fruit_eval(text[], integer, integer) to service_role;