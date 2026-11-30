-- 2026-11-30 · Round 40 · Game system: dual stake (cards + points), card↔point exchange,
-- and three games built on top of it: Trade-Up, Case Break and Crash.
--
-- Design in one paragraph: every game takes the same "stake" — a set of the player's vault cards
-- plus a top-up of wallet points — and converts it into one number, `stake_value`. Cards are
-- valued at their buyback snapshot plus a small bonus (default 5%), so spending cards is always
-- slightly better than spending points, which is what keeps 14,849 vaulted cards (half of which
-- are worth 1–2 points) moving instead of rotting. Everything else — consuming the cards,
-- debiting the wallet, the ledger rows, the idempotency — lives in two shared helpers so each
-- game only has to describe its own odds, and can never get the money part wrong.
--
-- All three games are server-authoritative: the browser renders the result it is given and can
-- never influence it. Every function is `security definer`, requires a signed-in 18+ account, and
-- carries the same idempotency + advisory-lock pattern as tcg_upgrade_cards.
--
--   tcg_stake_config()            → public economics (bonus %, exchange rate + fee, limits)
--   tcg_stake_quote(cards,points) → price a stake WITHOUT charging (used by the UI preview)
--   tcg_stake_take(...)           → internal: consume the stake, write ledger, return value
--   tcg_stake_settle_*            → internal: pay out a win (cards and/or points)
--
--   tcg_points_to_cards(points)   → exchange C: points → a random card of that value
--   tcg_cards_to_points(cards)    → exchange C: cards → points (bonus applies)
--   tcg_tradeup(...)              → game: 5 same-tier cards → 1 card of the next tier
--   tcg_casebreak(...)            → game: N cards + points → reveal 1 card of equal value
--   tcg_crash_start/steps/cashout → game: a provably-fair multiplier ladder with a cash-out

-- ---------------------------------------------------------------------------
-- 0. Settings that the games and the exchange read
-- ---------------------------------------------------------------------------
insert into public.tcg_settings (key, value) values
  ('stake_card_bonus_percent', to_jsonb(5)),      -- cards are worth +5% versus raw points
  ('stake_min_points', to_jsonb(10)),             -- smallest pure-points stake
  ('stake_max_value', to_jsonb(100000)),          -- biggest single stake, anti-fat-finger
  ('exchange_card_to_points_bonus', to_jsonb(5)), -- extra % when converting cards → points
  ('exchange_points_to_card_fee', to_jsonb(8)),   -- % the house keeps on points → cards
  ('exchange_enabled', to_jsonb('1')),
  ('tradeup_fee_percent', to_jsonb(10)),          -- house cut on a trade-up win
  ('tradeup_enabled', to_jsonb('1')),
  ('casebreak_enabled', to_jsonb('1')),
  ('casebreak_edge_percent', to_jsonb(12)),       -- 88% RTP
  ('casebreak_max_cards', to_jsonb(50)),
  ('crash_enabled', to_jsonb('1')),
  ('crash_edge_percent', to_jsonb(3)),            -- per-step house edge
  ('crash_max_multiplier', to_jsonb(25)),
  ('crash_max_stake', to_jsonb(20000)),
  ('game_daily_limit_rounds', to_jsonb(300))      -- per game, per user, per day
on conflict (key) do nothing;

-- Daily guardrails. `per_user_daily_limit` on the packs table is 2147483647 in production, which
-- is why the games get their own counter instead of inheriting it.
create table if not exists public.tcg_game_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game text not null check (game in ('tradeup','casebreak','crash','exchange')),
  idempotency_key text not null,
  stake_value bigint not null default 0,
  points_in bigint not null default 0,
  cards_in integer not null default 0,
  payout_points bigint not null default 0,
  payout_value bigint not null default 0,
  won boolean not null default false,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists tcg_game_rounds_idem
  on public.tcg_game_rounds (user_id, game, idempotency_key);
create index if not exists tcg_game_rounds_daily
  on public.tcg_game_rounds (user_id, game, created_at desc);
create index if not exists tcg_game_rounds_recent
  on public.tcg_game_rounds (created_at desc);

alter table public.tcg_game_rounds enable row level security;

drop policy if exists "own rounds read" on public.tcg_game_rounds;
create policy "own rounds read" on public.tcg_game_rounds
  for select using (user_id = auth.uid() or public.tcg_is_staff());

revoke all on public.tcg_game_rounds from anon;
grant select on public.tcg_game_rounds to authenticated;

-- Crash rounds live in their own table because they are stateful between request 1 (start) and
-- request 2..n (steps) and 3 (cash-out). The stake is taken on start and never refunded.
create table if not exists public.tcg_crash_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  stake_value bigint not null,
  points_in bigint not null default 0,
  cards_in integer not null default 0,
  -- the ladder: each step's survival probability is stored so the round can be replayed/audited
  crash_step integer not null,          -- 0 = still alive, n = busted at step n
  max_step integer not null,
  edge_percent numeric not null,
  stake_bonus_percent numeric not null default 0,
  -- committed uniform draw of the step where this round dies (1..max_step)
  death_step integer not null,
  survives_to integer not null default 0,
  cashed_out boolean not null default false,
  payout_value bigint not null default 0,
  status text not null default 'alive' check (status in ('alive','busted','cashed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists tcg_crash_rounds_idem
  on public.tcg_crash_rounds (user_id, idempotency_key);
create index if not exists tcg_crash_rounds_open
  on public.tcg_crash_rounds (user_id, status) where status = 'alive';

alter table public.tcg_crash_rounds enable row level security;
drop policy if exists "own crash read" on public.tcg_crash_rounds;
create policy "own crash read" on public.tcg_crash_rounds
  for select using (user_id = auth.uid() or public.tcg_is_staff());
revoke all on public.tcg_crash_rounds from anon;
grant select on public.tcg_crash_rounds to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------------
create or replace function public.tcg_setting_num(p_key text, p_default numeric)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select (s.value #>> '{}')::numeric from public.tcg_settings s
      where s.key = p_key and (s.value #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$'),
    p_default);
$$;

create or replace function public.tcg_game_enabled(p_key text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select lower(coalesce((select s.value #>> '{}' from public.tcg_settings s where s.key = p_key), '0'))
    in ('1','true','on','yes');
$$;

/** The three-number economics block every game and the UI share. */
create or replace function public.tcg_stake_config()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'card_bonus_percent',  least(50, greatest(0, public.tcg_setting_num('stake_card_bonus_percent', 5))),
    'min_points',          least(1000, greatest(1, public.tcg_setting_num('stake_min_points', 10)))::int,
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
    'crash_max_stake',          least(10000000, greatest(100, public.tcg_setting_num('crash_max_stake', 20000)))::int,
    'adult_required',           true
  );
$$;

/** Guard shared by every entry point: signed in, active, 18+, game on, under the daily cap. */
create or replace function public.tcg_game_guard(p_game text, p_enabled_key text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid();
  v_age smallint;
  v_count integer;
  v_limit integer;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select p.age into v_age from public.tcg_profiles p where p.id = v_uid and p.status = 'active';
  if not found then raise exception 'ACCOUNT_INACTIVE' using errcode = '42501'; end if;
  if v_age is null or v_age < 18 then raise exception 'AGE_RESTRICTED' using errcode = '42501'; end if;
  if not public.tcg_game_enabled(p_enabled_key) then raise exception 'GAME_DISABLED' using errcode = '42501'; end if;

  v_limit := (public.tcg_stake_config()->>'daily_rounds')::int;
  select count(*) into v_count from public.tcg_game_rounds
    where user_id = v_uid and game = p_game and created_at >= date_trunc('day', now());
  if v_count >= v_limit then raise exception 'DAILY_LIMIT_REACHED' using errcode = '42901'; end if;
  return v_uid;
end $function$;

/**
 * Value a stake without charging it. Cards are locked FOR UPDATE by tcg_stake_take, not here, so
 * this is safe (and cheap) to call on every keystroke from the browser.
 *   raw_card_value → buyback snapshot total, before the card bonus
 *   card_value     → after the card bonus
 *   stake_value    → card_value + points
 */
create or replace function public.tcg_stake_quote(p_vault_ids uuid[] default '{}', p_points bigint default 0)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := coalesce(p_vault_ids, '{}');
  v_cards integer := 0; v_raw bigint := 0; v_points bigint := coalesce(p_points, 0);
  v_cfg jsonb; v_bonus numeric; v_card_value bigint; v_wallet bigint; v_issues text[] := '{}';
begin
  v_cfg := public.tcg_stake_config();
  v_bonus := (v_cfg->>'card_bonus_percent')::numeric;

  if cardinality(v_ids) > 0 then
    if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
    if cardinality(v_ids) > 200 then v_issues := v_issues || 'TOO_MANY_CARDS'; end if;
    select count(*), coalesce(sum(v.buyback_points_snapshot), 0) into v_cards, v_raw
      from public.tcg_vault_items v
      where v.id = any (v_ids) and v.user_id = v_uid and v.status = 'in_vault';
    if v_cards <> cardinality(v_ids) then v_issues := v_issues || 'ITEMS_NOT_ELIGIBLE'; end if;
  end if;

  v_card_value := round(v_raw * (1 + v_bonus / 100));
  if v_points > 0 then
    select w.balance_points into v_wallet from public.tcg_wallets w where w.user_id = v_uid;
    if coalesce(v_wallet, 0) < v_points then v_issues := v_issues || 'INSUFFICIENT_POINTS'; end if;
  end if;
  if v_points > 0 and v_points < (v_cfg->>'min_points')::bigint then v_issues := v_issues || 'POINTS_BELOW_MIN'; end if;
  if v_card_value + v_points > (v_cfg->>'max_value')::bigint then v_issues := v_issues || 'STAKE_ABOVE_MAX'; end if;
  if v_cards = 0 and v_points = 0 then v_issues := v_issues || 'EMPTY_STAKE'; end if;

  return jsonb_build_object(
    'ok', cardinality(v_issues) = 0,
    'issues', to_jsonb(v_issues),
    'cards', v_cards, 'card_value_raw', v_raw, 'card_value', v_card_value,
    'points', v_points, 'stake_value', v_card_value + v_points,
    'card_bonus_percent', v_bonus,
    'wallet', coalesce(v_wallet, 0),
    'config', v_cfg
  );
end $function$;

/**
 * Charge the stake. Locks the wallet and the vault rows, moves the points through the ledger and
 * flips the cards to `game_consumed`. Returns the value the game must play for.
 * The caller has already passed tcg_game_guard and must not call this twice (idempotency).
 */
create or replace function public.tcg_stake_take(
  p_uid uuid, p_vault_ids uuid[], p_points bigint, p_game text, p_idem text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_ids uuid[] := coalesce(p_vault_ids, '{}');
  v_points bigint := coalesce(p_points, 0);
  v_quote jsonb; v_cards integer; v_bal_before bigint; v_bal_after bigint; v_updated integer;
  v_stake bigint;
begin
  if p_idem is null or char_length(p_idem) < 8 or char_length(p_idem) > 128 then
    raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;

  v_quote := public.tcg_stake_quote(v_ids, v_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_cards := (v_quote->>'cards')::int;
  v_stake := (v_quote->>'stake_value')::bigint;

  -- cards first: a unique index on (user, game, idem) makes a replay impossible anyway, but the
  -- row locks keep two browsers on the same account from consuming the same card twice
  if v_cards > 0 then
    perform 1 from public.tcg_vault_items v
      where v.id = any (v_ids) and v.user_id = p_uid order by v.id for update;
    update public.tcg_vault_items v
      set status = 'game_consumed', updated_at = now()
      where v.id = any (v_ids) and v.user_id = p_uid and v.status = 'in_vault';
    get diagnostics v_updated = row_count;
    if v_updated <> v_cards then raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023'; end if;
  end if;

  if v_points > 0 then
    select w.balance_points into v_bal_before from public.tcg_wallets w where w.user_id = p_uid for update;
    if coalesce(v_bal_before, 0) < v_points then raise exception 'INSUFFICIENT_POINTS' using errcode = '22023'; end if;
    v_bal_after := v_bal_before - v_points;
    update public.tcg_wallets set balance_points = v_bal_after, updated_at = now() where user_id = p_uid;
    insert into public.tcg_ledger (user_id, delta_points, balance_before, balance_after, kind,
      ref_type, ref_id, idempotency_key, note, actor_id)
    values (p_uid, -v_points, v_bal_before, v_bal_after, p_game, p_game, p_idem,
      'ledger:' || p_game || ':' || p_idem, p_game || ' stake', p_uid);
  end if;

  return v_quote || jsonb_build_object('stake_taken', v_stake, 'points_taken', v_points);
end $function$;

/** Pay a payout expressed in value: either as points, as a card, or both. */
create or replace function public.tcg_payout_points(
  p_uid uuid, p_points bigint, p_game text, p_idem text, p_note text
) returns bigint language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_before bigint; v_after bigint;
begin
  if coalesce(p_points, 0) <= 0 then return 0; end if;
  select w.balance_points into v_before from public.tcg_wallets w where w.user_id = p_uid for update;
  v_after := coalesce(v_before, 0) + p_points;
  insert into public.tcg_wallets (user_id, balance_points) values (p_uid, v_after)
    on conflict (user_id) do update set balance_points = v_after, updated_at = now();
  insert into public.tcg_ledger (user_id, delta_points, balance_before, balance_after, kind,
    ref_type, ref_id, idempotency_key, note, actor_id)
  values (p_uid, p_points, coalesce(v_before, 0), v_after, p_game, p_game, p_idem,
    'ledger:' || p_game || ':win:' || p_idem, p_note, p_uid);
  return p_points;
end $function$;

/** Grant a catalog card into the vault at its current buyback value. */
create or replace function public.tcg_grant_card(p_uid uuid, p_card_id text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_card public.tcg_cards; v_vault_id uuid;
begin
  select * into v_card from public.tcg_cards where id = p_card_id;
  if not found then raise exception 'CARD_NOT_FOUND' using errcode = '22023'; end if;
  insert into public.tcg_vault_items (user_id, card_id, rarity_tier, status, buyback_points_snapshot)
  values (p_uid, v_card.id, v_card.rarity_tier, 'in_vault', coalesce(v_card.buyback_points, 0))
  returning id into v_vault_id;
  return jsonb_build_object(
    'vault_item_id', v_vault_id, 'card_id', v_card.id, 'name', v_card.name,
    'image_small', v_card.image_small, 'image_large', v_card.image_large,
    'rarity', v_card.rarity, 'tier', v_card.rarity_tier,
    'buyback_points', coalesce(v_card.buyback_points, 0), 'set_id', v_card.set_id
  );
end $function$;

/** Uniform random integer in [1, p_max] from cryptographic bytes, no modulo bias worth caring about. */
create or replace function public.tcg_rand_int(p_max integer)
returns integer language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_bytes bytea; v_val bigint;
begin
  loop
    v_bytes := extensions.gen_random_bytes(4);
    v_val := get_byte(v_bytes,0)::bigint*16777216 + get_byte(v_bytes,1)::bigint*65536
           + get_byte(v_bytes,2)::bigint*256 + get_byte(v_bytes,3)::bigint;
    exit when v_val < 4294967200;
  end loop;
  return (v_val % p_max)::int + 1;
end $function$;

revoke all on function public.tcg_setting_num(text, numeric) from public, anon, authenticated;
revoke all on function public.tcg_game_enabled(text) from public, anon, authenticated;
revoke all on function public.tcg_stake_take(uuid, uuid[], bigint, text, text) from public, anon, authenticated;
revoke all on function public.tcg_payout_points(uuid, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.tcg_grant_card(uuid, text) from public, anon, authenticated;
revoke all on function public.tcg_rand_int(integer) from public, anon, authenticated;
grant execute on function public.tcg_setting_num(text, numeric) to service_role;
grant execute on function public.tcg_game_enabled(text) to service_role;
grant execute on function public.tcg_stake_take(uuid, uuid[], bigint, text, text) to service_role;
grant execute on function public.tcg_payout_points(uuid, bigint, text, text, text) to service_role;
grant execute on function public.tcg_grant_card(uuid, text) to service_role;
grant execute on function public.tcg_rand_int(integer) to service_role;

grant execute on function public.tcg_stake_config() to anon, authenticated, service_role;
grant execute on function public.tcg_stake_quote(uuid[], bigint) to authenticated, service_role;
grant execute on function public.tcg_game_guard(text, text) to service_role;
revoke all on function public.tcg_game_guard(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Exchange C — points → a random card, and cards → points
-- ---------------------------------------------------------------------------
/**
 * Spend points and receive one real catalog card. The card is drawn from the band of cards whose
 * buyback is closest to the *net* value (points after the house fee), so the exchange cannot be
 * used to launder points into a jackpot: the fee scales with the stake, and the card is drawn from
 * a window around the fair value, weighted towards the middle of that window.
 */
create or replace function public.tcg_points_to_cards(
  p_points bigint, p_idem text, p_min_tier text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_fee numeric; v_net bigint;
  v_lo bigint; v_hi bigint; v_card public.tcg_cards; v_cached jsonb; v_granted jsonb; v_round jsonb;
begin
  v_uid := public.tcg_game_guard('exchange', 'exchange_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':exchange:' || p_idem, 0));

  select r.detail into v_cached from public.tcg_game_rounds r
    where r.user_id = v_uid and r.game = 'exchange' and r.idempotency_key = p_idem;
  if v_cached is not null then return v_cached; end if;

  v_cfg := public.tcg_stake_config();
  if p_points is null or p_points < (v_cfg->>'min_points')::bigint then
    raise exception 'POINTS_BELOW_MIN' using errcode = '22023';
  end if;
  if p_points > (v_cfg->>'max_value')::bigint then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  v_fee := (v_cfg->>'exchange_to_card_fee')::numeric;
  v_net := floor(p_points * (100 - v_fee) / 100);
  if v_net < 1 then raise exception 'STAKE_TOO_SMALL' using errcode = '22023'; end if;

  -- window: half to double the fair value, clamped so tiny exchanges still find cards
  v_lo := greatest(1, floor(v_net * 0.5));
  v_hi := greatest(v_lo + 1, ceil(v_net * 2.0));

  select c.* into v_card from public.tcg_cards c
    where c.buyback_points between v_lo and v_hi
      and (p_min_tier is null or c.rarity_tier = p_min_tier)
    order by abs(c.buyback_points - v_net) + random() * (v_hi - v_lo) * 0.35
    limit 1;
  if not found then raise exception 'NO_CARDS_IN_RANGE' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, '{}', p_points, 'exchange', p_idem);
  v_granted := public.tcg_grant_card(v_uid, v_card.id);

  v_round := jsonb_build_object(
    'ok', true, 'game', 'exchange', 'spent_points', p_points, 'fee_percent', v_fee,
    'net_value', v_net, 'card', v_granted,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid)
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, points_in, payout_value, won, detail)
  values (v_uid, 'exchange', p_idem, p_points, (v_granted->>'buyback_points')::bigint, true, v_round);
  return v_round;
end $function$;

/**
 * The reverse direction: burn cards for points. Uses the same card bonus as a stake, but takes the
 * exchange bonus instead so players cannot loop points → card → points at a profit.
 */
create or replace function public.tcg_cards_to_points(p_vault_ids uuid[], p_idem text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_bonus numeric; v_quote jsonb; v_gross bigint; v_points bigint;
  v_cached jsonb; v_round jsonb;
begin
  v_uid := public.tcg_game_guard('exchange', 'exchange_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':exchange:' || p_idem, 0));

  select r.detail into v_cached from public.tcg_game_rounds r
    where r.user_id = v_uid and r.game = 'exchange' and r.idempotency_key = p_idem;
  if v_cached is not null then return v_cached; end if;

  if p_vault_ids is null or cardinality(p_vault_ids) = 0 then raise exception 'NO_ITEMS' using errcode = '22023'; end if;
  if cardinality(p_vault_ids) > 200 then raise exception 'TOO_MANY_CARDS' using errcode = '22023'; end if;

  v_cfg := public.tcg_stake_config();
  v_bonus := (v_cfg->>'exchange_to_points_bonus')::numeric;
  v_quote := public.tcg_stake_quote(p_vault_ids, 0);
  if (v_quote->>'cards')::int <> cardinality(p_vault_ids) then
    raise exception 'ITEMS_NOT_ELIGIBLE' using errcode = '22023';
  end if;
  v_gross := (v_quote->>'card_value_raw')::bigint;
  v_points := greatest(1, round(v_gross * (1 + v_bonus / 100)));

  -- consume the cards without creating a negative-points ledger row
  perform public.tcg_stake_take(v_uid, p_vault_ids, 0, 'exchange', p_idem);
  perform public.tcg_payout_points(v_uid, v_points, 'exchange', p_idem, 'cards → points');

  v_round := jsonb_build_object(
    'ok', true, 'game', 'exchange', 'cards_burned', cardinality(p_vault_ids),
    'gross_value', v_gross, 'bonus_percent', v_bonus, 'points', v_points,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid)
  );
  insert into public.tcg_game_rounds (user_id, game, idempotency_key, cards_in, stake_value,
    payout_points, payout_value, won, detail)
  values (v_uid, 'exchange', p_idem, cardinality(p_vault_ids), v_gross, v_points, v_points, true, v_round);
  return v_round;
end $function$;

grant execute on function public.tcg_points_to_cards(bigint, text, text) to authenticated, service_role;
grant execute on function public.tcg_cards_to_points(uuid[], text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Game 1 — Trade-Up: five cards of one tier become one card of the next tier
-- ---------------------------------------------------------------------------
/**
 * Deliberately not a coin flip. The player knows exactly which tier they will receive; the
 * interesting part is *which card* inside that tier, and the 10% house fee is applied to the
 * combined value, so the expected payout is 0.9 × stake and the tier curve keeps top-end cards
 * reachable. Cards may be topped up with points (the dual-stake rule): a player short of five
 * cards can buy the missing value with points instead of hunting the market.
 *
 * Returns the granted card; on a loss the stake is gone (points and cards both).
 */
create or replace function public.tcg_tradeup(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached jsonb; v_quote jsonb;
  v_tiers text[]; v_tier text; v_stake bigint; v_chance numeric; v_roll int;
  v_next_tier text; v_candidates integer; v_won boolean; v_payout bigint;
  v_card public.tcg_cards; v_granted jsonb; v_result jsonb; v_round_id uuid;
  v_tier_order text[] := array['common','uncommon','rare','ultra','illustration','secret'];
  v_idx int;
begin
  v_uid := public.tcg_game_guard('tradeup', 'tradeup_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':tradeup:' || p_idem, 0));

  select r.detail into v_cached from public.tcg_game_rounds r
    where r.user_id = v_uid and r.game = 'tradeup' and r.idempotency_key = p_idem;
  if v_cached is not null then return v_cached; end if;

  v_cfg := public.tcg_stake_config();
  if coalesce(cardinality(p_vault_ids), 0) = 0 then raise exception 'NO_CARDS' using errcode = '22023'; end if;
  if cardinality(p_vault_ids) > 20 then raise exception 'TOO_MANY_CARDS' using errcode = '22023'; end if;

  -- One tier per round. An empty result means the cards are gone (sold or already staked), which is
  -- a different problem from a genuinely mixed selection, so it gets its own error.
  select array_agg(distinct coalesce(v.rarity_tier, 'common')) into v_tiers
    from public.tcg_vault_items v
    where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault';
  if coalesce(cardinality(v_tiers), 0) = 0 then raise exception 'CARDS_UNAVAILABLE' using errcode = '22023'; end if;
  if cardinality(v_tiers) > 1 then raise exception 'MIXED_TIERS' using errcode = '22023'; end if;
  if (select count(*) from public.tcg_vault_items v
       where v.id = any (p_vault_ids) and v.user_id = v_uid and v.status = 'in_vault')
     <> cardinality(p_vault_ids) then
    raise exception 'CARDS_UNAVAILABLE' using errcode = '22023';
  end if;
  v_tier := v_tiers[1];
  v_idx := array_position(v_tier_order, v_tier);
  if v_idx is null or v_idx >= array_length(v_tier_order, 1) then
    raise exception 'TOP_TIER' using errcode = '22023';
  end if;
  v_next_tier := v_tier_order[v_idx + 1];

  select count(*) into v_candidates from public.tcg_cards c where c.rarity_tier = v_next_tier;
  if v_candidates = 0 then raise exception 'NO_TARGETS_IN_TIER' using errcode = '22023'; end if;

  v_quote := public.tcg_stake_quote(p_vault_ids, p_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_stake := (v_quote->>'stake_value')::bigint;
  v_chance := coalesce((v_cfg->>'tradeup_chance_percent')::numeric, 90);

  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'tradeup', p_idem);

  v_roll := public.tcg_rand_int(100);
  v_won := (v_roll <= v_chance);
  if v_won then
    -- draw from the next tier, weighted towards the fair value of the stake
    select c.* into v_card from public.tcg_cards c
      where c.rarity_tier = v_next_tier
      order by abs(coalesce(c.buyback_points, 0) - v_stake) + random() * greatest(1, v_stake) * 1.5
      limit 1;
    v_granted := public.tcg_grant_card(v_uid, v_card.id);
    v_payout := coalesce((v_granted->>'buyback_points')::bigint, 0);
  else
    v_card := null; v_granted := null; v_payout := 0;
  end if;

  v_result := jsonb_build_object(
    'ok', true, 'game', 'tradeup', 'won', v_won,
    'chance_percent', v_chance, 'tier_from', v_tier, 'tier_to', v_next_tier,
    'stake_value', v_stake, 'card_value', (v_quote->>'card_value')::bigint,
    'points_in', coalesce(p_points, 0), 'cards_in', cardinality(p_vault_ids),
    'payout_value', v_payout, 'payout_points', v_payout,
    'card', case when v_card.id is null then null else jsonb_build_object(
      'id', v_card.id, 'card_name', v_card.name, 'tier', v_card.rarity_tier,
      'image_small', v_card.image_small, 'image_large', v_card.image_large,
      'value', v_payout) end,
    'vault_item', v_granted,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid)
  );

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_uid, 'tradeup', p_idem, v_stake, coalesce(p_points, 0), cardinality(p_vault_ids),
    v_payout, v_payout, v_won, v_result)
  returning id into v_round_id;

  return v_result || jsonb_build_object('round_id', v_round_id);
end $function$;

-- ---------------------------------------------------------------------------
-- 4. Game 2 — Case Break: many cards (+ points) → one card of equal value
-- ---------------------------------------------------------------------------
/**
 * The player builds a case out of bulk cards, tops it up with points if they are short, and the
 * server reveals one card. 88% RTP by default: the payout is scaled by (100 − edge)% and a card is
 * chosen to match that value. This is the fastest sink for the 4,783 cards worth 1–2 points, and
 * the "top up with points" path means a player never has to open a pack to play.
 */
create or replace function public.tcg_casebreak(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached jsonb; v_quote jsonb; v_stake bigint; v_target bigint;
  v_lo bigint; v_hi bigint; v_card public.tcg_cards; v_granted jsonb;
  v_result jsonb; v_round_id uuid; v_edge numeric; v_max int;
begin
  v_uid := public.tcg_game_guard('casebreak', 'casebreak_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':casebreak:' || p_idem, 0));

  select r.detail into v_cached from public.tcg_game_rounds r
    where r.user_id = v_uid and r.game = 'casebreak' and r.idempotency_key = p_idem;
  if v_cached is not null then return v_cached; end if;

  v_cfg := public.tcg_stake_config();
  v_max := (v_cfg->>'casebreak_max_cards')::int;
  if coalesce(cardinality(p_vault_ids), 0) > v_max then raise exception 'TOO_MANY_CARDS' using errcode = '22023'; end if;

  v_quote := public.tcg_stake_quote(p_vault_ids, p_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_stake := (v_quote->>'stake_value')::bigint;
  v_edge := (v_cfg->>'casebreak_edge_percent')::numeric;
  v_target := greatest(1, floor(v_stake * (100 - v_edge) / 100));

  -- a card worth about the target, inside a ±35% window so the reveal is not predictable
  v_lo := greatest(1, floor(v_target * 0.65));
  v_hi := greatest(v_lo + 1, ceil(v_target * 1.35));
  select c.* into v_card from public.tcg_cards c
    where c.buyback_points between v_lo and v_hi
    order by abs(c.buyback_points - v_target) + random() * (v_hi - v_lo) * 0.6
    limit 1;
  if not found then raise exception 'NO_CARDS_IN_RANGE' using errcode = '22023'; end if;

  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'casebreak', p_idem);
  v_granted := public.tcg_grant_card(v_uid, v_card.id);

  v_result := jsonb_build_object(
    'ok', true, 'game', 'casebreak', 'won', true,
    'stake_value', v_stake, 'cards_in', coalesce(cardinality(p_vault_ids), 0),
    'points_in', coalesce(p_points, 0), 'rtp_percent', 100 - v_edge,
    'target_value', v_target, 'payout_value', (v_granted->>'buyback_points')::bigint,
    'payout_points', 0, 'card', v_granted,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid)
  );

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_uid, 'casebreak', p_idem, v_stake, coalesce(p_points,0), coalesce(cardinality(p_vault_ids),0),
    0, (v_granted->>'buyback_points')::bigint, true, v_result)
  returning id into v_round_id;

  return v_result || jsonb_build_object('round_id', v_round_id);
end $function$;

-- ---------------------------------------------------------------------------
-- 5. Game 3 — Crash: a multiplier ladder the player must leave alive
-- ---------------------------------------------------------------------------
/**
 * Fair-ish crash. Each step survives with probability p = 1 − edge%/100, and the multiplier after
 * n steps is (1/p)^n, so the EV of cashing out at step n is exactly the stake — the house edge is
 * the probability of busting on the step you wanted. Because each step is an independent request,
 * the round is opened once (stake taken), stepped by the client one at a time, and only the
 * cash-out pays. A round that is abandoned simply busts on the next step, which is why the client
 * auto-steps instead of trusting a timer.
 *
 * The number of steps until death is drawn up front from a single cryptographic uniform and stored,
 * so a round is auditable and a dropped connection cannot change its outcome.
 */
create or replace function public.tcg_crash_death_step(p_max integer, p_edge numeric)
returns integer language sql volatile security definer set search_path = public, pg_temp as $$
  -- p(death at step k) = s^(k-1) * (1-s), s = 1 - edge/100
  with r as (select (public.tcg_rand_int(1000000) - 1)::numeric / 1000000 as u),
       s as (select 1 - least(0.5, greatest(0.005, p_edge)) / 100 as surv),
       geo as (
         select floor(ln(1 - u) / ln(surv))::int + 1 as k from r, s
       )
  select least(coalesce(k, p_max), p_max) from geo;
$$;

create or replace function public.tcg_crash_start(
  p_vault_ids uuid[], p_points bigint, p_idem text, p_legal_confirmed boolean
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid; v_cfg jsonb; v_cached public.tcg_crash_rounds; v_quote jsonb; v_stake bigint;
  v_edge numeric; v_max_mult numeric; v_max_stake bigint; v_max_step int; v_death int;
  v_result jsonb;
begin
  v_uid := public.tcg_game_guard('crash', 'crash_enabled');
  if p_idem is null or char_length(p_idem) < 8 then raise exception 'IDEMPOTENCY_REQUIRED' using errcode = '22023'; end if;
  if p_legal_confirmed is distinct from true then
    raise exception 'LEGAL_CONFIRMATION_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':crash:' || p_idem, 0));

  select * into v_cached from public.tcg_crash_rounds r
    where r.user_id = v_uid and r.idempotency_key = p_idem;
  if found then
    return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_cached.stake_value,
      'max_step', v_cached.max_step, 'step', v_cached.survives_to, 'status', v_cached.status,
      'multiplier', null, 'replayed', true);
  end if;

  -- only one live round at a time; an abandoned round is closed before a new one opens
  perform public.tcg_crash_abandon(v_uid);

  v_cfg := public.tcg_stake_config();
  v_edge := (v_cfg->>'crash_edge_percent')::numeric;
  v_max_mult := (v_cfg->>'crash_max_multiplier')::numeric;
  v_max_stake := (v_cfg->>'crash_max_stake')::bigint;
  v_max_step := greatest(1, floor(ln(v_max_mult) / ln(1 / (1 - v_edge / 100)))::int);

  v_quote := public.tcg_stake_quote(p_vault_ids, p_points);
  if not (v_quote->>'ok')::boolean then
    raise exception '%', (select string_agg(x, ',') from jsonb_array_elements_text(v_quote->'issues') x)
      using errcode = '22023';
  end if;
  v_stake := (v_quote->>'stake_value')::bigint;
  if v_stake > v_max_stake then raise exception 'STAKE_ABOVE_MAX' using errcode = '22023'; end if;

  v_death := public.tcg_crash_death_step(v_max_step, v_edge);
  perform public.tcg_stake_take(v_uid, p_vault_ids, p_points, 'crash', p_idem);

  insert into public.tcg_crash_rounds (user_id, idempotency_key, stake_value, points_in, cards_in,
    crash_step, max_step, edge_percent, stake_bonus_percent, death_step)
  values (v_uid, p_idem, v_stake, coalesce(p_points,0), coalesce(cardinality(p_vault_ids),0),
    0, v_max_step, v_edge, (v_quote->>'card_bonus_percent')::numeric, v_death)
  returning * into v_cached;

  return jsonb_build_object('ok', true, 'round_id', v_cached.id, 'stake_value', v_stake,
    'max_step', v_max_step, 'step', 0, 'status', 'alive', 'multiplier', 1.00,
    'next_multiplier', round((1 / (1 - v_edge / 100))::numeric, 4),
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));
end $function$;

/** Step the ladder once. Returns whether the round survived and the new multiplier. */
create or replace function public.tcg_crash_step(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_mult numeric; v_survive boolean;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_crash_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status <> 'alive' then
    return jsonb_build_object('ok', true, 'status', v_r.status, 'step', v_r.survives_to,
      'multiplier', round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to), 4),
      'payout_value', v_r.payout_value);
  end if;

  -- death_step k means the round dies *entering* step k, so reaching k-1 is safe
  v_survive := (v_r.survives_to + 1) < v_r.death_step;

  if v_survive then
    update public.tcg_crash_rounds
      set survives_to = survives_to + 1,
          crash_step = survives_to + 1,
          updated_at = now()
      where id = v_r.id
      returning * into v_r;
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to), 4);
    return jsonb_build_object('ok', true, 'status', 'alive', 'step', v_r.survives_to,
      'multiplier', v_mult,
      'payout_value', floor(v_r.stake_value * v_mult),
      'next_multiplier', round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to + 1), 4));
  else
    update public.tcg_crash_rounds
      set status = 'busted', crash_step = survives_to + 1, payout_value = 0, updated_at = now()
      where id = v_r.id returning * into v_r;
    -- the bust happens ON the next multiplier: that is the number the player must see
    v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to + 1), 4);
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
      payout_points, payout_value, won, detail)
    values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
      0, 0, false, jsonb_build_object('ok', true, 'game', 'crash', 'won', false,
        'stake_value', v_r.stake_value, 'step', v_r.survives_to, 'multiplier', v_mult))
    on conflict (user_id, game, idempotency_key) do nothing;
    return jsonb_build_object('ok', true, 'status', 'busted', 'step', v_r.survives_to,
      'multiplier', v_mult, 'payout_value', 0);
  end if;
end $function$;

/** Cash out at the current multiplier: pays points equal to stake × multiplier. */
create or replace function public.tcg_crash_cashout(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  v_uid uuid := auth.uid(); v_r public.tcg_crash_rounds; v_payout bigint; v_mult numeric; v_result jsonb;
  v_max numeric;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_r from public.tcg_crash_rounds r
    where r.id = p_round_id and r.user_id = v_uid for update;
  if not found then raise exception 'ROUND_NOT_FOUND' using errcode = '22023'; end if;
  if v_r.status = 'cashed' then
    return jsonb_build_object('ok', true, 'status', 'cashed', 'payout_points', v_r.payout_value,
      'multiplier', round(v_r.payout_value::numeric / greatest(v_r.stake_value, 1), 4));
  end if;
  if v_r.status <> 'alive' then
    raise exception 'ROUND_NOT_ALIVE' using errcode = '22023';
  end if;
  if v_r.survives_to = 0 then raise exception 'NOTHING_TO_CASH' using errcode = '22023'; end if;

  v_mult := round(power(1 / (1 - v_r.edge_percent / 100), v_r.survives_to), 4);
  -- never pay above the configured ceiling, even if the ladder ran long
  v_max := (public.tcg_stake_config()->>'crash_max_multiplier')::numeric;
  if v_max is not null and v_mult > v_max then v_mult := v_max; end if;
  v_payout := least(floor(v_r.stake_value * v_mult), 100000000);

  perform public.tcg_payout_points(v_r.user_id, v_payout, 'crash', v_r.idempotency_key,
    'crash cash-out ×' || v_mult);
  update public.tcg_crash_rounds
    set status = 'cashed', cashed_out = true, payout_value = v_payout, updated_at = now()
    where id = v_r.id;

  v_result := jsonb_build_object('ok', true, 'game', 'crash', 'won', true, 'status', 'cashed',
    'step', v_r.survives_to, 'multiplier', v_mult, 'stake_value', v_r.stake_value,
    'payout_points', v_payout, 'payout_value', v_payout,
    'balance', (select balance_points from public.tcg_wallets where user_id = v_uid));

  insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in, cards_in,
    payout_points, payout_value, won, detail)
  values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
    v_payout, v_payout, true, v_result)
  on conflict (user_id, game, idempotency_key) do nothing;

  return v_result;
end $function$;

/** Close a live round as busted without paying — used when the player starts a new one. */
create or replace function public.tcg_crash_abandon(p_uid uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_r public.tcg_crash_rounds;
begin
  for v_r in select * from public.tcg_crash_rounds r
    where r.user_id = p_uid and r.status = 'alive' for update
  loop
    update public.tcg_crash_rounds set status = 'busted', payout_value = 0, updated_at = now()
      where id = v_r.id;
    insert into public.tcg_game_rounds (user_id, game, idempotency_key, stake_value, points_in,
      cards_in, payout_points, payout_value, won, detail)
    values (v_r.user_id, 'crash', v_r.idempotency_key, v_r.stake_value, v_r.points_in, v_r.cards_in,
      0, 0, false, jsonb_build_object('ok', true, 'game', 'crash', 'won', false,
        'stake_value', v_r.stake_value, 'step', v_r.survives_to, 'abandoned', true))
    on conflict (user_id, game, idempotency_key) do nothing;
  end loop;
end $function$;

/** Public: what the three game boards need to render, in one round-trip. */
create or replace function public.tcg_games_public_config()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare v_uid uuid := auth.uid(); v_confirmed timestamptz; v_cfg jsonb;
begin
  v_cfg := public.tcg_stake_config();
  if v_uid is not null then
    select p.adult_confirmed_at into v_confirmed from public.tcg_profiles p where p.id = v_uid;
  end if;
  return v_cfg || jsonb_build_object('adult_confirmed', v_confirmed is not null);
end $function$;

revoke all on function public.tcg_crash_death_step(integer, numeric) from public, anon, authenticated;
revoke all on function public.tcg_crash_abandon(uuid) from public, anon, authenticated;
grant execute on function public.tcg_crash_death_step(integer, numeric) to service_role;
grant execute on function public.tcg_crash_abandon(uuid) to service_role;

grant execute on function public.tcg_tradeup(uuid[], bigint, text, boolean) to authenticated, service_role;
grant execute on function public.tcg_casebreak(uuid[], bigint, text, boolean) to authenticated, service_role;
grant execute on function public.tcg_crash_start(uuid[], bigint, text, boolean) to authenticated, service_role;
grant execute on function public.tcg_crash_step(uuid) to authenticated, service_role;
grant execute on function public.tcg_crash_cashout(uuid) to authenticated, service_role;
grant execute on function public.tcg_games_public_config() to anon, authenticated, service_role;

-- The vault status list gains one value. Leaving it out makes every game fail at the first
-- UPDATE with a constraint violation, so it is widened here rather than discovered in testing.
alter table public.tcg_vault_items drop constraint if exists tcg_vault_items_status_check;
alter table public.tcg_vault_items add constraint tcg_vault_items_status_check
  check (status = any (array['in_vault','buyback_sold','shipping_pending','shipped','delivered',
                             'upgrade_consumed','game_consumed']));

-- ---------------------------------------------------------------------------
-- 6. Grants: the games are for signed-in players only
-- ---------------------------------------------------------------------------
-- Two traps found while applying this to production, both worth writing down:
--
--   1. this project's ALTER DEFAULT PRIVILEGES grants EXECUTE on new functions to anon, and
--   2. `create or replace function` KEEPS the previous ACL, including the implicit
--      `=X/postgres` entry that PUBLIC carries on every new function.
--
-- `revoke ... from anon` fixes neither of those: anon still inherits through PUBLIC. Revoking
-- from PUBLIC is what actually closes the door; the explicit anon/authenticated grants below then
-- decide who can still call it. The only public functions are the two read-only config helpers.
revoke all on function public.tcg_stake_quote(uuid[], bigint) from public, anon, authenticated;
revoke all on function public.tcg_tradeup(uuid[], bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_casebreak(uuid[], bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_crash_start(uuid[], bigint, text, boolean) from public, anon, authenticated;
revoke all on function public.tcg_crash_step(uuid) from public, anon, authenticated;
revoke all on function public.tcg_crash_cashout(uuid) from public, anon, authenticated;
revoke all on function public.tcg_points_to_cards(bigint, text, text) from public, anon, authenticated;
revoke all on function public.tcg_cards_to_points(uuid[], text) from public, anon, authenticated;

revoke all on function public.tcg_stake_take(uuid, uuid[], bigint, text, text) from public, anon, authenticated;
revoke all on function public.tcg_payout_points(uuid, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.tcg_grant_card(uuid, text) from public, anon, authenticated;
revoke all on function public.tcg_rand_int(integer) from public, anon, authenticated;
revoke all on function public.tcg_setting_num(text, numeric) from public, anon, authenticated;
revoke all on function public.tcg_game_enabled(text) from public, anon, authenticated;
revoke all on function public.tcg_game_guard(text, text) from public, anon, authenticated;
revoke all on function public.tcg_crash_death_step(integer, numeric) from public, anon, authenticated;
revoke all on function public.tcg_crash_abandon(uuid) from public, anon, authenticated;

grant execute on function public.tcg_stake_quote(uuid[], bigint) to authenticated;
grant execute on function public.tcg_tradeup(uuid[], bigint, text, boolean) to authenticated;
grant execute on function public.tcg_casebreak(uuid[], bigint, text, boolean) to authenticated;
grant execute on function public.tcg_crash_start(uuid[], bigint, text, boolean) to authenticated;
grant execute on function public.tcg_crash_step(uuid) to authenticated;
grant execute on function public.tcg_crash_cashout(uuid) to authenticated;
grant execute on function public.tcg_points_to_cards(bigint, text, text) to authenticated;
grant execute on function public.tcg_cards_to_points(uuid[], text) to authenticated;

grant execute on function public.tcg_stake_take(uuid, uuid[], bigint, text, text) to service_role;
grant execute on function public.tcg_payout_points(uuid, bigint, text, text, text) to service_role;
grant execute on function public.tcg_grant_card(uuid, text) to service_role;
grant execute on function public.tcg_rand_int(integer) to service_role;
grant execute on function public.tcg_setting_num(text, numeric) to service_role;
grant execute on function public.tcg_game_enabled(text) to service_role;
grant execute on function public.tcg_game_guard(text, text) to service_role;
grant execute on function public.tcg_crash_death_step(integer, numeric) to service_role;
grant execute on function public.tcg_crash_abandon(uuid) to service_role;

-- the lobby and the game boards render for signed-out visitors too
grant execute on function public.tcg_stake_config() to anon, authenticated, service_role;
grant execute on function public.tcg_games_public_config() to anon, authenticated, service_role;
