-- Round 64: Baccarat (points game, full casino tableau server-side) + Lootbox system
-- (admin-creatable boxes & items, CS-style case-opening economics) + sample gem box.
--
-- Written against the live helper contracts, exactly like tcg_coinflip_play:
--   tcg_game_guard(game, '<game>_enabled') -> uid (raises on any refusal)
--   tcg_stake_take(uid, '{}', points, game, idem) / tcg_payout_points(uid, total, game, idem, note)
--   tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
--                    payout_points, payout_value, won, detail)

-- =====================================================================
-- 1) Enable flags + stake caps for the two new games
-- =====================================================================
insert into public.tcg_settings(key, value)
values
  ('baccarat_enabled', '"1"'::jsonb),
  ('baccarat_max_stake', '100000'::jsonb),
  ('lootbox_enabled', '"1"'::jsonb)
on conflict (key) do nothing;

-- =====================================================================
-- 2) tcg_stake_config(): same body as live, plus the new games' keys
--    (tcg_games_public_config() merges this, so the boards see them too)
-- =====================================================================
create or replace function public.tcg_stake_config()
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'card_bonus_percent',  least(50, greatest(0, public.tcg_setting_num('stake_card_bonus_percent', 5))),
    'min_points',          least(1000, greatest(1, public.tcg_setting_num('stake_min_points', 1)))::int,
    'max_value',           least(10000000, greatest(100, public.tcg_setting_num('stake_max_value', 100000)))::int,
    'daily_rounds',        least(10000, greatest(1, public.tcg_setting_num('game_daily_limit_rounds', 300)))::int,
    'exchange_to_points_bonus', least(50, greatest(0, public.tcg_setting_num('exchange_card_to_points_bonus', 5))),
    'exchange_to_card_fee',     least(50, greatest(0, public.tcg_setting_num('exchange_points_to_card_fee', 8))),
    'tradeup_fee_percent',      least(50, greatest(0, public.tcg_setting_num('tradeup_fee_percent', 10))),
    'tradeup_enabled',          public.tcg_game_enabled('tradeup_enabled'),
    'casebreak_enabled',        public.tcg_game_enabled('casebreak_enabled'),
    'casebreak_edge_percent',   least(50, greatest(0, public.tcg_setting_num('casebreak_edge_percent', 12))),
    'casebreak_max_cards',      least(200, greatest(5, public.tcg_setting_num('casebreak_max_cards', 50)))::int,
    'crash_enabled',            public.tcg_game_enabled('crash_enabled'),
    'crash_edge_percent',       least(20, greatest(0, public.tcg_setting_num('crash_edge_percent', 3))),
    'crash_max_multiplier',     least(100, greatest(2, public.tcg_setting_num('crash_max_multiplier', 25))),
    'crash_max_stake',          least(100000, greatest(1, public.tcg_setting_num('crash_max_stake', 100000)))::int,
    'mines_enabled',            public.tcg_game_enabled('mines_enabled'),
    'mines_edge_percent',       least(20, greatest(0, public.tcg_setting_num('mines_edge_percent', 3))),
    'mines_max_stake',          least(100000, greatest(1, public.tcg_setting_num('mines_max_stake', 100000)))::int,
    'mines_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('mines_max_multiplier', 250))),
    'plinko_enabled',           public.tcg_game_enabled('plinko_enabled'),
    'plinko_max_stake',         least(100000, greatest(1, public.tcg_setting_num('plinko_max_stake', 100000)))::int,
    'limbo_enabled',            public.tcg_game_enabled('limbo_enabled'),
    'limbo_edge_percent',       least(20, greatest(0, public.tcg_setting_num('limbo_edge_percent', 3))),
    'limbo_max_stake',          least(100000, greatest(1, public.tcg_setting_num('limbo_max_stake', 100000)))::int,
    'limbo_max_target',         least(1000000, greatest(2, public.tcg_setting_num('limbo_max_target', 10000))),
    'dice_enabled',             public.tcg_game_enabled('dice_enabled'),
    'dice_edge_percent',        least(20, greatest(0, public.tcg_setting_num('dice_edge_percent', 3))),
    'dice_max_stake',           least(100000, greatest(1, public.tcg_setting_num('dice_max_stake', 100000)))::int,
    'wheel_enabled',            public.tcg_game_enabled('wheel_enabled'),
    'wheel_max_stake',          least(100000, greatest(1, public.tcg_setting_num('wheel_max_stake', 100000)))::int,
    'keno_enabled',             public.tcg_game_enabled('keno_enabled'),
    'keno_max_stake',           least(100000, greatest(1, public.tcg_setting_num('keno_max_stake', 100000)))::int,
    'coinflip_enabled',         public.tcg_game_enabled('coinflip_enabled'),
    'coinflip_edge_percent',    least(20, greatest(0, public.tcg_setting_num('coinflip_edge_percent', 2))),
    'coinflip_max_stake',       least(100000, greatest(1, public.tcg_setting_num('coinflip_max_stake', 100000)))::int,
    'hilo_enabled',             public.tcg_game_enabled('hilo_enabled'),
    'hilo_edge_percent',        least(20, greatest(0, public.tcg_setting_num('hilo_edge_percent', 3))),
    'hilo_max_stake',           least(100000, greatest(1, public.tcg_setting_num('hilo_max_stake', 100000)))::int,
    'hilo_max_multiplier',      least(10000, greatest(1, public.tcg_setting_num('hilo_max_multiplier', 1000))),
    'tower_enabled',            public.tcg_game_enabled('tower_enabled'),
    'tower_edge_percent',       least(20, greatest(0, public.tcg_setting_num('tower_edge_percent', 3))),
    'tower_max_stake',          least(100000, greatest(1, public.tcg_setting_num('tower_max_stake', 100000)))::int,
    'tower_max_multiplier',     least(10000, greatest(1, public.tcg_setting_num('tower_max_multiplier', 1000))),
    'blackjack_enabled',        public.tcg_game_enabled('blackjack_enabled'),
    'blackjack_max_stake',      least(100000, greatest(1, public.tcg_setting_num('blackjack_max_stake', 100000)))::int,
    'chicken_enabled',          public.tcg_game_enabled('chicken_enabled'),
    'chicken_edge_percent',     least(20, greatest(0, public.tcg_setting_num('chicken_edge_percent', 3))),
    'chicken_max_stake',        least(100000, greatest(1, public.tcg_setting_num('chicken_max_stake', 100000)))::int,
    'chicken_max_multiplier',   least(100000, greatest(1, public.tcg_setting_num('chicken_max_multiplier', 5000))),
    'adult_required',           true
  ) || jsonb_build_object(
    -- the base object above already sits exactly at Postgres' 100-argument
    -- limit for one jsonb_build_object call, so new games concatenate on
    'baccarat_enabled',         public.tcg_game_enabled('baccarat_enabled'),
    'baccarat_max_stake',       least(100000, greatest(1, public.tcg_setting_num('baccarat_max_stake', 100000)))::int,
    'lootbox_enabled',          public.tcg_game_enabled('lootbox_enabled')
  );
$function$;

-- =====================================================================
-- 3) Baccarat — เพนกวินบาคาร่าเต็มรูปแบบ (third-card tableau มาตรฐาน)
--    Player จ่าย 1:1 · Banker จ่าย 0.95:1 (หักคอม 5%) · Tie จ่าย 8:1
--    แทง Player/Banker แล้วออก Tie = คืนทุน (push)
--    Infinite-shoe RNG: every card is an independent tcg_rand_int draw.
-- =====================================================================
create or replace function public.tcg_baccarat_play(
  p_points bigint,
  p_side text,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid; v_cfg jsonb; v_min bigint; v_max_stake bigint;
  v_side text := lower(coalesce(p_side, ''));
  v_detail jsonb;
  -- dealt cards as parallel arrays in deal order (player: 1,3 / banker: 2,4, thirds appended)
  v_p_suits int[] := '{}'; v_p_ranks int[] := '{}';
  v_b_suits int[] := '{}'; v_b_ranks int[] := '{}';
  v_pt int := 0; v_bt int := 0;
  v_p3 boolean := false; v_p3v int := -1;
  c_suit int; c_rank int;
  v_winner text; v_payout bigint; v_won boolean; v_result text;
  v_player_hand jsonb; v_banker_hand jsonb;
  i int;
begin
  v_uid := public.tcg_game_guard('baccarat', 'baccarat_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':baccarat:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'baccarat' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  v_cfg := public.tcg_stake_config();
  v_min := (v_cfg ->> 'min_points')::bigint;
  v_max_stake := (v_cfg ->> 'baccarat_max_stake')::bigint;
  if v_side not in ('player', 'banker', 'tie') then raise exception 'INVALID_SIDE' using errcode = '22023'; end if;
  if coalesce(p_points, 0) < v_min then raise exception 'POINTS_BELOW_MIN' using errcode = '22023'; end if;
  if p_points > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], p_points, 'baccarat', p_idem);

  -- Dealing order P1, B1, P2, B2.
  for i in 1..4 loop
    c_suit := public.tcg_rand_int(4) - 1;
    c_rank := public.tcg_rand_int(13);
    if i % 2 = 1 then
      v_p_suits := v_p_suits || c_suit; v_p_ranks := v_p_ranks || c_rank;
    else
      v_b_suits := v_b_suits || c_suit; v_b_ranks := v_b_ranks || c_rank;
    end if;
  end loop;

  v_pt := (least(v_p_ranks[1], 10) % 10 + least(v_p_ranks[2], 10) % 10) % 10;
  v_bt := (least(v_b_ranks[1], 10) % 10 + least(v_b_ranks[2], 10) % 10) % 10;

  -- Naturals (8/9) stand pat; otherwise the tableau decides the thirds.
  if v_pt < 8 and v_bt < 8 then
    if v_pt <= 5 then
      c_suit := public.tcg_rand_int(4) - 1;
      c_rank := public.tcg_rand_int(13);
      v_p3v := least(c_rank, 10) % 10;
      v_p_suits := v_p_suits || c_suit; v_p_ranks := v_p_ranks || c_rank;
      v_pt := (v_pt + v_p3v) % 10;
      v_p3 := true;
    end if;

    if not v_p3 then
      if v_bt <= 5 then
        c_suit := public.tcg_rand_int(4) - 1;
        c_rank := public.tcg_rand_int(13);
        v_b_suits := v_b_suits || c_suit; v_b_ranks := v_b_ranks || c_rank;
        v_bt := (v_bt + least(c_rank, 10) % 10) % 10;
      end if;
    elsif (v_bt <= 2)
       or (v_bt = 3 and v_p3v <> 8)
       or (v_bt = 4 and v_p3v between 2 and 7)
       or (v_bt = 5 and v_p3v between 4 and 7)
       or (v_bt = 6 and v_p3v in (6, 7)) then
      c_suit := public.tcg_rand_int(4) - 1;
      c_rank := public.tcg_rand_int(13);
      v_b_suits := v_b_suits || c_suit; v_b_ranks := v_b_ranks || c_rank;
      v_bt := (v_bt + least(c_rank, 10) % 10) % 10;
    end if;
  end if;

  v_winner := case when v_pt > v_bt then 'player' when v_bt > v_pt then 'banker' else 'tie' end;

  -- Total payout (stake included), casino-standard prices.
  v_payout := case
    when v_side = v_winner and v_side = 'player' then p_points * 2
    when v_side = v_winner and v_side = 'banker' then p_points + floor(p_points * 0.95)::bigint
    when v_side = v_winner and v_side = 'tie' then p_points * 9
    when v_winner = 'tie' and v_side in ('player', 'banker') then p_points  -- push: stake back
    else 0
  end;
  v_result := case when v_payout > p_points then 'win' when v_payout = p_points then 'push' else 'lose' end;
  v_won := v_payout >= p_points;

  if v_payout > 0 then
    perform public.tcg_payout_points(v_uid, v_payout, 'baccarat', p_idem, 'baccarat ' || v_result);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('suit', s, 'rank', r) order by ord), '[]'::jsonb)
    into v_player_hand
    from unnest(v_p_suits, v_p_ranks) with ordinality as u(s, r, ord);
  select coalesce(jsonb_agg(jsonb_build_object('suit', s, 'rank', r) order by ord), '[]'::jsonb)
    into v_banker_hand
    from unnest(v_b_suits, v_b_ranks) with ordinality as u(s, r, ord);

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'baccarat',
    'bet_side', v_side, 'winner', v_winner, 'result', v_result, 'won', v_won,
    'player_hand', v_player_hand, 'banker_hand', v_banker_hand,
    'player_total', v_pt, 'banker_total', v_bt,
    'stake_value', p_points, 'payout_points', v_payout,
    'profit_points', v_payout - p_points
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'baccarat', p_idem, p_points, p_points, 0, v_payout, v_payout, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- =====================================================================
-- 4) Lootbox tables — แอดมินสร้าง/แก้กล่องและไอเทมได้ทั้งหมดจากหลังบ้าน
-- =====================================================================
create table if not exists public.tcg_loot_boxes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  image_url text not null default '',
  description text not null default '',
  price_points bigint not null check (price_points >= 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tcg_loot_items (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references public.tcg_loot_boxes(id) on delete cascade,
  name text not null,
  image_url text not null default '',
  rarity text not null default 'common',
  weight int not null check (weight > 0),
  value_points bigint not null check (value_points >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists tcg_loot_items_box_idx on public.tcg_loot_items(box_id, sort_order);

alter table public.tcg_loot_boxes enable row level security;
alter table public.tcg_loot_items enable row level security;

drop policy if exists "loot_boxes_public_read" on public.tcg_loot_boxes;
create policy "loot_boxes_public_read" on public.tcg_loot_boxes
  for select using (is_active or public.tcg_is_admin());
drop policy if exists "loot_boxes_admin_write" on public.tcg_loot_boxes;
create policy "loot_boxes_admin_write" on public.tcg_loot_boxes
  for all using (public.tcg_is_admin()) with check (public.tcg_is_admin());

drop policy if exists "loot_items_public_read" on public.tcg_loot_items;
create policy "loot_items_public_read" on public.tcg_loot_items
  for select using (
    exists (select 1 from public.tcg_loot_boxes b where b.id = box_id and (b.is_active or public.tcg_is_admin()))
  );
drop policy if exists "loot_items_admin_write" on public.tcg_loot_items;
create policy "loot_items_admin_write" on public.tcg_loot_items
  for all using (public.tcg_is_admin()) with check (public.tcg_is_admin());

grant select on public.tcg_loot_boxes, public.tcg_loot_items to anon, authenticated;
grant insert, update, delete on public.tcg_loot_boxes, public.tcg_loot_items to authenticated;

-- =====================================================================
-- 5) Open a box — หักราคาเปิด → สุ่มตามน้ำหนัก → เครดิตมูลค่าไอเทมคืนทันที
-- =====================================================================
create or replace function public.tcg_loot_open(
  p_box_id uuid,
  p_idem text,
  p_legal_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid;
  v_box public.tcg_loot_boxes;
  v_detail jsonb;
  v_total_weight bigint;
  v_roll bigint;
  v_cursor bigint := 0;
  v_item public.tcg_loot_items;
  r record;
  v_won boolean;
begin
  v_uid := public.tcg_game_guard('lootbox', 'lootbox_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':lootbox:' || p_idem, 0));

  select detail into v_detail from public.tcg_game_rounds
    where user_id = v_uid and game = 'lootbox' and idempotency_key = p_idem;
  if found then
    return v_detail || jsonb_build_object('replayed', true,
      'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
  end if;

  select * into v_box from public.tcg_loot_boxes where id = p_box_id;
  if not found or not v_box.is_active then raise exception 'BOX_NOT_FOUND' using errcode = '22023'; end if;

  select coalesce(sum(weight), 0) into v_total_weight
    from public.tcg_loot_items where box_id = v_box.id;
  if v_total_weight <= 0 then raise exception 'BOX_EMPTY' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}'::uuid[], v_box.price_points, 'lootbox', p_idem);

  -- Weighted draw over the pool in display order.
  v_roll := public.tcg_rand_int(v_total_weight::int);
  for r in
    select * from public.tcg_loot_items where box_id = v_box.id order by sort_order, created_at
  loop
    v_cursor := v_cursor + r.weight;
    if v_roll <= v_cursor then
      v_item := r;
      exit;
    end if;
  end loop;
  if v_item.id is null then
    select * into v_item from public.tcg_loot_items
     where box_id = v_box.id order by sort_order desc, created_at desc limit 1;
  end if;

  v_won := v_item.value_points >= v_box.price_points;
  if v_item.value_points > 0 then
    perform public.tcg_payout_points(v_uid, v_item.value_points, 'lootbox', p_idem, 'lootbox ' || v_item.name);
  end if;

  v_detail := jsonb_build_object(
    'ok', true, 'game', 'lootbox',
    'box_id', v_box.id, 'box_slug', v_box.slug, 'box_name', v_box.name,
    'item', jsonb_build_object(
      'id', v_item.id, 'name', v_item.name, 'image_url', v_item.image_url,
      'rarity', v_item.rarity, 'value_points', v_item.value_points
    ),
    'stake_value', v_box.price_points,
    'payout_points', v_item.value_points,
    'profit_points', v_item.value_points - v_box.price_points,
    'won', v_won
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
    cards_in, payout_points, payout_value, won, detail)
  values (v_uid, 'lootbox', p_idem, v_box.price_points, v_box.price_points, 0,
    v_item.value_points, v_item.value_points, v_won, v_detail)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_detail || jsonb_build_object(
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

-- =====================================================================
-- 6) Sample box — กล่องอัญมณี (Gem Vault) ตัวอย่าง 1 กล่อง 12 ไอเทม
--    น้ำหนักรวม 1,550 หน่วย · คืนทุนเฉลี่ย ≈ 93.9% ของราคาเปิด 250 พอยต์
-- =====================================================================
insert into public.tcg_loot_boxes(slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'gem-vault', 'กล่องอัญมณี', '/games/lootbox.jpg',
  'เปิดลุ้นอัญมณีล้ำค่า ตั้งแต่เศษหินอ่อนยันไดมอนด์เม็ดงาม ไอเทมที่ได้แลกเป็นพอยต์เข้ากระเป๋าทันที',
  250, true, 0
)
on conflict (slug) do nothing;

insert into public.tcg_loot_items(box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, v.name, v.img, v.rarity, v.weight, v.value, v.ord
  from public.tcg_loot_boxes b
  cross join (values
    ('เศษหินอ่อน',   '/games/gems/shard.png',      'common',    300,   90,  0),
    ('ควอตซ์',       '/games/gems/quartz.png',     'common',    260,  110,  1),
    ('โกเมน',        '/games/gems/garnet.png',     'rare',      220,  140,  2),
    ('อะความารีน',   '/games/gems/aquamarine.png', 'rare',      200,  170,  3),
    ('อเมทิสต์',     '/games/gems/amethyst.png',   'epic',      160,  220,  4),
    ('ซิทริน',       '/games/gems/citrine.png',    'epic',      140,  260,  5),
    ('โอปอล',        '/games/gems/opal.png',       'legendary', 110,  340,  6),
    ('โทแพซ',        '/games/gems/topaz.png',      'legendary',  70,  450,  7),
    ('ทับทิม',       '/games/gems/ruby.png',       'mythic',     36,  700,  8),
    ('ไพลิน',        '/games/gems/sapphire.png',   'mythic',     28,  900,  9),
    ('มรกต',         '/games/gems/emerald.png',    'mythic',     16, 1400, 10),
    ('ไดมอนด์',      '/games/gems/diamond.png',    'secret',     10, 3000, 11)
  ) as v(name, img, rarity, weight, value, ord)
 where b.slug = 'gem-vault'
   and not exists (select 1 from public.tcg_loot_items i where i.box_id = b.id);
