-- =====================================================================
-- Round 70 (ล็อต 2) · Watch Vault 20 เรือน
--
-- เติมนาฬิกาเรือนหรูที่ตลาดสะสมให้ราคาสูงจริงเข้าไปในกล่องเดิม แล้วบาลานซ์น้ำหนักใหม่
-- ทั้งกล่อง: ราคาเปิด 500 พอยต์, EV ≈ 439 , RTP ≈ 87.7%
-- เรียงตามระดับ: ทั่วไป (Casio/Timex/G-Shock รุ่นเริ่มต้น) → หายาก (G-Shock รุ่นดัง/Citizen)
-- → อีปิก (Hamilton/Tissot/Seiko Prospex) → ตำนาน (Tudor/Omega)
-- → มิธิก (Grand Seiko/Rolex) → ลับสุดยอด (AP/Patek/RM/Jacob & Co)
--
-- เขียนแบบ idempotent: ล้างไอเทมของกล่องนี้แล้วใส่ชุดใหม่ทั้งชุด ปลอดภัยเมื่อรันซ้ำ
-- (ประวัติรอบที่เล่นไปแล้วเก็บข้อความไว้ใน tcg_game_rounds.detail ไม่ได้อ้าง id ของไอเทม)
-- =====================================================================

delete from public.tcg_loot_items
 where box_id = (select id from public.tcg_loot_boxes where slug = 'watch-vault');

insert into public.tcg_loot_items(box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, v.name, v.img, v.rarity, v.weight, v.value, v.ord
  from public.tcg_loot_boxes b
  cross join (values
    ('Casio Vintage Gold A158','/watches/watch-01.webp','common',450,70,0),
    ('Timex MQ-24 Classic','/watches/watch-02.webp','common',400,90,1),
    ('Timex Weekender Field','/watches/watch-03.webp','common',380,110,2),
    ('G-Shock DW-5600 Square','/watches/watch-06.webp','common',350,130,3),
    ('G-Shock GA-2100 Carbon','/watches/watch-07.webp','rare',180,240,4),
    ('G-Shock Mudman Tactical','/watches/watch-08.webp','rare',160,320,5),
    ('Citizen Eco-Drive Solar','/watches/watch-05.webp','rare',140,420,6),
    ('Hamilton Khaki Field','/watches/watch-04.webp','epic',60,900,7),
    ('Tissot PRX Powermatic 80','/watches/watch-20.webp','epic',50,1200,8),
    ('Seiko Prospex Blue Diver','/watches/watch-09.webp','epic',40,1500,9),
    ('Tudor Black Bay 58','/watches/watch-13.webp','legendary',12,3600,10),
    ('Omega Seamaster Diver 300M','/watches/watch-11.webp','legendary',10,4700,11),
    ('Omega Speedmaster Moonwatch','/watches/watch-12.webp','legendary',8,5800,12),
    ('Grand Seiko Cushion Green','/watches/watch-10.webp','mythic',3,13000,13),
    ('Rolex Submariner Date','/watches/watch-14.webp','mythic',2,19000,14),
    ('Rolex Daytona','/watches/watch-15.webp','mythic',2,24500,15),
    ('Audemars Piguet Royal Oak','/watches/watch-16.webp','secret',1,40000,16),
    ('Patek Philippe Nautilus','/watches/watch-17.webp','secret',1,54000,17),
    ('Richard Mille RM 11-03','/watches/watch-18.webp','secret',1,69000,18),
    ('Jacob & Co Astronomia','/watches/watch-19.webp','secret',1,80000,19)
  ) as v(name, img, rarity, weight, value, ord)
 where b.slug = 'watch-vault';

update public.tcg_loot_boxes
   set description = 'กล่องนาฬิกาสะสม 20 เรือน ตั้งแต่ Casio/Timex และ G-Shock ไปจนถึง Tudor, Omega, Grand Seiko, Rolex, AP, Patek Philippe, Richard Mille และ Jacob & Co — ไอเทมที่ได้แลกเป็นพอยต์เข้ากระเป๋าทันที',
       image_url = '/watches/watch-17.webp'
 where slug = 'watch-vault';
