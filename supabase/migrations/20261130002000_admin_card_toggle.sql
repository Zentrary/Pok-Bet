-- 2026-11-30 · Round 55 · Admin can park / restore a single card (owner request)
--
-- The image audit flagged 266 cards whose TCGdex scan does not exist in any locale
-- (image_status = 'missing'). Nothing was deleted — the flag only takes the card out
-- of the pack picker (tcg_pick_card prefers imaged cards whenever a pack+tier has
-- any). The owner wants that switch in human hands on the admin card screen, where
-- today only the buyback price can be edited.
--
-- image_status is the lever the picker already reads, so the toggle writes there:
-- enabled -> 'ok', parked -> 'missing'. A catalog resync may re-mark rows from scan
-- availability; this RPC is the operator's manual override on top of that.

create or replace function public.tcg_admin_set_card_enabled(p_card text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_before text;
begin
  if not public.tcg_is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_card is null or p_enabled is null then
    raise exception 'CARD_AND_STATE_REQUIRED' using errcode = '22023';
  end if;
  select image_status into v_before from public.tcg_cards where id = p_card;
  if not found then raise exception 'CARD_NOT_FOUND' using errcode = '22023'; end if;

  update public.tcg_cards
     set image_status = case when p_enabled then 'ok' else 'missing' end
   where id = p_card;

  insert into public.tcg_audit_logs (actor_id, actor_role, action, entity, entity_id, after)
  values (auth.uid(), 'admin', case when p_enabled then 'card_enable' else 'card_disable' end,
          'card', p_card,
          jsonb_build_object('image_status_from', v_before,
                             'image_status_to', case when p_enabled then 'ok' else 'missing' end));
  return jsonb_build_object('ok', true, 'card', p_card, 'enabled', p_enabled);
end $function$;

revoke all on function public.tcg_admin_set_card_enabled(text, boolean) from public, anon;
grant execute on function public.tcg_admin_set_card_enabled(text, boolean) to authenticated;
