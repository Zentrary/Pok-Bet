-- Round 95 follow-up: make a custom minimum stake exact.
--
-- Classic stake-unit rules (10 for 7 Up 7 Down, 5 for Pok Deng, 2 for Bingo)
-- only apply when the admin's minimum is aligned to that unit. A non-aligned
-- minimum such as 6 or 15 allows every whole-point amount from that minimum,
-- so the configured minimum can always actually be played.

create or replace function public.__arena_patch_fn_95_units(p_name text, p_old text, p_new text)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = p_name;
  if v_def is null then raise exception 'function % not found', p_name; end if;
  if position(p_old in v_def) = 0 then
    raise exception 'pattern missing in %: %', p_name, left(p_old, 100);
  end if;
  execute replace(v_def, p_old, p_new);
end $function$;

select public.__arena_patch_fn_95_units(
  'tcg_updown_play',
  $old$if v_min >= 10 and v_points % 10 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$,
  $new$if v_min >= 10 and v_min % 10 = 0 and v_points % 10 <> 0 then
      raise exception 'INVALID_STAKE_UNIT' using errcode = '22023';
    end if;$new$
);

select public.__arena_patch_fn_95_units(
  'tcg_pokdeng_deal',
  $old$if v_min >= 5 and p_points % 5 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$,
  $new$if v_min >= 5 and v_min % 5 = 0 and p_points % 5 <> 0 then
      raise exception 'INVALID_STAKE_UNIT' using errcode = '22023';
    end if;$new$
);

select public.__arena_patch_fn_95_units(
  'tcg_bingo_play',
  $old$if v_min >= 2 and p_stake_per_card % 2 <> 0 then raise exception 'INVALID_STAKE_UNIT' using errcode = '22023'; end if;$old$,
  $new$if v_min >= 2 and v_min % 2 = 0 and p_stake_per_card % 2 <> 0 then
      raise exception 'INVALID_STAKE_UNIT' using errcode = '22023';
    end if;$new$
);

drop function public.__arena_patch_fn_95_units(text, text, text);
