-- Round 75 (box 6/7) — "Gaming Rig Vault": desk gear up to a showpiece water-cooled build, 14 pieces.
-- Price 1500 pts, EV 1349.4 (RTP 90.0%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Gear renders carry no brand marks or lettering.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'gaming-rig-vault',
  'Gaming Rig Vault',
  '/games/lootbox-rig.webp',
  'เปิดกล่องเกมมิ่งเกียร์ 14 ชิ้น ตั้งแต่เมาส์แพด RGB และคีย์บอร์ด ไปจนถึงจอ ultrawide, การ์ดจอ และเครื่องประกอบระบายน้ำแบบโชว์เคส',
  1500,
  true,
  8
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'gaming-rig-vault');

with b as (select id from tcg_loot_boxes where slug = 'gaming-rig-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('RGB Extended Mouse Pad',         '/rigs/rig-01.webp', 'common',    600,    620, 1),
    ('Mechanical Keyboard',            '/rigs/rig-02.webp', 'common',    600,    780, 2),
    ('Honeycomb Gaming Mouse',         '/rigs/rig-03.webp', 'common',    600,    850, 3),
    ('RGB Gaming Headset',             '/rigs/rig-04.webp', 'common',    600,    950, 4),
    ('24" 144Hz Gaming Monitor',       '/rigs/rig-05.webp', 'rare',      240,   1400, 5),
    ('TKL Aluminium Keyboard',         '/rigs/rig-06.webp', 'rare',      240,   1700, 6),
    ('Flagship Wireless Headset',      '/rigs/rig-07.webp', 'rare',      240,   2000, 7),
    ('27" 165Hz QHD Monitor',          '/rigs/rig-08.webp', 'rare',      240,   2400, 8),
    ('34" Ultrawide 165Hz',            '/rigs/rig-10.webp', 'epic',       45,   4200, 9),
    ('Racing Sim Wheel & Pedals',      '/rigs/rig-09.webp', 'epic',       45,   4800, 10),
    ('RTX 4070 Ti Super 16GB',         '/rigs/rig-11.webp', 'epic',       45,   6000, 11),
    ('Custom Rig RTX 4080',            '/rigs/rig-12.webp', 'legendary',   8,  12000, 12),
    ('Custom Rig RTX 4090',            '/rigs/rig-13.webp', 'legendary',   8,  16000, 13),
    ('Water-Cooled Show Build',        '/rigs/rig-14.webp', 'mythic',      1, 120000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
