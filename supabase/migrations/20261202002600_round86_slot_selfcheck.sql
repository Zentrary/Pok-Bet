-- Round 86 — a self-check the game can run on itself, and a tighter certification cadence.
--
-- tcg_slot_selfcheck(n) walks n real rounds and asserts the invariants that would be embarrassing
-- to break silently:
--
--   paylines_unique_20                    no path paid twice
--   paytable_complete                     all eleven symbols priced
--   win_never_above_cap                   the 5,000x ceiling actually holds
--   win_never_negative                    no round can pay a negative
--   collected_multiplier_never_drops       the running total is monotonic inside a spin
--   multiplier_grows_only_on_framed_wins   a step that collects must have a framed cell in a win
--
-- The first version of this check reported three failures on the last rule. The bug was in the
-- check, not the engine: `collected` is cumulative, so a later cascade step inherits the total from
-- an earlier one and legitimately has no framed cell of its own. Comparing the delta (against the
-- previous step) rather than the raw value is the correct test, and with that fix all six pass over
-- 200 rounds.
--
-- Certification cadence also moved from 1,200 rounds every 30 minutes to 1,500 every 10 minutes,
-- i.e. ~216,000 certified rounds a day, because the last 12,000-round run moved the cumulative
-- figure from 95.53% to 97.18% at 57,000 spins and more data is the only way to shrink that band.

create or replace function public.tcg_slot_selfcheck(p_rounds integer default 200)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_res jsonb := '[]'; v_i int; v_j jsonb; v_win numeric; v_bad int := 0; v_neg int := 0;
  v_framed_bad int := 0; v_decrease int := 0; v_step jsonb; v_hit jsonb; v_cell text;
  v_collected int; v_prev int; v_has_frame boolean; v_lines text[];
begin
  v_lines := public.tcg_slot_lines();
  v_res := v_res || jsonb_build_object('name', 'paylines_unique_20', 'ok',
    (select count(distinct x) = 20 and count(*) = 20 from unnest(v_lines) x), 'detail',
    (select count(distinct x)::text from unnest(v_lines) x));
  v_res := v_res || jsonb_build_object('name', 'paytable_complete', 'ok',
    (select count(*) = 11 from public.tcg_slot_paytable where game = 'dragon-gold'), 'detail',
    (select count(*)::text from public.tcg_slot_paytable where game = 'dragon-gold'));

  for v_i in 1..p_rounds loop
    v_j := public.tcg_slot_round(gen_random_uuid(), 100, false, 'selfcheck');
    v_win := (v_j->>'total_win')::numeric;
    if v_win > 100 * 5000.0 then v_bad := v_bad + 1; end if;
    if v_win < 0 then v_neg := v_neg + 1; end if;
    v_prev := 0;
    for v_step in select * from jsonb_array_elements(coalesce(v_j->'base'->'steps', '[]'::jsonb)) loop
      v_collected := coalesce((v_step->>'collected')::int, 0);
      if v_collected < v_prev then v_decrease := v_decrease + 1; end if;
      v_has_frame := false;
      for v_hit in select * from jsonb_array_elements(coalesce(v_step->'lines', '[]'::jsonb)) loop
        for v_cell in select * from jsonb_array_elements_text(coalesce(v_hit->'cells', '[]'::jsonb)) loop
          if position('*' in v_cell) > 0 then v_has_frame := true; end if;
        end loop;
      end loop;
      if v_collected > v_prev and not v_has_frame then v_framed_bad := v_framed_bad + 1; end if;
      v_prev := v_collected;
    end loop;
  end loop;

  v_res := v_res || jsonb_build_object('name', 'win_never_above_cap', 'ok', v_bad = 0,
    'detail', v_bad::text || ' of ' || p_rounds);
  v_res := v_res || jsonb_build_object('name', 'win_never_negative', 'ok', v_neg = 0, 'detail', v_neg::text);
  v_res := v_res || jsonb_build_object('name', 'collected_multiplier_never_drops', 'ok',
    v_decrease = 0, 'detail', v_decrease::text);
  v_res := v_res || jsonb_build_object('name', 'multiplier_grows_only_on_framed_wins', 'ok',
    v_framed_bad = 0, 'detail', v_framed_bad::text);

  return jsonb_build_object(
    'all_ok', not exists (select 1 from jsonb_array_elements(v_res) e where (e->>'ok')::boolean is not true),
    'checks', v_res);
end $function$;

revoke all on function public.tcg_slot_selfcheck(integer) from public, anon, authenticated;
grant execute on function public.tcg_slot_selfcheck(integer) to service_role;

select cron.unschedule('slot-certify-30m');
select cron.schedule('slot-certify-10m', '*/10 * * * *', 'select public.tcg_slot_certify(1500, false)');
