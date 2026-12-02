-- Round 76 — bilingual loot-box names.
--
-- Why: the lobby and the box page printed `tcg_loot_boxes.name` straight into the page, so a box
-- could only ever be named in one language — switching to Thai left English boxes in English.
-- Names now live in two columns and the UI picks one; `name` stays as the English fallback for
-- older code paths (share text, admin list, RPC detail strings).
--
-- The ten live boxes also get the owner-approved short, punchy names (the old
-- "กล่องอัญมณี" was rejected as too plain). `name` is set to the English name so anything that
-- still reads a single string at least matches the English UI.

alter table public.tcg_loot_boxes add column if not exists name_th text;
alter table public.tcg_loot_boxes add column if not exists name_en text;

with n(slug, th, en) as (values
  ('gem-vault',        'ถ้ำคริสตัล',      'Crystal Cavern'),
  ('sneaker-vault',    'สตรีทโซน',        'Street Zone'),
  ('chain-vault',      'โซ่เงิน',         'Silver Chain'),
  ('perfume-vault',    'กลิ่นหรู',         'Scent Luxe'),
  ('bag-vault',        'คลังหนัง',        'Leather Cache'),
  ('watch-vault',      'เรือนเวลา',       'Timepiece'),
  ('art-toy-vault',    'อาร์ตแล็บ',       'Art Lab'),
  ('console-vault',    'ห้องเกม',         'Game Room'),
  ('hypercar-vault',   'ซูเปอร์การาจ',     'Super Garage'),
  ('gaming-rig-vault', 'เครื่องแรง',      'Power Rig')
)
update public.tcg_loot_boxes b
   set name_th = n.th,
       name_en = n.en,
       name    = n.en
  from n
 where b.slug = n.slug;

-- Any box an admin made before this migration (or a new one created from the editor without a
-- Thai name) still renders: the UI falls back to `name`. Backfill `name_en` for those rows so the
-- English side never reads empty.
update public.tcg_loot_boxes
   set name_en = coalesce(name_en, name)
 where name_en is null;

-- The paid spin RPC records its round in tcg_game_rounds, whose game column is a closed list.
-- 'slot' has to be in it or every settled spin rolls back on the check constraint.
alter table public.tcg_game_rounds drop constraint if exists tcg_game_rounds_game_check;
alter table public.tcg_game_rounds add constraint tcg_game_rounds_game_check
  check (game = any (array['tradeup','casebreak','crash','exchange','mines','plinko','limbo',
                            'dice','wheel','keno','coinflip','hilo','tower','blackjack',
                            'chicken','baccarat','lootbox','slot']));
