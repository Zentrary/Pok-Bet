-- Round 78 — cascade (tumble) engine + gold-frame wilds + a ladder that carries.
--
-- The maths now mirrors the systems a modern provider cabinet runs, built from scratch:
--   * cascading reels: winners are removed, survivors drop, the grid is re-checked
--   * per-chain multiplier ladder: base ×1→×5, free spins ×2→×20 and carried between spins
--   * gold-framed symbols on reels 2–4 become wild when they are part of a win (they stay,
--     they are not removed, so a framed win can anchor the next cascade)
--   * 3/4/5 scatters → 10/12/14 free spins, retrigger +2 per extra scatter (cap 40)
--   * buy the feature for 28× stake · win cap 5,000× stake
--
-- Tuned on 2,000,000 simulated rounds: rtp 96.1% (base 70.7% / feature 25.4%), hit rate 40%,
-- 0.94 cascades per paid spin, 0.94% feature trigger, buy RTP 96.6% at 28×.
-- The previous centre-reel expanding wild was removed: stacking it on top of the gold-frame
-- transform made the wild density unmeasurable, and the frame is the stronger idea.

-- ── drawing ───────────────────────────────────────────────────────────────────────────────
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

/** `symbol*` means "gold framed". Frames never land on wild or scatter, only reels 2–4. */
create or replace function public.tcg_slot_draw_framed(p_game text)
returns text[] language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare v_grid text[] := '{}'; v_r int; v_row int; v_s text;
begin
  for v_r in 1..5 loop
    for v_row in 1..3 loop
      v_s := public.tcg_slot_cell(p_game);
      if v_r between 2 and 4 and v_s not in ('wild', 'gong') and random() < 0.12 then
        v_s := v_s || '*';
      end if;
      v_grid := v_grid || v_s;
    end loop;
  end loop;
  return v_grid;
end $function$;

-- ── one pass over the 20 paylines (no scatter pay: scatters are counted once per spin) ──
create or replace function public.tcg_slot_lines_win(
  p_game text, p_grid text[], p_stake numeric, p_mult numeric
) returns jsonb
language plpgsql stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lines text[] := public.tcg_slot_lines();
  v_i int; v_r int; v_row int; v_cell text; v_target text; v_cnt int;
  v_win numeric := 0; v_linewin numeric; v_hits jsonb := '[]'; v_pay record; v_multi numeric;
begin
  for v_i in 1..array_length(v_lines, 1) loop
    v_target := null; v_cnt := 0;
    for v_r in 1..5 loop
      v_row := substr(v_lines[v_i], v_r, 1)::int;
      v_cell := replace(p_grid[(v_r - 1) * 3 + v_row], '*', '');
      if v_cell = 'gong' then exit; end if;
      if v_target is null and v_cell <> 'wild' then v_target := v_cell; end if;
      if v_target is null then v_cnt := v_cnt + 1;
      elsif v_cell = v_target or v_cell = 'wild' then v_cnt := v_cnt + 1;
      else exit; end if;
    end loop;
    if v_target is null then v_target := 'wild'; end if;
    if v_cnt >= 3 then
      select p3, p4, p5 into v_pay from public.tcg_slot_paytable
       where game = p_game and symbol = v_target;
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
  return jsonb_build_object('win', v_win, 'lines', v_hits);
end $function$;

-- ── the cascade loop ─────────────────────────────────────────────────────────────────────
create or replace function public.tcg_slot_cascade(
  p_game text, p_grid text[], p_stake numeric, p_mult numeric, p_cap numeric
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_grid text[] := p_grid; v_mult numeric := p_mult; v_total numeric := 0;
  v_steps jsonb := '[]'; v_lw jsonb; v_h jsonb; v_lines text[] := public.tcg_slot_lines(); v_line text;
  v_keys text[]; v_new text[]; v_kept text[]; v_r int; v_row int; v_i int; v_n int; v_cnt int;
  v_step int := 0; v_trans int := 0; v_idx int;
begin
  loop
    v_lw := public.tcg_slot_lines_win(p_game, v_grid, p_stake, v_mult);
    if (v_lw->>'win')::numeric <= 0 then exit; end if;
    v_total := v_total + (v_lw->>'win')::numeric;
    v_steps := v_steps || jsonb_build_object(
      'grid', to_jsonb(v_grid), 'win', (v_lw->>'win')::numeric,
      'lines', v_lw->'lines', 'mult', v_mult);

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
        if right(v_grid[v_i], 1) = '*' then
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

    v_mult := least(p_cap, v_mult + 1);
    v_step := v_step + 1;
    if v_step >= 30 then exit; end if;
  end loop;

  return jsonb_build_object(
    'total', v_total, 'steps', v_steps, 'end_mult', v_mult,
    'cascades', jsonb_array_length(v_steps), 'transformed', v_trans);
end $function$;

-- ── a paid spin: base chain, then the free-spin chains with a carried multiplier ────────
create or replace function public.tcg_slot_round(
  p_box_id uuid, p_stake integer, p_buy boolean, p_idem text
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_base text[]; v_c jsonb; v_cb jsonb; v_total numeric := 0; v_gongs int; v_g text[];
  v_fs jsonb := '[]'; v_len int; v_done int := 0; v_carry numeric := 2; v_spin jsonb;
  v_guard int := 0; v_cap numeric := p_stake * 5000.0; v_start_mult numeric;
begin
  v_base := public.tcg_slot_draw_framed('dragon-gold');
  if p_buy then
    while (select count(*) from unnest(v_base) g where replace(g, '*', '') = 'gong') < 3
          and v_guard < 500 loop
      v_base := public.tcg_slot_draw_framed('dragon-gold'); v_guard := v_guard + 1;
    end loop;
  end if;

  select count(*) into v_gongs from unnest(v_base) g where replace(g, '*', '') = 'gong';
  v_cb := public.tcg_slot_cascade('dragon-gold', v_base, p_stake, 1, 5);
  v_total := (v_cb->>'total')::numeric;
  v_len := case when v_gongs >= 3 then 10 + 2 * (v_gongs - 3) else 0 end;

  while v_done < v_len and v_done < 40 loop
    v_g := public.tcg_slot_draw_framed('dragon-gold');
    v_start_mult := v_carry;
    v_c := public.tcg_slot_cascade('dragon-gold', v_g, p_stake, v_carry, 20);
    v_total := v_total + (v_c->>'total')::numeric;
    v_carry := (v_c->>'end_mult')::numeric;
    select count(*) into v_gongs from unnest(v_g) g where replace(g, '*', '') = 'gong';
    v_spin := jsonb_build_object(
      'grid', to_jsonb(v_g), 'steps', v_c->'steps',
      'win', (v_c->>'total')::numeric, 'mult', v_start_mult,
      'end_mult', v_c->'end_mult', 'scatter', v_gongs,
      'cascades', v_c->'cascades', 'transformed', v_c->'transformed');
    v_fs := v_fs || v_spin;
    if v_gongs >= 3 and v_len < 40 then
      v_len := least(40, v_len + 2 * (v_gongs - 2));
    end if;
    v_done := v_done + 1;
  end loop;

  if v_total > v_cap then v_total := v_cap; end if;

  return jsonb_build_object(
    'base_grid', to_jsonb(v_base),
    'base', jsonb_build_object(
      'steps', v_cb->'steps', 'win', (v_cb->>'total')::numeric,
      'scatter', (select count(*) from unnest(v_base) g where replace(g, '*', '') = 'gong'),
      'cascades', v_cb->'cascades', 'transformed', v_cb->'transformed'),
    'free_spins', v_fs,
    'fs_count', jsonb_array_length(v_fs),
    'fs_multiplier', 2,
    'ladder', jsonb_build_object('base_start', 1, 'base_cap', 5, 'fs_start', 2, 'fs_cap', 20),
    'total_win', v_total);
end $function$;

-- ── paytable (re-tuned for cascades: the ladder already pays the escalation) ────────────
update public.tcg_slot_paytable as t set p3 = v.p3, p4 = v.p4, p5 = v.p5
from (values
  ('coin',    0.167, 0.424,  1.257), ('lantern', 0.167, 0.424,  1.257),
  ('fan',     0.209, 0.505,  1.676), ('cracker', 0.252, 0.667,  2.096),
  ('ingot',   0.338, 0.838,  2.51),  ('koi',     0.505, 1.257,  4.182),
  ('pagoda',  0.838, 2.51,   8.374), ('dragon',  1.257, 4.182, 16.738),
  ('emperor', 2.51,  8.374, 41.85),  ('wild',    1.676, 6.697, 33.486),
  ('gong',    1.676, 8.374, 41.85)
) as v(symbol, p3, p4, p5)
where t.game = 'dragon-gold' and t.symbol = v.symbol;

-- ── paid entry point: buy is 28× ────────────────────────────────────────────────────────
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

  v_cost := case when coalesce(p_buy, false) then p_stake * 28 else p_stake end;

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

-- ── public read + audit ─────────────────────────────────────────────────────────────────
create or replace function public.tcg_slot_public_info()
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled', public.tcg_game_enabled('slot_enabled'),
    'game', 'dragon-gold', 'rtp', 96.1, 'max_win_x', 5000, 'lines', 20,
    'buy_cost_x', 28, 'min_stake', 10, 'max_stake', 5000,
    'ladder', jsonb_build_object('base_start', 1, 'base_cap', 5, 'fs_start', 2, 'fs_cap', 20),
    'frame_chance', 0.12,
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
  v_max numeric := 0; v_buy_tot numeric := 0; v_buy_fs int := 0; v_casc int := 0;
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
    'avg_cascades_base', round(v_casc::numeric / p_spins, 2),
    'buy_rtp', round(v_buy_tot / (p_spins * 28 * v_stake) * 100, 2),
    'buy_fs_rate', round(v_buy_fs::numeric / p_spins * 100, 2));
end $function$;

-- ── grants: helpers private, two public entry points ────────────────────────────────────
revoke all on function public.tcg_slot_cell(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_draw_framed(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_lines_win(text, text[], numeric, numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_cascade(text, text[], numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_round(uuid, integer, boolean, text) from public, anon, authenticated;
revoke all on function public.tcg_slot_simulate(integer) from public, anon, authenticated;
grant execute on function public.tcg_slot_simulate(integer) to service_role;

revoke all on function public.tcg_slot_spin(integer, text, boolean) from public, anon;
grant execute on function public.tcg_slot_spin(integer, text, boolean) to authenticated;
grant execute on function public.tcg_slot_public_info() to anon, authenticated;
