-- 2026-11-30 · Round 44b · Crash death-step clamp fix (owner-approved economy repair)
--
-- Bug (present since the original game build, migration 20261130000400): the death draw
-- clamped the edge with least(0.5, greatest(0.005, p_edge)) — treating p_edge, which is a
-- PERCENT (3), as if it were a fraction. The clamp therefore always collapsed to 0.5 and
-- the survival probability used to draw death_step was 1 − 0.5/100 = 99.5% per (old) step,
-- while the multiplier grew at 1/(1 − 3/100) = ×1.0309 per step. Expected value of cashing
-- out at step n was (0.995/0.97)^n × stake — e.g. auto-cash at ×2.00 returned ≈1.78× the
-- stake in expectation. A silent player-edge money printer.
--
-- Fix: convert the percent to a fraction BEFORE the clamp, so the survival probability is
-- the same s the multiplier curve and the UI have always used (edge 3 → s = 0.97 per old
-- step, s^(1/10) per fine step after migration 20261130000800). The bust-multiplier
-- distribution returns to the designed one: EV of cashing at any step = stake, with the
-- house edge coming from bust-on-entry rounds and the multiplier cap, as documented in
-- the original function header. No other function changes.

create or replace function public.tcg_crash_death_step(p_max integer, p_edge numeric)
returns integer language sql volatile security definer set search_path = public, pg_temp as $$
  -- p(death at fine step k) = s'^(k-1) * (1-s'), s' = s^(1/10), s = 1 - edge/100
  -- CHANGED: p_edge is a percent — divide by 100 before clamping it as a fraction.
  with r as (select (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 as u),
       s as (select 1 - least(0.5, greatest(0.005, p_edge / 100)) as surv),
       geo as (
         select floor(ln(1 - u) / (ln(surv) / 10))::int + 1 as k from r, s
       )
  select least(coalesce(k, p_max), p_max) from geo;
$$;
