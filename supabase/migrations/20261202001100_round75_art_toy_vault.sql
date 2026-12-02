-- Round 75 (box 5/7) — "Art Toy Vault": blind boxes up to chrome / museum-scale sculpture, 14 pieces.
-- Price 550 pts, EV 495.7 (RTP 90.1%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Figures are original interpretations; no brand marks or lettering appear in the artwork.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'art-toy-vault',
  'Art Toy Vault',
  '/games/lootbox-arttoy.webp',
  'เปิดกล่องอาร์ตทอย 14 ตัว ตั้งแต่ blind box และมินิฟิกเกอร์ ไปจนถึง Nendoroid, Bearbrick 1000% และประติมากรรมโครมขนาดพิพิธภัณฑ์',
  550,
  true,
  7
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'art-toy-vault');

with b as (select id from tcg_loot_boxes where slug = 'art-toy-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Sonny Angel Mini Figure',        '/arttoys/arttoy-01.webp', 'common',    600,   100, 1),
    ('Blind Box Designer Toy',         '/arttoys/arttoy-02.webp', 'common',    600,   150, 2),
    ('Glow-in-the-Dark Mini Figure',   '/arttoys/arttoy-03.webp', 'common',    600,   190, 3),
    ('Prize Figure 1/7 Scale',         '/arttoys/arttoy-04.webp', 'common',    600,   240, 4),
    ('Nendoroid with Face Plates',     '/arttoys/arttoy-05.webp', 'rare',      240,   450, 5),
    ('Vinyl Pop Chase Gold',           '/arttoys/arttoy-06.webp', 'rare',      240,   620, 6),
    ('Bearbrick 400% Matte White',     '/arttoys/arttoy-07.webp', 'rare',      240,   850, 7),
    ('Mega Designer Figure 800%',      '/arttoys/arttoy-08.webp', 'rare',      240,  1050, 8),
    ('Bearbrick 1000% Matte Black',    '/arttoys/arttoy-09.webp', 'epic',       45,  2200, 9),
    ('Companion Figure Grey',          '/arttoys/arttoy-10.webp', 'epic',       45,  3000, 10),
    ('Flower Sculpture Rainbow',       '/arttoys/arttoy-11.webp', 'epic',       45,  4000, 11),
    ('Bearbrick 1000% Chrome',         '/arttoys/arttoy-12.webp', 'legendary',   8,  9000, 12),
    ('Companion XL Black Edition',     '/arttoys/arttoy-13.webp', 'legendary',   8, 13000, 13),
    ('Chrome Robo Bust Sculpture',     '/arttoys/arttoy-14.webp', 'mythic',      1, 30000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
