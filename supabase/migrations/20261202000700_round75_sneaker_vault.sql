-- Round 75 — "Sneaker Vault": flip-flops to designer sneakers, 14 pairs.
-- Price 350 pts, EV 315.0 (RTP 90.0%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'sneaker-vault',
  'Sneaker Vault',
  '/games/lootbox-sneakers.webp',
  'เปิดกล่องรองเท้า 14 คู่ ตั้งแต่รองเท้าแตะและคล็อก ไปจนถึง Converse, Nike, New Balance และปิดท้ายด้วยดีไซเนอร์อย่าง Balenciaga',
  350,
  true,
  3
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'sneaker-vault');

with b as (select id from tcg_loot_boxes where slug = 'sneaker-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Havaianas Slim Flip-Flop',            '/sneakers/sneaker-01.webp', 'common',    600,    80, 1),
    ('Crocs Classic Clog',                  '/sneakers/sneaker-02.webp', 'common',    600,   100, 2),
    ('Adidas Adilette Slide',               '/sneakers/sneaker-03.webp', 'common',    600,   140, 3),
    ('Quilted Leather Slipper',             '/sneakers/sneaker-04.webp', 'common',    600,   180, 4),
    ('Converse Chuck 70 High',              '/sneakers/sneaker-05.webp', 'rare',      240,   360, 5),
    ('Vans Old Skool',                      '/sneakers/sneaker-06.webp', 'rare',      240,   450, 6),
    ('Nike Air Force 1 07',                 '/sneakers/sneaker-07.webp', 'rare',      240,   540, 7),
    ('Adidas Samba OG',                     '/sneakers/sneaker-08.webp', 'rare',      240,   620, 8),
    ('New Balance 990v6',                   '/sneakers/sneaker-09.webp', 'epic',       45,  1300, 9),
    ('Asics Gel-Kayano 14',                 '/sneakers/sneaker-10.webp', 'epic',       45,  1700, 10),
    ('Salomon XT-6',                        '/sneakers/sneaker-11.webp', 'epic',       45,  2100, 11),
    ('Air Jordan 1 Retro High OG',          '/sneakers/sneaker-12.webp', 'legendary',   8,  4000, 12),
    ('Yeezy Boost 350 V2',                  '/sneakers/sneaker-13.webp', 'legendary',   8,  6500, 13),
    ('Balenciaga Triple S',                 '/sneakers/sneaker-14.webp', 'mythic',      1, 20000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
