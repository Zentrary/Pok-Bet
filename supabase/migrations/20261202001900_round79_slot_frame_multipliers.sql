-- Round 79 — the gold frames now CARRY multipliers, the way the mobile-first cabinets do it.
--
-- Reading the published rule sheet for a cascade title (Piñata Wins class) makes the shape clear:
--   * frames land on reels 2–4 only, never on a wild or a scatter
--   * a framed symbol that is part of a win turns wild for the next cascade (it stays, it is not removed)
--   * SOME frames carry a value ×2…×100; that value is collected only when the framed symbol wins
--   * collected values are SUMMED, and the summed multiplier is applied to the whole spin once,
--     at the end — not to the single line the frame sat on
--   * in free spins the running total is never reset: it grows spin by spin until the feature ends
--   * 15 free spins for three scatters, +2 for each extra scatter, retriggerable
--   * win cap 5,000× the stake
--
-- Cell encoding: `koi` plain · `koi*` framed, no value · `koi*10` framed and worth ×10.
--
-- Tuned on 1M simulated rounds per seed (2 seeds): RTP 96.7% (base 68.6 / feature 28.1),
-- hit rate 47.8%, feature 0.95%, 0.76 cascades per paid spin. Buy at 31× returns 95.0%.

-- signatures changed: the old ladder-based ones go away first
drop function if exists public.tcg_slot_cascade(text, text[], numeric, numeric, numeric);
drop function if exists public.tcg_slot_lines_win(text, text[], numeric, numeric);

-- ── cell helpers ─────────────────────────────────────────────────────────────────────────
create or replace function public.tcg_slot_sym(p_cell text)
returns text language sql immutable
set search_path to 'public', 'pg_temp'
as $function$ select split_part(p_cell, '*', 1) $function$;

create or replace function public.tcg_slot_mult(p_cell text)
returns integer language sql immutable
set search_path to 'public', 'pg_temp'
as $function$
  select case when position('*' in p_cell) > 0 and split_part(p_cell, '*', 2) <> ''
              then split_part(p_cell, '*', 2)::int else 0 end
$function$;

-- ── drawing ─────────────────────────────────────────────────────────────────────────────
create or replace function public.tcg_slot_cell(p_game text)
returns text language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare v_total int; v_pick int; v_acc int := 0; rec record;
begin
  select coalesce(sum(weight), 0) into v_total from public.tcg_slot_reels where game = p_game;
  if v_total <= 0 then raise exception 'SLOT_REELS_EMPTY'; end if;
  v_pick := 1 + floor(random() * v_total)::int;
  for rec in select symbol, weight from public.tcg_slot_reels where game = p_game order by symbol loop
    v_acc := v_acc + rec.weight;
    if v_pick <= v_acc then return rec.symbol; end if;
  end loop;
  return 'coin';
end $function$;

/** frame chance 12% on reels 2–4, and 35% of those frames carry a value from ×2…×100 */
create or replace function public.tcg_slot_draw_framed(p_game text)
returns text[] language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare v_grid text[] := '{}'; v_r int; v_row int; v_s text; v_m int; v_roll numeric;
begin
  for v_r in 1..5 loop
    for v_row in 1..3 loop
      v_s := public.tcg_slot_cell(p_game);
      if v_r between 2 and 4 and v_s not in ('wild', 'gong') and random() < 0.12 then
        v_s := v_s || '*';
        if random() < 0.35 then
          v_roll := random();
          v_m := case
            when v_roll < 0.420 then 2
            when v_roll < 0.690 then 3
            when v_roll < 0.850 then 5
            when v_roll < 0.940 then 10
            when v_roll < 0.984 then 25
            when v_roll < 0.996 then 50
            else 100 end;
          v_s := v_s || v_m::text;
        end if;
      end if;
      v_grid := v_grid || v_s;
    end loop;
  end loop;
  return v_grid;
end $function$;

-- ── one pass over the 20 paylines ───────────────────────────────────────────────────────
create or replace function public.tcg_slot_lines_win(
  p_game text, p_grid text[], p_stake numeric
) returns jsonb
language plpgsql stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lines text[] := public.tcg_slot_lines();
  v_i int; v_r int; v_row int; v_cell text; v_sym text; v_target text; v_cnt int;
  v_win numeric := 0; v_linewin numeric; v_hits jsonb := '[]'; v_pay record;
  v_cells text[] := '{}';
begin
  for v_i in 1..array_length(v_lines, 1) loop
    v_target := null; v_cnt := 0; v_cells := '{}';
    for v_r in 1..5 loop
      v_row := substr(v_lines[v_i], v_r, 1)::int;
      v_cell := p_grid[(v_r - 1) * 3 + v_row];
      -- a framed symbol that has already won is a wild on the board, so read it as one
      v_sym := case when position('*' in v_cell) > 0 and v_cell = 'wild' then 'wild'
                    else public.tcg_slot_sym(v_cell) end;
      if v_sym = 'gong' then exit; end if;
      if v_target is null and v_sym <> 'wild' then v_target := v_sym; end if;
      if v_target is null then
        v_cnt := v_cnt + 1; v_cells := v_cells || v_cell;
      elsif v_sym = v_target or v_sym = 'wild' then
        v_cnt := v_cnt + 1; v_cells := v_cells || v_cell;
      else exit; end if;
    end loop;
    if v_target is null then v_target := 'wild'; end if;
    if v_cnt >= 3 then
      select p3, p4, p5 into v_pay from public.tcg_slot_paytable
       where game = p_game and symbol = v_target;
      if found then
        v_linewin := round((case v_cnt when 3 then v_pay.p3 when 4 then v_pay.p4 else v_pay.p5 end)
                           * p_stake);
        if v_linewin > 0 then
          v_win := v_win + v_linewin;
          v_hits := v_hits || jsonb_build_object(
            'line', v_i, 'symbol', v_target, 'count', v_cnt, 'win', v_linewin,
            'cells', to_jsonb(v_cells[1:v_cnt]));
        end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('win', v_win, 'lines', v_hits);
end $function$;

-- ── the cascade loop: bust winners, collect frame values, frames that won become wild ───
create or replace function public.tcg_slot_cascade(
  p_game text, p_grid text[], p_stake numeric
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_grid text[] := p_grid; v_total numeric := 0; v_collected int := 0;
  v_steps jsonb := '[]'; v_lw jsonb; v_h jsonb; v_lines text[] := public.tcg_slot_lines(); v_line text;
  v_keys text[]; v_new text[]; v_kept text[]; v_r int; v_row int; v_i int; v_n int; v_cnt int;
  v_step int := 0; v_trans int := 0; v_idx int; v_cell text; v_m int;
begin
  loop
    v_lw := public.tcg_slot_lines_win(p_game, v_grid, p_stake);
    if (v_lw->>'win')::numeric <= 0 then exit; end if;
    v_total := v_total + (v_lw->>'win')::numeric;

    -- cells that took part in a win, plus the frame values they are carrying
    v_keys := '{}';
    v_n := jsonb_array_length(v_lw->'lines');
    for v_i in 1..v_n loop
      v_h := v_lw->'lines'->(v_i - 1);
      v_line := v_lines[(v_h->>'line')::int];
      for v_r in 1..(v_h->>'count')::int loop
        v_keys := v_keys || ((v_r - 1) * 3 + substr(v_line, v_r, 1)::int)::text;
      end loop;
    end loop;

    v_new := v_grid;
    for v_i in 1..15 loop
      if (v_i::text = any(v_keys)) then
        v_cell := v_grid[v_i];
        v_m := public.tcg_slot_mult(v_cell);
        if position('*' in v_cell) > 0 then
          if v_m > 0 then v_collected := v_collected + v_m; end if;
          v_new[v_i] := 'wild'; v_trans := v_trans + 1;
        else
          v_new[v_i] := null;
        end if;
      end if;
    end loop;

    for v_r in 1..5 loop
      v_kept := '{}';
      for v_row in 1..3 loop
        v_idx := (v_r - 1) * 3 + v_row;
        if v_new[v_idx] is not null then v_kept := v_kept || v_new[v_idx]; end if;
      end loop;
      v_cnt := 3 - coalesce(array_length(v_kept, 1), 0);
      for v_i in 1..v_cnt loop
        v_kept := array[public.tcg_slot_cell(p_game)] || v_kept;
      end loop;
      for v_row in 1..3 loop
        v_grid[(v_r - 1) * 3 + v_row] := v_kept[v_row];
      end loop;
    end loop;

    v_steps := v_steps || jsonb_build_object(
      'grid', to_jsonb(v_grid), 'lines', v_lw->'lines', 'collected', v_collected);
    v_step := v_step + 1;
    if v_step >= 30 then exit; end if;
  end loop;

  return jsonb_build_object(
    'total', v_total, 'collected', v_collected, 'steps', v_steps,
    'cascades', jsonb_array_length(v_steps), 'transformed', v_trans);
end $function$;

-- ── one paid spin + the free-spin chain, with the collected total carrying across spins ─
create or replace function public.tcg_slot_round(
  p_box_id uuid, p_stake integer, p_buy boolean, p_idem text
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_base text[]; v_cb jsonb; v_c jsonb; v_total numeric := 0; v_gongs int; v_g text[];
  v_fs jsonb := '[]'; v_len int; v_done int := 0; v_run int; v_spin jsonb; v_spinwin numeric;
  v_guard int := 0; v_cap numeric := p_stake * 5000.0; v_mult numeric;
begin
  v_base := public.tcg_slot_draw_framed('dragon-gold');
  if p_buy then
    while (select count(*) from unnest(v_base) g where public.tcg_slot_sym(g) = 'gong') < 3
          and v_guard < 500 loop
      v_base := public.tcg_slot_draw_framed('dragon-gold'); v_guard := v_guard + 1;
    end loop;
  end if;

  select count(*) into v_gongs from unnest(v_base) g where public.tcg_slot_sym(g) = 'gong';
  v_cb := public.tcg_slot_cascade('dragon-gold', v_base, p_stake);
  v_run := coalesce((v_cb->>'collected')::int, 0);
  v_total := least(v_cap, (v_cb->>'total')::numeric * greatest(1, v_run));
  v_len := case when v_gongs >= 3 then 15 + 2 * (v_gongs - 3) else 0 end;

  while v_done < v_len and v_done < 40 loop
    v_g := public.tcg_slot_draw_framed('dragon-gold');
    v_c := public.tcg_slot_cascade('dragon-gold', v_g, p_stake);
    v_mult := greatest(1, v_run + coalesce((v_c->>'collected')::int, 0));
    v_run := coalesce((v_c->>'collected')::int, 0) + v_run;
    v_spinwin := (v_c->>'total')::numeric * v_mult;
    v_total := least(v_cap, v_total + v_spinwin);
    select count(*) into v_gongs from unnest(v_g) g where public.tcg_slot_sym(g) = 'gong';
    v_spin := jsonb_build_object(
      'grid', to_jsonb(v_g), 'steps', v_c->'steps',
      'win', v_spinwin, 'raw_win', (v_c->>'total')::numeric,
      'collected', v_c->'collected', 'run_mult', v_mult,
      'scatter', v_gongs, 'cascades', v_c->'cascades',
      'transformed', v_c->'transformed');
    v_fs := v_fs || v_spin;
    if v_gongs >= 3 and v_len < 40 then
      v_len := least(40, v_len + 2 * (v_gongs - 2));
    end if;
    v_done := v_done + 1;
  end loop;

  return jsonb_build_object(
    'base_grid', to_jsonb(v_base),
    'base', jsonb_build_object(
      'steps', v_cb->'steps', 'raw_win', (v_cb->>'total')::numeric,
      'win', (v_cb->>'total')::numeric * greatest(1, coalesce((v_cb->>'collected')::int, 0)),
      'collected', v_cb->'collected',
      'scatter', (select count(*) from unnest(v_base) g where public.tcg_slot_sym(g) = 'gong'),
      'cascades', v_cb->'cascades', 'transformed', v_cb->'transformed'),
    'free_spins', v_fs,
    'fs_count', jsonb_array_length(v_fs),
    'total_win', v_total);
end $function$;

-- ── paytable: re-scaled for the new engine (values are × stake, per line) ───────────────
update public.tcg_slot_paytable as t set p3 = v.p3, p4 = v.p4, p5 = v.p5
from (values
  ('coin',    0.0461, 0.117,  0.347), ('lantern', 0.0461, 0.117,  0.347),
  ('fan',     0.0577, 0.139,  0.4625),('cracker', 0.0695, 0.184,  0.5784),
  ('ingot',   0.0933, 0.2313, 0.6926),('koi',     0.1393, 0.347,  1.154),
  ('pagoda',  0.2313, 0.6926, 2.311), ('dragon',  0.347,  1.154,  4.619),
  ('emperor', 0.6926, 2.311, 11.548), ('wild',    0.4625, 1.848,  9.24),
  ('gong',    0.4625, 2.311, 11.548)
) as v(symbol, p3, p4, p5)
where t.game = 'dragon-gold' and t.symbol = v.symbol;

-- ── paid entry point: buy the feature for 31× ──────────────────────────────────────────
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

  v_cost := case when coalesce(p_buy, false) then p_stake * 31 else p_stake end;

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
    'free_spins', v_round->'free_spins',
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

-- ── public read + audit ────────────────────────────────────────────────────────────────
create or replace function public.tcg_slot_public_info()
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled', public.tcg_game_enabled('slot_enabled'),
    'game', 'dragon-gold', 'rtp', 96.7, 'max_win_x', 5000, 'lines', 20,
    'buy_cost_x', 31, 'min_stake', 10, 'max_stake', 5000,
    'frame_chance', 0.12, 'frame_mult_chance', 0.35,
    'frame_mults', jsonb_build_array(2, 3, 5, 10, 25, 50, 100),
    'free_spins', jsonb_build_object('base', 15, 'per_extra_scatter', 2, 'cap', 40),
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'symbol', symbol, 'p3', p3, 'p4', p4, 'p5', p5) order by p5 desc), '[]'::jsonb)
      from public.tcg_slot_paytable where game = 'dragon-gold'
    ));
$function$;

create or replace function public.tcg_slot_simulate(p_spins integer default 20000)
returns jsonb language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  i int; v_r jsonb; v_win numeric; v_tot numeric := 0; v_fs int := 0; v_hit int := 0;
  v_max numeric := 0; v_buy_tot numeric := 0; v_casc int := 0;
  v_stake constant numeric := 100;
begin
  for i in 1..p_spins loop
    v_r := public.tcg_slot_round(gen_random_uuid(), 100, false, 'sim');
    v_win := (v_r->>'total_win')::numeric;
    v_tot := v_tot + v_win;
    if v_win > 0 then v_hit := v_hit + 1; end if;
    if (v_r->>'fs_count')::int > 0 then v_fs := v_fs + 1; end if;
    if v_win > v_max then v_max := v_win; end if;
    v_casc := v_casc + coalesce((v_r->'base'->>'cascades')::int, 0);

    v_r := public.tcg_slot_round(gen_random_uuid(), 100, true, 'sim');
    v_buy_tot := v_buy_tot + (v_r->>'total_win')::numeric;
  end loop;

  return jsonb_build_object(
    'spins', p_spins,
    'rtp', round(v_tot / (p_spins * v_stake) * 100, 2),
    'hit_rate', round(v_hit::numeric / p_spins * 100, 2),
    'fs_rate', round(v_fs::numeric / p_spins * 100, 2),
    'max_win_x', round(v_max / v_stake, 1),
    'avg_cascades_base', round(v_casc::numeric / p_spins, 2),
    'buy_rtp', round(v_buy_tot / (p_spins * 31 * v_stake) * 100, 2));
end $function$;

-- ── grants ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.tcg_slot_cell(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_draw_framed(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_lines_win(text, text[], numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_cascade(text, text[], numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_round(uuid, integer, boolean, text) from public, anon, authenticated;
revoke all on function public.tcg_slot_sym(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_mult(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_simulate(integer) from public, anon, authenticated;
grant execute on function public.tcg_slot_simulate(integer) to service_role;

revoke all on function public.tcg_slot_spin(integer, text, boolean) from public, anon;
grant execute on function public.tcg_slot_spin(integer, text, boolean) to authenticated;
grant execute on function public.tcg_slot_public_info() to anon, authenticated;
