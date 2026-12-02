-- Round 74 — "Bag Vault": a mid-range designer-handbag box (19 bags, 5 rarities).
-- Price 500 pts, EV ~449 pts (RTP ~90%), weights mirror the Watch Vault curve.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'bag-vault',
  'Bag Vault',
  '/games/lootbox-bags.webp',
  'เปิดกล่องกระเป๋าแบรนด์เนมระดับกลาง 19 ใบ ตั้งแต่ Coach, Michael Kors, Longchamp ไปจนถึง Furla และ Polène',
  500,
  true,
  2
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'bag-vault');

with b as (select id from tcg_loot_boxes where slug = 'bag-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Charles & Keith Gabine Shoulder Bag', '/bags/bag-01.webp', 'common',    600,   200, 1),
    ('Aldo Amelie Tote',                    '/bags/bag-02.webp', 'common',    560,   240, 2),
    ('Guess Eco Brenta Shopper',            '/bags/bag-03.webp', 'common',    520,   260, 3),
    ('Kipling Gabbie Crossbody',            '/bags/bag-04.webp', 'common',    600,   220, 4),
    ('Matt & Nat Brave Satchel',            '/bags/bag-05.webp', 'common',    580,   210, 5),
    ('Radley London Pocket Bag',            '/bags/bag-06.webp', 'common',    470,   320, 6),
    ('Coach Tabby 26 Shoulder Bag',         '/bags/bag-07.webp', 'rare',      260,   620, 7),
    ('Michael Kors Jet Set Tote',           '/bags/bag-08.webp', 'rare',      240,   700, 8),
    ('Kate Spade Knott Satchel',            '/bags/bag-09.webp', 'rare',      220,   780, 9),
    ('Tommy Hilfiger Timeless Tote',        '/bags/bag-10.webp', 'rare',      240,   640, 10),
    ('Calvin Klein Sculpted Shoulder',      '/bags/bag-11.webp', 'rare',      200,   900, 11),
    ('Longchamp Le Pliage Cuir',            '/bags/bag-12.webp', 'epic',       58,  1600, 12),
    ('Marc Jacobs The Tote Bag',            '/bags/bag-13.webp', 'epic',       48,  1900, 13),
    ('Tory Burch Kira Shoulder Bag',        '/bags/bag-14.webp', 'epic',       34,  2400, 14),
    ('Furla 1927 Top Handle',               '/bags/bag-15.webp', 'epic',       42,  2100, 15),
    ('Coccinelle Boheme Shoulder',          '/bags/bag-16.webp', 'legendary',   9,  5200, 16),
    ('Karl Lagerfeld K/Ikonik 2.0',         '/bags/bag-17.webp', 'legendary',   6,  6400, 17),
    ('Dooney & Bourke Florentine Satchel',  '/bags/bag-18.webp', 'legendary',   4,  7800, 18),
    ('Polène Numéro Neuf',                  '/bags/bag-19.webp', 'mythic',      1, 10000, 19)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
