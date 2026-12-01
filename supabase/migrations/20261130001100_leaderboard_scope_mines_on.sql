-- Round 47 — leaderboard truth pass, set-symbol cleanup, Card Mines goes live.
--
-- 1) tcg_leaderboard_me: the leaderboard is customers-only by design (both RPCs rank
--    active role='customer' profiles, so admin/test accounts never distort the board).
--    But `total_opens` summed tcg_pack_opens across EVERY account — the house admin
--    account alone had opened 1,851 of the 1,965 packs, so the header showed 1,965
--    next to customer-only stats (2 collectors / 308 cards / 9,322 pts). Scope
--    total_opens to the same population everything else uses: active customers.
--    Body copied verbatim from the live definition; only the total_opens line changes.
create or replace function public.tcg_leaderboard_me()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with agg as (
    select p.id, p.username, p.display_name, p.avatar_url,
           coalesce(count(vi.id) filter (where vi.status='in_vault'),0) as cards,
           coalesce(sum(vi.buyback_points_snapshot) filter (where vi.status='in_vault'),0) as vault_value,
           coalesce(count(vi.id) filter (where vi.status='in_vault' and vi.rarity_tier in ('secret','illustration')),0) as secret_count
    from tcg_profiles p
    left join tcg_vault_items vi on vi.user_id = p.id
    where p.status='active' and p.role='customer'
    group by p.id, p.username, p.display_name, p.avatar_url
  ), ranked as (
    select a.*, row_number() over (order by a.vault_value desc, a.cards desc) as rank from agg a
  )
  select jsonb_build_object(
    'me', (select jsonb_build_object('rank', r.rank, 'username', r.username, 'display_name', r.display_name,
                                     'avatar_url', r.avatar_url, 'cards', r.cards,
                                     'vault_value', r.vault_value, 'secret_count', r.secret_count)
           from ranked r where r.id = auth.uid()),
    'players', (select count(*) from ranked),
    'total_value', (select coalesce(sum(vault_value),0) from ranked),
    'total_cards', (select coalesce(sum(cards),0) from ranked),
    'total_secrets', (select coalesce(sum(secret_count),0) from ranked),
    -- CHANGED (Round 47): customer-only, like every other figure on the board
    'total_opens', (select coalesce(sum(po.quantity),0)
                    from tcg_pack_opens po
                    join tcg_profiles pp on pp.id = po.user_id
                    where pp.role = 'customer' and pp.status = 'active')
  );
$function$;

-- 2) Set symbols whose file does not exist on TCGdex (checked against the live
--    TCGdex set index: these two sets have no `symbol` asset at all, so every page
--    rendering them produced a 404). Clearing the URL makes the UI fall back to the
--    set-initial placeholder instead of requesting a missing file. If TCGdex ever
--    publishes the assets, the next catalog sync can restore the URLs.
update public.tcg_sets
   set symbol_url = null
 where id in ('sv10', 'me02.5')
   and symbol_url is not null;

-- 3) Card Mines goes live (owner request). Same value shape the settings rows
--    already use for the other games' enable flags.
update public.tcg_settings
   set value = '"1"'::jsonb, updated_at = now()
 where key = 'mines_enabled';
