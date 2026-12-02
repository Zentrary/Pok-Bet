-- =====================================================================
-- Round 70 (ล็อต 4) · Watch Vault ครบ 40 เรือน
--
-- เติมอีก 10 เรือน (ล็อตสุดท้ายของเป้า 30–40) แล้วบาลานซ์น้ำหนักใหม่ทั้งกล่อง
-- ราคาเปิด 500 พอยต์, weight รวม 3093, EV = 440.9, RTP = 88.2%
--
-- ของใหม่ล็อตนี้: Casio Illuminator AE-1200 · Timex Q Reissue · G-Shock GM-B2100 Steel
-- · Seiko Presage Cocktail Time · Junghans Max Bill · TAG Heuer Carrera · TAG Heuer Monaco
-- · Cartier Santos · Rolex GMT-Master II · Vacheron Constantin Overseas
-- (ของเดิม 30 เรือนอยู่ครบ แค่ปรับน้ำหนักให้สมดุลกับของใหม่)
--
-- idempotent: ล้างไอเทมของกล่องนี้แล้วใส่ชุด 40 เรือนใหม่ทั้งชุด ปลอดภัยเมื่อรันซ้ำ
-- ลำดับไฟล์: 000100 → 000200 → 000300 → 000400 (ไฟล์นี้คือสถานะสุดท้าย)
-- =====================================================================

delete from public.tcg_loot_items
 where box_id = (select id from public.tcg_loot_boxes where slug = 'watch-vault');

insert into public.tcg_loot_items(box_id, name, image_url, rarity, weight, value_points, sort_order)
select b.id, v.name, v.img, v.rarity, v.weight, v.value, v.ord
  from public.tcg_loot_boxes b
  cross join (values
    ('Casio F-91W','/watches/watch-21.webp','common',470,60,0),
    ('Casio Vintage Gold A158','/watches/watch-01.webp','common',380,75,1),
    ('Timex MQ-24 Classic','/watches/watch-02.webp','common',330,90,2),
    ('Timex Weekender Field','/watches/watch-03.webp','common',270,110,3),
    ('G-Shock DW-5600 Square','/watches/watch-06.webp','common',220,130,4),
    ('Timex Expedition Scout','/watches/watch-22.webp','common',200,160,5),
    ('Casio Illuminator AE-1200','/watches/watch-31.webp','common',180,180,6),
    ('Timex Q Reissue','/watches/watch-32.webp','common',120,210,7),
    ('G-Shock GA-2100 Carbon','/watches/watch-07.webp','rare',220,240,8),
    ('Casio Duro Diver','/watches/watch-23.webp','rare',130,320,9),
    ('G-Shock Mudman Tactical','/watches/watch-08.webp','rare',110,340,10),
    ('G-Shock GM-B2100 Steel','/watches/watch-33.webp','rare',90,380,11),
    ('Citizen Eco-Drive Solar','/watches/watch-05.webp','rare',65,420,12),
    ('Seiko 5 Sports SRPD','/watches/watch-24.webp','rare',50,650,13),
    ('Orient Bambino Classic','/watches/watch-25.webp','epic',50,800,14),
    ('Hamilton Khaki Field','/watches/watch-04.webp','epic',42,900,15),
    ('Seiko Presage Cocktail Time','/watches/watch-34.webp','epic',38,950,16),
    ('Junghans Max Bill','/watches/watch-35.webp','epic',32,1400,17),
    ('Tissot PRX Powermatic 80','/watches/watch-20.webp','epic',18,1200,18),
    ('TAG Heuer Carrera','/watches/watch-36.webp','epic',9,2400,19),
    ('Seiko Prospex Blue Diver','/watches/watch-09.webp','epic',10,1500,20),
    ('Longines HydroConquest','/watches/watch-26.webp','epic',9,2100,21),
    ('Tudor Black Bay 58','/watches/watch-13.webp','legendary',13,3800,22),
    ('Omega Seamaster Diver 300M','/watches/watch-11.webp','legendary',10,4900,23),
    ('Omega Speedmaster Moonwatch','/watches/watch-12.webp','legendary',6,5800,24),
    ('TAG Heuer Monaco','/watches/watch-37.webp','legendary',5,6200,25),
    ('Breitling Navitimer','/watches/watch-27.webp','legendary',2,7500,26),
    ('Grand Seiko Cushion Green','/watches/watch-10.webp','mythic',2,13000,27),
    ('IWC Portugieser Chronograph','/watches/watch-29.webp','mythic',1,14000,28),
    ('Rolex Datejust 41','/watches/watch-28.webp','mythic',1,16500,29),
    ('Cartier Santos','/watches/watch-38.webp','mythic',1,17500,30),
    ('Rolex GMT-Master II','/watches/watch-39.webp','mythic',1,23000,31),
    ('Rolex Submariner Date','/watches/watch-14.webp','mythic',1,19000,32),
    ('Rolex Daytona','/watches/watch-15.webp','mythic',1,24500,33),
    ('Audemars Piguet Royal Oak','/watches/watch-16.webp','secret',1,40000,34),
    ('Vacheron Constantin Overseas','/watches/watch-40.webp','secret',1,46000,35),
    ('Patek Philippe Calatrava','/watches/watch-30.webp','secret',1,52000,36),
    ('Patek Philippe Nautilus','/watches/watch-17.webp','secret',1,58000,37),
    ('Richard Mille RM 11-03','/watches/watch-18.webp','secret',1,72000,38),
    ('Jacob & Co Astronomia','/watches/watch-19.webp','secret',1,80000,39)
  ) as v(name, img, rarity, weight, value, ord)
 where b.slug = 'watch-vault';

update public.tcg_loot_boxes
   set description = 'กล่องนาฬิกาสะสม 40 เรือน ตั้งแต่ Casio F-91W, Timex, G-Shock, Seiko 5 ไปจนถึง TAG Heuer, Tudor, Omega, Breitling, Grand Seiko, Cartier, Rolex, IWC, AP, Patek Philippe, Vacheron Constantin, Richard Mille และ Jacob & Co — ไอเทมที่ได้แลกเป็นพอยต์เข้ากระเป๋าทันที',
       image_url = '/watches/watch-17.webp'
 where slug = 'watch-vault';
