-- Round 75 (box 2/7) — "Chain Vault": meme coins up to one whole Bitcoin, 14 coins.
-- Price 400 pts, EV 363.9 (RTP 91.0%). Weights: common 600 / rare 240 / epic 45 / legendary 8 / mythic 1.
-- Coin art carries no real logos or lettering; the ticker only lives in the item name.
-- Idempotent: re-running only refreshes the items of this one box.

insert into tcg_loot_boxes (slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'chain-vault',
  'Chain Vault',
  '/games/lootbox-chain.webp',
  'เปิดกล่องเหรียญคริปโต 14 เหรียญ ตั้งแต่เหรียญมีมอย่าง Shiba, Pepe, Dogecoin ไปจนถึง Ethereum และเหรียญทองคำ 1 บิตคอยน์เต็มเหรียญ',
  400,
  true,
  4
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  sort_order = excluded.sort_order;

delete from tcg_loot_items where box_id = (select id from tcg_loot_boxes where slug = 'chain-vault');

with b as (select id from tcg_loot_boxes where slug = 'chain-vault'),
rows(name, image_url, rarity, weight, value_points, sort_order) as (
  values
    ('Shiba Inu (SHIB)',            '/coins/coin-01.webp', 'common',    600,    70, 1),
    ('Pepe (PEPE)',                 '/coins/coin-02.webp', 'common',    600,   110, 2),
    ('Dogecoin (DOGE)',             '/coins/coin-03.webp', 'common',    600,   140, 3),
    ('Bonk (BONK)',                 '/coins/coin-04.webp', 'common',    600,   180, 4),
    ('XRP',                         '/coins/coin-05.webp', 'rare',      240,   400, 5),
    ('Cardano (ADA)',               '/coins/coin-06.webp', 'rare',      240,   520, 6),
    ('Chainlink (LINK)',            '/coins/coin-07.webp', 'rare',      240,   620, 7),
    ('Avalanche (AVAX)',            '/coins/coin-08.webp', 'rare',      240,   760, 8),
    ('Solana (SOL)',                '/coins/coin-09.webp', 'epic',       45,  1400, 9),
    ('BNB',                         '/coins/coin-10.webp', 'epic',       45,  1900, 10),
    ('Gold Token (PAXG)',           '/coins/coin-11.webp', 'epic',       45,  2600, 11),
    ('Ethereum (ETH)',              '/coins/coin-12.webp', 'legendary',   8,  6800, 12),
    ('Wrapped Bitcoin (WBTC)',      '/coins/coin-13.webp', 'legendary',   8,  9500, 13),
    ('Bitcoin (BTC) 1 เหรียญเต็ม',  '/coins/coin-14.webp', 'mythic',      1, 30000, 14)
)
insert into tcg_loot_items (box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, r.name, r.image_url, r.rarity, r.weight, r.value_points, r.sort_order
from rows r cross join b;
