-- Round 75 (box 7/7) — "Hypercar Vault": a used city runabout all the way to a one-of-one hypercar, 14 cars.
-- Price 900 pts, EV 809.5 (RTP 89.9%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Car renders carry no badges, plates or lettering; marque names live in the item name only.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'hypercar-vault',
  'Hypercar Vault',
  '/games/lootbox-hypercar.webp',
  'เปิดกล่องรถ 14 คัน ตั้งแต่รถตลาดมือสองและกระบะ ไปจนถึง EV, สปอร์ตคูเป้, ซูเปอร์คาร์ V12 และไฮเปอร์คาร์ 1-of-1 ที่มีคันเดียวในโลก',
  900,
  true,
  9
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'hypercar-vault');

with b as (select id from tcg_loot_boxes where slug = 'hypercar-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Used City Hatchback',            '/cars/car-01.webp', 'common',    600,      90, 1),
    ('Family Sedan',                   '/cars/car-02.webp', 'common',    600,     150, 2),
    ('Compact Crossover SUV',          '/cars/car-03.webp', 'common',    600,     210, 3),
    ('Double-Cab Pickup',              '/cars/car-04.webp', 'common',    600,     280, 4),
    ('EV Hatchback',                   '/cars/car-05.webp', 'rare',      240,     500, 5),
    ('Hybrid Sedan',                   '/cars/car-06.webp', 'rare',      240,     650, 6),
    ('Hot Hatch',                      '/cars/car-07.webp', 'rare',      240,     800, 7),
    ('Sports Coupe',                   '/cars/car-08.webp', 'rare',      240,    1000, 8),
    ('German Executive Sedan',         '/cars/car-09.webp', 'epic',       45,    2200, 9),
    ('Track-Day Sports Car',           '/cars/car-10.webp', 'epic',       45,    2800, 10),
    ('Mid-Engine Supercar',            '/cars/car-11.webp', 'epic',       45,    3600, 11),
    ('V12 Flagship Supercar',          '/cars/car-12.webp', 'legendary',   8,    8000, 12),
    ('Carbon Hypercar',                '/cars/car-13.webp', 'legendary',   8,   12000, 13),
    ('One-of-One Chrome Hypercar',     '/cars/car-14.webp', 'mythic',      1, 1150000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
