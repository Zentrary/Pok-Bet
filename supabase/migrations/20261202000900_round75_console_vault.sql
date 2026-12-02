-- Round 75 (box 3/7) — "Console Vault": from an 8-bit Famicom to a PS5 and an arcade cabinet.
-- Price 700 pts, EV 631.3 (RTP 90.2%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- No console badges or lettering in the art; the model lives in the item name only.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'console-vault',
  'Console Vault',
  '/games/lootbox-console.webp',
  'เปิดกล่องเครื่องเกม 12 เครื่อง ตั้งแต่ Famicom 8-bit, Game Boy, PS2, Dreamcast ไปจนถึง PS5 และตู้เกม Arcade Astro City',
  700,
  true,
  5
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'console-vault');

with b as (select id from tcg_loot_boxes where slug = 'console-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Famicom 8-bit',                  '/consoles/console-01.webp', 'common',    600,   170, 1),
    ('Game Boy Pocket',                '/consoles/console-02.webp', 'common',    600,   230, 2),
    ('PlayStation 2 Slim',             '/consoles/console-03.webp', 'common',    600,   300, 3),
    ('PSP-1000',                       '/consoles/console-04.webp', 'common',    600,   400, 4),
    ('Super Nintendo',                 '/consoles/console-05.webp', 'rare',      240,   750, 5),
    ('Sega Dreamcast',                 '/consoles/console-06.webp', 'rare',      240,   950, 6),
    ('Nintendo DS Lite',               '/consoles/console-07.webp', 'rare',      240,  1200, 7),
    ('Nintendo Wii',                   '/consoles/console-08.webp', 'rare',      240,  1650, 8),
    ('Nintendo GameCube',              '/consoles/console-09.webp', 'epic',       45,  3000, 9),
    ('PlayStation Vita',               '/consoles/console-10.webp', 'epic',       45,  4400, 10),
    ('PlayStation 5',                  '/consoles/console-11.webp', 'legendary',   8,  9600, 11),
    ('Arcade Cabinet Astro City',      '/consoles/console-12.webp', 'mythic',      1, 22000, 12)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
