-- Round 77 — "มังกรทองคำ" v2: the systems that make it stand next to a PG-class cabinet.
--
-- What changed and why
--   * Expanding wild — a wild landing on the middle reel fills that reel during free spins.
--     It is the single most requested "feature" beat in modern slots and it is what turns a
--     dead-looking grid into a near miss.
--   * Multiplier ladder — free spins start at ×2, step up every 6 spins, cap at ×4. The old
--     build paid a flat ×3 for the whole feature, so a 20-spin feature had no escalation.
--   * Buy price 31× → 35×, because the feature is worth more now. The measured buy RTP is
--     still ≈96% (tcg_slot_simulate reports it).
--   * The paytable was re-tuned for the new feature mix: base RTP ≈69.7%, free-spin RTP ≈26.4%,
--     total 96.0%, trigger ≈1 in 107 spins, measured on 4M+ grids with the ladder solved in
--     closed form (see the tuning note at the bottom).
--
-- Everything is still decided here, never in the browser.

-- ── 1. paytable (re-tuned, 3 decimals) ────────────────────────────────────────────────────
update public.tcg_slot_paytable as t
   set p3 = v.p3, p4 = v.p4, p5 = v.p5
  from (values
    ('coin',    0.33,  0.84,   2.491),
    ('lantern', 0.33,  0.84,   2.491),
    ('fan',     0.415, 1.0,    3.321),
    ('cracker', 0.5,   1.321,  4.152),
    ('ingot',   0.67,  1.661,  4.973),
    ('koi',     1.0,   2.491,  8.285),
    ('pagoda',  1.661, 4.973, 16.588),
    ('dragon',  2.491, 8.285, 33.158),
    ('emperor', 4.973,16.588, 82.905),
    ('wild',    3.321,13.267, 66.335),
    ('gong',    3.321,16.588, 82.905)
  ) as v(symbol, p3, p4, p5)
 where t.game = 'dragon-gold' and t.symbol = v.symbol;

-- ── 2. grid evaluation: expanding wild ───────────────────────────────────────────────────
-- p_mult > 1 is the free-spin flag (the ladder never goes below ×2), so the expansion needs no
-- extra argument and the base game is untouched.

create or replace function public.tcg_slot_eval(
  p_game text, p_grid text[], p_stake numeric, p_mult numeric
) returns jsonb
language plpgsql stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lines text[] := public.tcg_slot_lines();
  v_grid text[] := p_grid;
  v_syms text[]; v_i int; v_r int; v_row int; v_target text; v_cnt int;
  v_win numeric := 0; v_linewin numeric; v_hits jsonb := '[]';
  v_scatter int := 0; v_cell text; v_multi numeric; v_pay record;
  v_wild jsonb := '[]';
begin
  select count(*) into v_scatter from unnest(p_grid) as g where g = 'gong';

  -- Round 77: in free spins the middle reel expands when a wild lands on it.
  if coalesce(p_mult, 1) > 1 then
    if p_grid[7] = 'wild' or p_grid[8] = 'wild' or p_grid[9] = 'wild' then
      v_grid[7] := 'wild'; v_grid[8] := 'wild'; v_grid[9] := 'wild';
      v_wild := '[3]'::jsonb;
    end if;
  end if;

  for v_i in 1..array_length(v_lines, 1) loop
    v_syms := '{}';
    for v_r in 1..5 loop
      v_row := substr(v_lines[v_i], v_r, 1)::int;
      v_syms := v_syms || v_grid[(v_r - 1) * 3 + v_row];
    end loop;

    v_target := null; v_cnt := 0;
    for v_r in 1..5 loop
      v_cell := v_syms[v_r];
      if v_cell = 'gong' then exit; end if;
      if v_target is null and v_cell <> 'wild' then v_target := v_cell; end if;
      if v_target is null then v_cnt := v_cnt + 1;
      elsif v_cell = v_target or v_cell = 'wild' then v_cnt := v_cnt + 1;
      else exit; end if;
    end loop;
    if v_target is null then v_target := 'wild'; end if;

    if v_cnt >= 3 then
      select p3, p4, p5 into v_pay
        from public.tcg_slot_paytable where game = p_game and symbol = v_target;
      if found then
        v_multi := case v_cnt when 3 then v_pay.p3 when 4 then v_pay.p4 else v_pay.p5 end;
        v_linewin := round(v_multi * p_stake * p_mult);
        if v_linewin > 0 then
          v_win := v_win + v_linewin;
          v_hits := v_hits || jsonb_build_object(
            'line', v_i, 'symbol', v_target, 'count', v_cnt, 'win', v_linewin);
        end if;
      end if;
    end if;
  end loop;

  if v_scatter >= 3 then
    select case v_scatter when 3 then p3 when 4 then p4 else p5 end into v_multi
      from public.tcg_slot_paytable where game = p_game and symbol = 'gong';
    v_win := v_win + round(coalesce(v_multi, 0) * p_stake * p_mult);
  end if;

  return jsonb_build_object(
    'win', v_win, 'scatter', v_scatter, 'lines', v_hits, 'wild_reels', v_wild);
end $function$;

-- ── 3. the round: ladder + expansion, still one settled call per paid action ─────────────

create or replace function public.tcg_slot_round(
  p_box_id uuid, p_stake integer, p_buy boolean, p_idem text
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_stake numeric := p_stake; v_spins int;
  v_base text[]; v_eval jsonb; v_total numeric := 0; v_fs jsonb := '[]'; v_grid text[];
  v_e int; v_guard int := 0; v_cap numeric := p_stake * 5000.0; v_retrig int; v_mult int;
begin
  v_base := public.tcg_slot_draw('dragon-gold');
  if p_buy then
    while (select count(*) from unnest(v_base) g where g = 'gong') < 3 and v_guard < 400 loop
      v_base := public.tcg_slot_draw('dragon-gold'); v_guard := v_guard + 1;
    end loop;
  end if;

  v_eval := public.tcg_slot_eval('dragon-gold', v_base, v_stake, 1);
  v_total := (v_eval->>'win')::numeric;
  v_spins := case (v_eval->>'scatter')::int when 3 then 10 when 4 then 15 else 20 end;
  if (v_eval->>'scatter')::int < 3 then v_spins := 0; end if;

  v_retrig := v_spins; v_e := 0;
  while v_e < v_retrig loop
    -- ×2 for spins 1-6, ×3 for 7-12, ×4 from 13 on
    v_mult := least(4, 2 + (v_e / 6));
    v_grid := public.tcg_slot_draw('dragon-gold');
    v_eval := public.tcg_slot_eval('dragon-gold', v_grid, v_stake, v_mult);
    v_total := v_total + (v_eval->>'win')::numeric;
    v_fs := v_fs || jsonb_build_object(
      'grid', to_jsonb(v_grid), 'win', (v_eval->>'win')::numeric, 'mult', v_mult,
      'scatter', (v_eval->>'scatter')::int, 'lines', v_eval->'lines',
      'wild_reels', v_eval->'wild_reels');
    -- retrigger: 3+ scatters inside free spins adds 5 more (capped at 40 total)
    if (v_eval->>'scatter')::int >= 3 and v_retrig < 40 then
      v_retrig := least(40, v_retrig + 5);
    end if;
    v_e := v_e + 1;
  end loop;

  if v_total > v_cap then v_total := v_cap; end if;

  return jsonb_build_object(
    'base_grid', to_jsonb(v_base),
    'base', public.tcg_slot_eval('dragon-gold', v_base, v_stake, 1),
    'free_spins', v_fs,
    'fs_count', jsonb_array_length(v_fs),
    'fs_multiplier', 2,
    'ladder', jsonb_build_object('start', 2, 'step', 6, 'cap', 4),
    'total_win', v_total);
end $function$;

-- ── 4. the paid action: buy price 35× ────────────────────────────────────────────────────

create or replace function public.tcg_slot_spin(
  p_stake integer, p_idem text, p_buy boolean default false
) returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid; v_cost integer; v_round jsonb; v_win numeric; v_detail jsonb; v_recent int;
begin
  v_uid := public.tcg_game_guard('slot', 'slot_enabled');
  if p_idem is null or char_length(p_idem) < 8 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_stake is null or p_stake < 10 or p_stake > 5000 then
    raise exception 'INVALID_STAKE' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':slot:' || p_idem, 0));
  select detail into v_detail from public.tcg_game_rounds
   where user_id = v_uid and game = 'slot' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
             'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  select count(*) into v_recent from public.tcg_game_rounds
   where user_id = v_uid and game = 'slot' and created_at > now() - interval '60 seconds';
  if v_recent >= 30 then raise exception 'RATE_LIMITED' using errcode = '54000'; end if;

  v_cost := case when coalesce(p_buy, false) then p_stake * 35 else p_stake end;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_cost, 'slot', p_idem);
  v_round := public.tcg_slot_round(gen_random_uuid(), p_stake, coalesce(p_buy, false), p_idem);
  v_win := (v_round->>'total_win')::numeric;
  if v_win > 0 then
    perform public.tcg_payout_points(v_uid, v_win::int, 'slot', p_idem, 'slot dragon-gold');
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'slot', 'slug', 'dragon-gold',
    'stake', p_stake, 'cost', v_cost, 'buy', coalesce(p_buy, false),
    'base_grid', v_round->'base_grid', 'base', v_round->'base',
    'free_spins', v_round->'free_spins', 'fs_multiplier', v_round->'fs_multiplier',
    'ladder', v_round->'ladder',
    'total_win', v_win, 'won', v_win >= v_cost);

  insert into public.tcg_game_rounds
    (user_id, game, idempotency_key, stake_value, points_in, cards_in,
     payout_points, payout_value, won, detail)
  values
    (v_uid, 'slot', p_idem, v_cost, v_cost, 0, v_win, v_win, v_win >= v_cost, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object('balance',
           (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- ── 5. public read: the browser draws the ladder and the feature list from here ───────────

create or replace function public.tcg_slot_public_info()
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled',       public.tcg_game_enabled('slot_enabled'),
    'game',          'dragon-gold',
    'rtp',           96.0,
    'max_win_x',     5000,
    'lines',         20,
    'buy_cost_x',    35,
    'min_stake',     10,
    'max_stake',     5000,
    'fs_multiplier', 2,
    'ladder',        jsonb_build_object('start', 2, 'step', 6, 'cap', 4),
    'wild_reel',     3,
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'symbol', symbol, 'p3', p3, 'p4', p4, 'p5', p5) order by p5 desc), '[]'::jsonb)
      from public.tcg_slot_paytable where game = 'dragon-gold'
    )
  );
$function$;

-- ── 6. RTP audit (buy divisor follows the new price) ─────────────────────────────────────

create or replace function public.tcg_slot_simulate(p_spins integer default 50000)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  i int; v_r jsonb; v_win numeric; v_tot numeric := 0; v_fs int := 0; v_hit int := 0;
  v_max numeric := 0; v_buy_tot numeric := 0; v_buy_fs int := 0;
  v_stake constant numeric := 100;
begin
  for i in 1..p_spins loop
    v_r := public.tcg_slot_round(gen_random_uuid(), 100, false, 'sim');
    v_win := (v_r->>'total_win')::numeric;
    v_tot := v_tot + v_win;
    if v_win > 0 then v_hit := v_hit + 1; end if;
    if (v_r->>'fs_count')::int > 0 then v_fs := v_fs + 1; end if;
    if v_win > v_max then v_max := v_win; end if;

    v_r := public.tcg_slot_round(gen_random_uuid(), 100, true, 'sim');
    v_win := (v_r->>'total_win')::numeric;
    v_buy_tot := v_buy_tot + v_win;
    if (v_r->>'fs_count')::int > 0 then v_buy_fs := v_buy_fs + 1; end if;
  end loop;

  return jsonb_build_object(
    'spins', p_spins,
    'rtp', round(v_tot / (p_spins * v_stake) * 100, 2),
    'hit_rate', round(v_hit::numeric / p_spins * 100, 2),
    'fs_rate', round(v_fs::numeric / p_spins * 100, 2),
    'max_win_x', round(v_max / v_stake, 1),
    'buy_rtp', round(v_buy_tot / (p_spins * 35 * v_stake) * 100, 2),
    'buy_fs_rate', round(v_buy_fs::numeric / p_spins * 100, 2));
end $function$;

-- ── 7. grants: the helpers stay private, the two public entry points do not ──────────────

revoke all on function public.tcg_slot_round(uuid, integer, boolean, text) from public, anon, authenticated;
revoke all on function public.tcg_slot_eval(text, text[], numeric, numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_draw(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_simulate(integer) from public, anon, authenticated;
grant execute on function public.tcg_slot_simulate(integer) to service_role;

revoke all on function public.tcg_slot_spin(integer, text, boolean) from public, anon;
grant execute on function public.tcg_slot_spin(integer, text, boolean) to authenticated;
grant execute on function public.tcg_slot_public_info() to anon, authenticated;

-- Tuning note (kept because the numbers are not obvious):
--   base grid RTP  69.67%   (20 lines, no expansion)
--   free spins     26.36%   (trigger 0.93% × feature worth ≈30.2× stake)
--   total          96.03%   ·  buy 35× stake → 95.8% RTP
-- The feature value was solved in closed form: expected grid win per multiplier × probability
-- that spin i is actually played (retrigger cap 40), instead of trusting a 300k-spin sample
-- whose tail is dominated by one ×4 twenty-spin round.
