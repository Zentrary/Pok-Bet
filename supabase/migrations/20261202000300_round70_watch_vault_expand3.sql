-- =====================================================================
-- Round 70 (ล็อต 3) · Watch Vault ครบ 30 เรือน
--
-- เติมอีก 10 เรือนให้กล่องนาฬิกาครบชุดตามที่ตั้งเป้า (30–40 เรือน) แล้วบาลานซ์น้ำหนักใหม่
-- ทั้งกล่อง: ราคาเปิด 500 พอยต์, weight รวม 2525, EV = 434.6, RTP = 86.9%
--
-- ของใหม่ล็อตนี้: Casio F-91W · Timex Expedition · Casio Duro Diver · Seiko 5 Sports
-- · Orient Bambino · Longines HydroConquest · Breitling Navitimer · Rolex Datejust 41
-- · IWC Portugieser · Patek Philippe Calatrava
-- (ของเดิม 20 เรือนยังอยู่ครบ แค่ปรับน้ำหนัก/มูลค่าให้สมดุลกับของใหม่)
--
-- เขียนแบบ idempotent: ล้างไอเทมของกล่องนี้แล้วใส่ชุด 30 เรือนใหม่ทั้งชุด ปลอดภัยเมื่อรันซ้ำ
-- ห้ามรันไฟล์ 20261202000100 / 20261202000200 ซ้ำหลังไฟล์นี้ เพราะจะทำให้เหลือ 10/20 เรือน
-- =====================================================================

delete from public.tcg_loot_items
 where box_id = (select id from public.tcg_loot_boxes where slug = 'watch-vault');

insert into public.tcg_loot_items(box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, v.name, v.img, v.rarity, v.weight, v.value, v.ord
  from public.tcg_loot_boxes b
  cross join (values
    ('Casio F-91W','/watches/watch-21.webp','common',460,60,0),
    ('Casio Vintage Gold A158','/watches/watch-01.webp','common',420,70,1),
    ('Timex MQ-24 Classic','/watches/watch-02.webp','common',340,90,2),
    ('Timex Weekender Field','/watches/watch-03.webp','common',250,110,3),
    ('G-Shock DW-5600 Square','/watches/watch-06.webp','common',180,130,4),
    ('Timex Expedition Scout','/watches/watch-22.webp','common',100,160,5),
    ('G-Shock GA-2100 Carbon','/watches/watch-07.webp','rare',230,240,6),
    ('G-Shock Mudman Tactical','/watches/watch-08.webp','rare',150,320,7),
    ('Casio Duro Diver','/watches/watch-23.webp','rare',90,320,8),
    ('Citizen Eco-Drive Solar','/watches/watch-05.webp','rare',60,420,9),
    ('Seiko 5 Sports SRPD','/watches/watch-24.webp','rare',30,650,10),
    ('Orient Bambino Classic','/watches/watch-25.webp','epic',60,800,11),
    ('Hamilton Khaki Field','/watches/watch-04.webp','epic',50,900,12),
    ('Tissot PRX Powermatic 80','/watches/watch-20.webp','epic',30,1200,13),
    ('Seiko Prospex Blue Diver','/watches/watch-09.webp','epic',20,1500,14),
    ('Longines HydroConquest','/watches/watch-26.webp','epic',10,2100,15),
    ('Tudor Black Bay 58','/watches/watch-13.webp','legendary',14,3800,16),
    ('Omega Seamaster Diver 300M','/watches/watch-11.webp','legendary',10,4900,17),
    ('Omega Speedmaster Moonwatch','/watches/watch-12.webp','legendary',5,5800,18),
    ('Breitling Navitimer','/watches/watch-27.webp','legendary',3,7500,19),
    ('Grand Seiko Cushion Green','/watches/watch-10.webp','mythic',2,13000,20),
    ('IWC Portugieser Chronograph','/watches/watch-29.webp','mythic',2,14000,21),
    ('Rolex Datejust 41','/watches/watch-28.webp','mythic',2,16500,22),
    ('Rolex Submariner Date','/watches/watch-14.webp','mythic',1,19000,23),
    ('Rolex Daytona','/watches/watch-15.webp','mythic',1,24500,24),
    ('Audemars Piguet Royal Oak','/watches/watch-16.webp','secret',1,40000,25),
    ('Patek Philippe Calatrava','/watches/watch-30.webp','secret',1,52000,26),
    ('Patek Philippe Nautilus','/watches/watch-17.webp','secret',1,58000,27),
    ('Richard Mille RM 11-03','/watches/watch-18.webp','secret',1,72000,28),
    ('Jacob & Co Astronomia','/watches/watch-19.webp','secret',1,80000,29)
  ) as v(name, img, rarity, weight, value, ord)
 where b.slug = 'watch-vault';

update public.tcg_loot_boxes
   set description = 'กล่องนาฬิกาสะสม 30 เรือน ตั้งแต่ Casio F-91W, Timex, G-Shock, Seiko 5 ไปจนถึง Tudor, Omega, Breitling, Grand Seiko, Rolex, IWC, AP, Patek Philippe, Richard Mille และ Jacob & Co — ไอเทมที่ได้แลกเป็นพอยต์เข้ากระเป๋าทันที',
       image_url = '/watches/watch-17.webp'
 where slug = 'watch-vault';
