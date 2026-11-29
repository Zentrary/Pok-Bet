# รายงานรอบที่ 14 — PokBet (TCGBet): ภาพซองจริง + หลังการ์ด TCG Pocket + ตัวละครออฟฟิเชียล

ค้นคว้าจาก Bulbapedia และแหล่งอ้างอิงจริงแบบละเอียด แล้วนำมาใช้ในเว็บจริง 3 ส่วน

## 1. ซองโปเกมอนของจริงทุกซอง (44 ชุด) — ไม่ใช่ดีไซน์สร้างเองอีกต่อไป
- **ค้นคว้า:** Bulbapedia `Browse:Trading_Card_Game` ระบุชุดปัจจุบันครบ: era Mega Evolution (ME01 Mega Evolution → ME07 Flowing Fists), 30th Celebration, ชุด TCG Pocket (A1 Genetic Apex → C1), และซองยุค WOTC/EX — หน้า `Flowing_Fists_(TCG)` ยืนยันรูปแบบซองจริง (4 แบบ: Mega Lucario Z / Absol Z / Garchomp Z / Glimmora, ภาพประกอบโดย akagi)
- **รวบรวมภาพซองจริง 44 ชุด** จากภาพผลิตภัณฑ์ท้องถิ่น (pokemon.com, Target, Walmart, TCGplayer, PokeBeach ฯลฯ) และ **ภาพซอง TCG Pocket ทั้ง 27 ชุดจาก repo PocketDecks บน GitHub** (ภาพเดียวกับที่เกมใช้)
- แปลงเป็นมาตรฐาน 720×1008 (ครอป 5:7, ตัดขอบ) เก็บที่ `public/packs/{slug}.jpg` — เช่น `me06-delta-reign.jpg` (ซอง Mega Rayquaza), `a1-genetic-apex.jpg` (ซอง Mewtwo), `base4-base-set-2.jpg` (ซอง Mewtwo ยุค 2000), `gym2-gym-challenge.jpg` (ซอง Blaine)
- **`PackCover` เปลี่ยน logic:** ถ้า slug นั้นมีภาพจริง → แสดงภาพซองจริงเต็มใบ (ไม่มี overlay) / ถ้าไม่มี (อีก ~173 ซอง) → fallback เป็นดีไซน์ foil ที่ทำไว้เหมือนเดิม — หน้ารวมซอง หน้าซอง และหน้าฉีกซอง ใช้ภาพจริงทันทีทั้งหมด (`src/lib/pack-art.ts` + `src/components/pack-cover.tsx`)
- ชุดที่มีภาพจริง: Mega Evolution ทั้ง 8 (ME01–ME07 + 30th), Pocket ทั้ง 27, SV ทั้ง 12, Sword & Shield หลัก 6 + Trainer Gallery 4, Pokémon GO, Crown Zenith, วินเทจ 4 (Base Set 2 / Team Rocket / Gym Challenge / EX Legend Maker) + Celebrations Classic

## 2. หลังการ์ดออฟฟิเชียล TCG Pocket (File:CardbackPocket.png)
- จากหน้า `Pokémon_Trading_Card_Game_Pocket` ของ Bulbapedia — user ชี้ภาพนี้มาเอง แหล่งเดียวกันที่หาได้จริงคือภาพเปรียบเทียบการ์ดหลังจาก IGN (US back vs Pocket back) → **crop ครึ่งขวา = หลังการ์ด Pocket เป๊ะ ๆ** (Pokéball เรืองแสงกลางวงควันน้ำ + โลโก้ Pokémon บนล่าง)
- แทนที่ `public/card-back.jpg` — ตอนนี้การ์ดหลังทุกใบบนเว็บ (กองเปิด, reveal deck, หน้าคลัง) เป็นหลังการ์ดออฟฟิเชียล Pocket แบบที่ user ต้องการ โดยไม่ต้องแตะ `tcg_settings` เลย

## 3. ภาพตัวละครออฟฟิเชียลในหน้าแรก
- จาก Bulbapedia Pokédex/character artwork — ตัดพื้นหลังโปร่งใสได้ **Mega Charizard X** (ตัวใหญ่สีฟ้าไฟ) และ Mega Charizard Y ที่ `public/hero-mega-charizard.png` / `-y.png`
- **Hero หน้าแรก:** Mega Charizard X ลอยพาดหลังซอง spotlight มุมขวาบน เอียง 6° มีเงา — หน้าแรกมีตัวละครจริงแทนพื้นหลังว่าง ๆ โดยไม่บังซองและไม่ใช่ภาพแปะเต็มจอ (ตามกติกาเดิม)
- ภาพ Y เก็บไว้ใช้ต่อในระบบถัดไป (เช่น live drops / mini-games) ได้ทันที

## ขนาดที่เพิ่ม
- `public/packs/` = 5.4 MB (44 ไฟล์), หลังการ์ด 156 KB, ตัวละคร ~530 KB — รวม < 6.2 MB โหลดเร็วและ lazy-load ทั้งหมด

## หมายเหตุการใช้งาน
- ภาพผลิตภัณฑ์/ตัวละครเป็นลิขสิทธิ์ของ Nintendo / Creatures / GAME FREAK / The Pokémon Company — ใช้ในบริบทแฟนแพลตฟอร์มเหมือนที่ Bulbapedia ใช้ (CC BY-NC-SA) ไม่ hotlink ตรงจาก CDN ของ Bulbapedia (เขาบล็อกอยู่แล้ว) แต่ใช้ภาพผลิตภัณฑ์ท้องถิ่นและ repo สาธารณะแทน

## ตรวจสอบ
- tsc 0 error, `npm run build` ผ่าน, ภาพทุกไฟล์ผ่านการตรวจ contact sheet รายชุด (แก้ 9 ไฟล์ที่ตอนแรกตกกรอบ/ติดบาร์โค้ด/เป็นภาพกลุ่ม)
