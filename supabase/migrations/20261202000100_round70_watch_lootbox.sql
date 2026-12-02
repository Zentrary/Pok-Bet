-- =====================================================================
-- Round 70 · Watch Vault — กล่องสุ่มนาฬิกา (AI-generated art, no brand photos)
--
-- ที่มาของระดับความหายาก: ไล่ตามตลาดนาฬิกาสะสมจริง — นาฬิกาดิจิทัลราคาเข้าถึงง่าย
-- (Casio/Timex) = ทั่วไป, ดำน้ำสายยาง/ดิจิทัลกันกระแทก (G-Shock/Citizen/Seiko Prospex)
-- = ทั่วไป-หายาก, เรือนหรูสายเหล็ก (Tudor/Omega/Grand Seiko) = ตำนาน,
-- และนาฬิกาเรือนละหลายล้าน (Patek/AP/RM/Jacob & Co) = ระดับลับสุดยอด
-- ชุดนี้เป็นล็อตแรก 10 เรือน จะเติมเรือนหรูแบรนด์ดังเข้าไปในล็อตถัดไปแบบต่อท้ายได้เลย
--
-- ราคาเปิด 500 พอยต์ · EV ≈ 440 · RTP ≈ 88%
-- รูปทั้งหมดเป็นภาพที่สร้างขึ้นเอง (public/watches/*.webp) ไม่ได้ดึงภาพสินค้าจริง
-- =====================================================================

insert into public.tcg_loot_boxes(slug, name, image_url, description, price_points, is_active, sort_order)
values (
  'watch-vault', 'Watch Vault', '/watches/watch-09.webp',
  'กล่องนาฬิกาสะสม ตั้งแต่เรือนดิจิทัลย้อนยุคและ G-Shock สายโหด ไปจนถึงนาฬิกาดำน้ำและเรือนหรูระดับสะสม ไอเทมที่ได้แลกเป็นพอยต์เข้ากระเป๋าทันที',
  500, true, 1
)
on conflict (slug) do update set
  name = excluded.name,
  image_url = excluded.image_url,
  description = excluded.description,
  price_points = excluded.price_points,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

insert into public.tcg_loot_items(box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, v.name, v.img, v.rarity, v.weight, v.value, v.ord
  from public.tcg_loot_boxes b
  cross join (values
    ('Casio Vintage Gold A158',    '/watches/watch-01.webp', 'common',    420,     90, 0),
    ('Timex MQ-24 Classic',        '/watches/watch-02.webp', 'common',    380,    120, 1),
    ('Timex Weekender Field',      '/watches/watch-03.webp', 'rare',      150,    260, 2),
    ('G-Shock DW-5600 Square',     '/watches/watch-06.webp', 'rare',      130,    320, 3),
    ('Citizen Eco-Drive Solar',    '/watches/watch-05.webp', 'epic',       55,   1400, 4),
    ('Hamilton Khaki Field',       '/watches/watch-04.webp', 'epic',       45,   1800, 5),
    ('G-Shock GA-2100 Carbon',     '/watches/watch-07.webp', 'legendary',  12,   5000, 6),
    ('G-Shock Mudman Tactical',    '/watches/watch-08.webp', 'legendary',   8,   6500, 7),
    ('Seiko Prospex Blue Diver',   '/watches/watch-09.webp', 'mythic',      2,  18000, 8),
    ('Grand Seiko Cushion Green',  '/watches/watch-10.webp', 'secret',      1,  60000, 9)
  ) as v(name, img, rarity, weight, value, ord)
 where b.slug = 'watch-vault'
   and not exists (
     select 1 from public.tcg_loot_items i where i.box_id = b.id and i.name = v.name
   );
