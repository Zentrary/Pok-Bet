-- Round 75 (box 4/7) — "Perfume Vault": body mist up to a crystal collector flacon, 14 bottles.
-- Price 450 pts, EV 397.5 (RTP 88.3%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Bottles carry no labels or lettering; the house name lives in the item name only.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'perfume-vault',
  'Perfume Vault',
  '/games/lootbox-perfume.webp',
  'เปิดกล่องน้ำหอม 14 ขวด ตั้งแต่บอดี้มิสต์และมินิ tester ไปจนถึง Dior, Chanel, Tom Ford, Creed และฟลาคอนคริสตัลระดับสะสม',
  450,
  true,
  6
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'perfume-vault');

with b as (select id from tcg_loot_boxes where slug = 'perfume-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Victoria''s Secret Body Mist',   '/perfumes/perfume-01.webp', 'common',    600,    70, 1),
    ('Bath & Body Works Mist',         '/perfumes/perfume-02.webp', 'common',    600,   110, 2),
    ('Zara Perfume',                   '/perfumes/perfume-03.webp', 'common',    600,   140, 3),
    ('Mini Tester Trio',               '/perfumes/perfume-04.webp', 'common',    600,   190, 4),
    ('Dior Sauvage',                   '/perfumes/perfume-05.webp', 'rare',      240,   300, 5),
    ('Bleu de Chanel',                 '/perfumes/perfume-06.webp', 'rare',      240,   450, 6),
    ('YSL Y Eau de Parfum',            '/perfumes/perfume-07.webp', 'rare',      240,   650, 7),
    ('Versace Eros',                   '/perfumes/perfume-08.webp', 'rare',      240,   850, 8),
    ('Jo Malone Cologne',              '/perfumes/perfume-09.webp', 'epic',       45,  1800, 9),
    ('Diptyque Eau de Parfum',         '/perfumes/perfume-10.webp', 'epic',       45,  2600, 10),
    ('Tom Ford Oud Wood',              '/perfumes/perfume-11.webp', 'epic',       45,  3600, 11),
    ('Creed Aventus',                  '/perfumes/perfume-12.webp', 'legendary',   8,  8000, 12),
    ('Baccarat Rouge 540',             '/perfumes/perfume-13.webp', 'legendary',   8, 12000, 13),
    ('Xerjoff Crystal Flacon',         '/perfumes/perfume-14.webp', 'mythic',      1, 30000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
