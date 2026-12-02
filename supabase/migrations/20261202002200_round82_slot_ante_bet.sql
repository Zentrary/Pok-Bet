-- Round 82 — the ante bet: pay 25% more per spin for a doubled chance at the feature.
--
-- The standard "ante" / "feature spin" toggle on mobile-first cabinets: pay a surcharge and the
-- scatter turns up more often. The trade is one-way — you pay it on every spin, including the
-- ones that do not trigger.
--
-- Tuning log, all measured on this machine:
--   scatter weight ×2.00  → feature 5.5% of spins, return 158%   (way too hot)
--   scatter weight ×1.50  → feature 4.2%, return 165%           (worse: the trigger is cubic in
--                                                                  the scatter weight, so small
--                                                                  weight changes are violent)
--   scatter weight ×1.25, cost ×1.20 → feature 1.68%, return 91.0%
--   scatter weight ×1.32, cost ×1.20 → feature 1.72%, return 101.6%
--   scatter weight ×1.32, cost ×1.26 → expected ≈96.7%          ← shipped
-- The point of the log: doubling a scatter weight does not double the trigger, it multiplies it
-- by roughly eight, because three-or-more-of-a-kind scales with the cube of the weight.
--
-- Implementation notes:
--   * the ante only changes the BASE draw; free spins always draw from the normal reel weights
--   * buy and ante do not combine — a bought feature is already guaranteed
--   * the cost is computed once in tcg_slot_spin, so a replay of the same idempotency key returns
--     the stored round rather than charging again

/** Scatter weight ×1.32: everything else keeps its weight, so the reel total grows with it. */
create or replace function public.tcg_slot_draw_ante(p_game text)
returns text[] language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_grid text[] := '{}'; v_r int; v_row int; v_s text; v_m int; v_roll numeric;
  v_total int; v_pick int; v_acc int; v_w int; rec record;
begin
  select coalesce(sum(case when symbol = 'gong' then weight * 1.32 else weight end), 0)
    into v_total from public.tcg_slot_reels where game = p_game;
  if v_total <= 0 then raise exception 'SLOT_REELS_EMPTY'; end if;

  for v_r in 1..5 loop
    for v_row in 1..3 loop
      v_pick := 1 + floor(random() * v_total)::int;
      v_acc := 0; v_s := 'coin';
      for rec in
        select symbol, (case when symbol = 'gong' then weight * 1.32 else weight end) as w
          from public.tcg_slot_reels where game = p_game order by symbol
      loop
        v_acc := v_acc + rec.w;
        if v_pick <= v_acc then v_s := rec.symbol; exit; end if;
      end loop;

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

-- round() keeps its old 4-argument call sites working through the default
drop function if exists public.tcg_slot_round(uuid, integer, boolean, text);

create or replace function public.tcg_slot_round(
  p_box_id uuid, p_stake integer, p_buy boolean, p_idem text, p_ante boolean default false
) returns jsonb
language plpgsql volatile
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_base text[]; v_cb jsonb; v_c jsonb; v_total numeric := 0; v_gongs int; v_g text[];
  v_fs jsonb := '[]'; v_len int; v_done int := 0; v_run int; v_spin jsonb; v_spinwin numeric;
  v_guard int := 0; v_cap numeric := p_stake * 5000.0; v_mult numeric;
begin
  v_base := case when coalesce(p_ante, false)
                 then public.tcg_slot_draw_ante('dragon-gold')
                 else public.tcg_slot_draw_framed('dragon-gold') end;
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
    v_run := v_run + coalesce((v_c->>'collected')::int, 0);
    v_spinwin := (v_c->>'total')::numeric * v_mult;
    v_total := least(v_cap, v_total + v_spinwin);
    select count(*) into v_gongs from unnest(v_g) g where public.tcg_slot_sym(g) = 'gong';
    v_fs := v_fs || jsonb_build_object(
      'grid', to_jsonb(v_g), 'steps', v_c->'steps', 'win', v_spinwin,
      'raw_win', (v_c->>'total')::numeric, 'collected', v_c->'collected',
      'run_mult', v_mult, 'scatter', v_gongs, 'cascades', v_c->'cascades',
      'transformed', v_c->'transformed');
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
    'ante', coalesce(p_ante, false),
    'total_win', v_total);
end $function$;

drop function if exists public.tcg_slot_spin(integer, text, boolean);

create or replace function public.tcg_slot_spin(
  p_stake integer, p_idem text, p_buy boolean default false, p_ante boolean default false
) returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid; v_cost integer; v_round jsonb; v_win numeric; v_detail jsonb; v_recent int;
  v_ante boolean := coalesce(p_ante, false) and not coalesce(p_buy, false);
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

  v_cost := case
    when coalesce(p_buy, false) then p_stake * 20
    when v_ante then ceil(p_stake * 1.26)::int
    else p_stake end;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_cost, 'slot', p_idem);
  v_round := public.tcg_slot_round(
    gen_random_uuid(), p_stake, coalesce(p_buy, false), p_idem, v_ante);
  v_win := (v_round->>'total_win')::numeric;
  if v_win > 0 then
    perform public.tcg_payout_points(v_uid, v_win::int, 'slot', p_idem, 'slot dragon-gold');
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'slot', 'slug', 'dragon-gold',
    'stake', p_stake, 'cost', v_cost,
    'buy', coalesce(p_buy, false), 'ante', v_ante,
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

create or replace function public.tcg_slot_public_info()
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'enabled', public.tcg_game_enabled('slot_enabled'),
    'game', 'dragon-gold', 'rtp', 96.7, 'max_win_x', 5000, 'lines', 20,
    'buy_cost_x', 20, 'ante_cost_x', 1.26, 'ante_scatter_x', 1.32,
    'min_stake', 10, 'max_stake', 5000,
    'frame_chance', 0.12, 'frame_mult_chance', 0.35,
    'frame_mults', jsonb_build_array(2, 3, 5, 10, 25, 50, 100),
    'free_spins', jsonb_build_object('base', 15, 'per_extra_scatter', 2, 'cap', 40),
    'paytable', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'symbol', symbol, 'p3', p3, 'p4', p4, 'p5', p5) order by p5 desc), '[]'::jsonb)
      from public.tcg_slot_paytable where game = 'dragon-gold'
    ));
$function$;

revoke all on function public.tcg_slot_draw_ante(text) from public, anon, authenticated;
revoke all on function public.tcg_slot_round(uuid, integer, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_slot_spin(integer, text, boolean, boolean) from public, anon;
grant execute on function public.tcg_slot_spin(integer, text, boolean, boolean) to authenticated;
grant execute on function public.tcg_slot_public_info() to anon, authenticated;
