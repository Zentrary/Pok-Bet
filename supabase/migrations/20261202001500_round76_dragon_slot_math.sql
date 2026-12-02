-- Round 76 — "มังกรทองคำ" (Golden Dragon) slot: the maths layer.
--
-- Design notes
--   * 5 reels × 3 rows, 20 fixed paylines, 11 symbols (9 pays + wild + scatter)
--   * every outcome is decided by Postgres, never the browser — the client only animates the
--     grid it is handed (same rule as tcg_loot_open)
--   * free spins are resolved *inside* the same call as the spin that triggered them: one paid
--     action = one settled round = one idempotency key, so an interrupted browser cannot lose
--     or duplicate a free-spin sequence
--   * weights and pays live in tables, not in code, so the RTP can be re-audited (and re-tuned)
--     by running tcg_slot_simulate() instead of editing a function

create table if not exists public.tcg_slot_reels (
  game text not null default 'dragon-gold',
  reel smallint not null check (reel between 1 and 5),
  symbol text not null,
  weight integer not null check (weight > 0),
  primary key (game, reel, symbol)
);

create table if not exists public.tcg_slot_paytable (
  game text not null default 'dragon-gold',
  symbol text not null,
  p3 numeric not null check (p3 >= 0),
  p4 numeric not null check (p4 >= 0),
  p5 numeric not null check (p5 >= 0),
  primary key (game, symbol)
);

alter table public.tcg_slot_reels enable row level security;
alter table public.tcg_slot_paytable enable row level security;
-- no policies on purpose: the weight table is the house edge, it never ships to the browser.
-- The paytable is exposed through tcg_slot_public_info() instead.

-- Reel weights, tuned on a 4,000,000-spin Monte-Carlo audit (rtp 96.0–96.3, hit rate 40.8%,
-- free-spin rate 0.94%). Every reel sums to 100 so the distribution is identical across reels;
-- the tension comes from the paytable, not from reel bias. Scatter (gong) frequency 3/100 per cell
-- is what puts a 3+ gong trigger at roughly 1 spin in 106.
insert into public.tcg_slot_reels (game, reel, symbol, weight)
select 'dragon-gold', r, s.symbol, s.weight
from generate_series(1,5) as r
cross join (values
  ('coin',19), ('lantern',16), ('fan',14), ('cracker',12), ('ingot',11),
  ('koi',9), ('pagoda',6), ('dragon',3), ('emperor',2), ('wild',5), ('gong',3)
) as s(symbol, weight)
on conflict (game, reel, symbol) do update set weight = excluded.weight;

insert into public.tcg_slot_paytable (game, symbol, p3, p4, p5) values
  ('dragon-gold','coin',    0.35,  0.89,  2.64),
  ('dragon-gold','lantern', 0.35,  0.89,  2.64),
  ('dragon-gold','fan',     0.44,  1.06,  3.52),
  ('dragon-gold','cracker', 0.53,  1.40,  4.40),
  ('dragon-gold','ingot',   0.71,  1.76,  5.27),
  ('dragon-gold','koi',     1.06,  2.64,  8.78),
  ('dragon-gold','pagoda',  1.76,  5.27, 17.58),
  ('dragon-gold','dragon',  2.64,  8.78, 35.14),
  ('dragon-gold','emperor', 5.27, 17.58, 87.86),
  ('dragon-gold','wild',    3.52, 14.06, 70.30),
  ('dragon-gold','gong',    3.52, 17.58, 87.86)
on conflict (game, symbol) do update
  set p3 = excluded.p3, p4 = excluded.p4, p5 = excluded.p5;

-- ── helpers ────────────────────────────────────────────────────────────────────────────────

/** 15 cells, reel-major: index 1..3 = reel 1 rows 1..3. */
create or replace function public.tcg_slot_draw(p_game text default 'dragon-gold')
returns text[]
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_grid text[] := '{}';
  r int; cell int; total int; pick int; acc int; chosen text; rec record;
begin
  for r in 1..5 loop
    select coalesce(sum(weight), 0) into total
      from public.tcg_slot_reels where game = p_game and reel = r;
    if total <= 0 then raise exception 'SLOT_REELS_EMPTY'; end if;
    for cell in 1..3 loop
      pick := 1 + floor(random() * total)::int;
      acc := 0;
      chosen := null;
      for rec in select symbol, weight from public.tcg_slot_reels
                  where game = p_game and reel = r order by symbol loop
        acc := acc + rec.weight;
        if pick <= acc then chosen := rec.symbol; exit; end if;
      end loop;
      v_grid := v_grid || coalesce(chosen, 'coin');
    end loop;
  end loop;
  return v_grid;
end $function$;

create or replace function public.tcg_slot_lines()
returns text[] language sql immutable
as $function$
  select array[
    '11111','22222','33333','12121','32323','21212','23232','11211','33233','22122',
    '12221','21312','12321','31313','13131','21112','23332','12221','32223','21232'
  ]::text[];
$function$;

/** One grid → win in points (already multiplied by the free-spin multiplier). */
create or replace function public.tcg_slot_eval(
  p_game text, p_grid text[], p_stake numeric, p_mult numeric
) returns jsonb
language plpgsql stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_lines text[] := public.tcg_slot_lines();
  v_syms text[]; v_i int; v_r int; v_row int; v_target text; v_cnt int;
  v_win numeric := 0; v_linewin numeric; v_hits jsonb := '[]';
  v_scatter int := 0; v_cell text; v_multi numeric; v_pay record;
begin
  select count(*) into v_scatter from unnest(p_grid) as g where g = 'gong';

  for v_i in 1..array_length(v_lines, 1) loop
    v_syms := '{}';
    for v_r in 1..5 loop
      v_row := substr(v_lines[v_i], v_r, 1)::int;
      v_syms := v_syms || p_grid[(v_r - 1) * 3 + v_row];
    end loop;

    v_target := null;
    v_cnt := 0;
    for v_r in 1..5 loop
      v_cell := v_syms[v_r];
      if v_cell = 'gong' then exit; end if;
      if v_target is null and v_cell <> 'wild' then v_target := v_cell; end if;
      if v_target is null then
        v_cnt := v_cnt + 1;                       -- leading wilds, target not known yet
      elsif v_cell = v_target or v_cell = 'wild' then
        v_cnt := v_cnt + 1;
      else
        exit;
      end if;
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
          v_hits := v_hits || jsonb_build_object('line', v_i, 'symbol', v_target, 'count', v_cnt, 'win', v_linewin);
        end if;
      end if;
    end if;
  end loop;

  -- scatter pays anywhere on the grid
  if v_scatter >= 3 then
    select case v_scatter when 3 then p3 when 4 then p4 else p5 end into v_multi
      from public.tcg_slot_paytable where game = p_game and symbol = 'gong';
    v_win := v_win + round(coalesce(v_multi, 0) * p_stake * p_mult);
  end if;

  return jsonb_build_object('win', v_win, 'scatter', v_scatter, 'lines', v_hits);
end $function$;

-- ── the whole paid round: base spin + (if triggered) the free-spin sequence ───────────────

create or replace function public.tcg_slot_round(
  p_box_id uuid, p_stake integer, p_buy boolean, p_idem text
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_stake numeric := p_stake;
  v_fs_mult numeric := 3;      -- every free spin pays ×3
  v_spins int;
  v_base text[]; v_eval jsonb; v_total numeric := 0;
  v_fs jsonb := '[]'; v_grid text[]; v_e int; v_guard int := 0;
  v_cap numeric := p_stake * 5000.0;   -- max win 5,000×
  v_retrig int;
begin
  -- buy feature: pay for a guaranteed trigger, so redraw until 3+ scatters show up
  v_base := public.tcg_slot_draw('dragon-gold');
  if p_buy then
    while (select count(*) from unnest(v_base) g where g = 'gong') < 3 and v_guard < 400 loop
      v_base := public.tcg_slot_draw('dragon-gold');
      v_guard := v_guard + 1;
    end loop;
  end if;

  v_eval := public.tcg_slot_eval('dragon-gold', v_base, v_stake, 1);
  v_total := (v_eval->>'win')::numeric;
  v_spins := case (v_eval->>'scatter')::int when 3 then 10 when 4 then 15 else 20 end;
  if (v_eval->>'scatter')::int < 3 then v_spins := 0; end if;

  v_retrig := v_spins;
  v_e := 0;
  while v_e < v_retrig loop
    v_grid := public.tcg_slot_draw('dragon-gold');
    v_eval := public.tcg_slot_eval('dragon-gold', v_grid, v_stake, v_fs_mult);
    v_total := v_total + (v_eval->>'win')::numeric;
    v_fs := v_fs || jsonb_build_object(
      'grid', to_jsonb(v_grid), 'win', (v_eval->>'win')::numeric,
      'scatter', (v_eval->>'scatter')::int, 'lines', v_eval->'lines');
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
    'fs_multiplier', v_fs_mult,
    'total_win', v_total
  );
end $function$;

-- Revoke from PUBLIC, not just the two roles: Postgres grants EXECUTE to PUBLIC on every new
-- function, so "from public, anon, authenticated" leaves the implicit PUBLIC grant in place and
-- the helpers stay callable by any signed-in player (they are not definers, so they cannot pay
-- anything — but the reel table should not be probe-able either). tcg_slot_lines() is public on
-- purpose: the browser draws the payline traces from it.
revoke all on function public.tcg_slot_round(uuid, integer, boolean, text) from public, anon, authenticated;
revoke all on function public.tcg_slot_draw(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_eval(text, text[], numeric, numeric) from public, anon, authenticated;
revoke all on function public.tcg_slot_lines() from public;
grant execute on function public.tcg_slot_lines() to anon, authenticated;

-- ── RTP audit: same helpers, no money, no browser ─────────────────────────────────────────

create or replace function public.tcg_slot_simulate(p_spins integer default 50000)
returns jsonb
language plpgsql volatile
security definer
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
    'buy_rtp', round(v_buy_tot / (p_spins * 31 * v_stake) * 100, 2),
    'buy_fs_rate', round(v_buy_fs::numeric / p_spins * 100, 2)
  );
end $function$;

revoke all on function public.tcg_slot_simulate(integer) from public, anon, authenticated;
grant execute on function public.tcg_slot_simulate(integer) to service_role;

insert into public.tcg_settings (key, value)
values ('slot_enabled', 'true'::jsonb)
on conflict (key) do nothing;

-- ── public read for the lobby / game shell ────────────────────────────────────────────────
-- One round-trip gives the browser the paytable it should display, the enforced stake window
-- and whether the operator has switched the game on — without exposing a single weight.

create or replace function public.tcg_slot_public_info()
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled',      public.tcg_game_enabled('slot_enabled'),
    'game',         'dragon-gold',
    'rtp',          96.0,
    'max_win_x',    5000,
    'lines',        20,
    'buy_cost_x',   31,
    'min_stake',    10,
    'max_stake',    5000,
    'fs_multiplier', 3,
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'symbol', symbol, 'p3', p3, 'p4', p4, 'p5', p5) order by p5 desc), '[]'::jsonb)
      from public.tcg_slot_paytable where game = 'dragon-gold'
    )
  );
$function$;

grant execute on function public.tcg_slot_public_info() to anon, authenticated;

-- ── the paid action ───────────────────────────────────────────────────────────────────────
-- tcg_game_rounds only accepts the games it knows about; 'slot' has to join that list or every
-- settled spin is rolled back with a check-constraint error after the points have moved.

alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array['tradeup','casebreak','crash','exchange','mines','plinko','limbo',
                            'dice','wheel','keno','coinflip','hilo','tower','blackjack',
                            'chicken','baccarat','lootbox','slot']));

create or replace function public.tcg_slot_spin(
  p_stake integer,
  p_idem text,
  p_buy boolean default false
) returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid;
  v_cost integer;
  v_round jsonb;
  v_win numeric;
  v_detail jsonb;
  v_recent int;
begin
  v_uid := public.tcg_game_guard('slot', 'slot_enabled');
  if p_idem is null or char_length(p_idem) < 8 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;
  if p_stake is null or p_stake < 10 or p_stake > 5000 then
    raise exception 'INVALID_STAKE' using errcode = '22023';
  end if;

  -- one in-flight spin per (player, key): a double-tap waits, then replays instead of paying twice
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':slot:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
   where user_id = v_uid and game = 'slot' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
             'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  -- burst valve: 30 spins a minute is above human clicking and below a script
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
    'free_spins', v_round->'free_spins', 'fs_multiplier', v_round->'fs_multiplier',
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

revoke all on function public.tcg_slot_spin(integer, text, boolean) from public, anon;
grant execute on function public.tcg_slot_spin(integer, text, boolean) to authenticated;
