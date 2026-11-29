# รายงานรอบที่ 16 (Round 16) — TCGBet

**Branch:** `arena/a0f02253-pokbet` · **HEAD:** `de16187` · **Production:** https://tcg-bet.vercel.app
**Deploy โปรดักชันตัวปัจจุบัน:** `dpl_BeLHMDkFECADXUSgMj4VapScy2sq` ("tcg-bet-csp") — READY, alias assigned
**วันที่:** 29 พ.ย. 2026 (UTC)

---

## 1. สรุปภาพรวม

รอบนี้ทำ 10 หัวข้อ ทั้งเรื่อง **ตัวตน/แบรนด์ของเว็บ**, **ความปลอดภัยของเซสชัน (ล็อกอินได้เครื่องเดียว)**,
**โปรไฟล์ + อัปโหลด/ครอปอวาตาร์**, **ประสบการณ์เปิดซอง (opening studio + หลังการ์ด)**,
**หน้าซองการ์ด `/packs/[slug]` พร้อมสถิติ**, และปิดท้ายด้วยงานใหญ่ที่สุดคือ
**ซ่อมรูปการ์ดที่โหลดไม่ขึ้นทั้งระบบ (23,912 ใบ)**

สถานะ: **ขึ้นโปรดักชันครบทุกข้อ** — งานซ่อมรูปการ์ดแก้ได้ **1,641 ใบจาก 1,920 ใบที่พังจริง (85.5%)**
เหลือ 279 ใบที่ไม่มีแหล่งสแกนสาธารณะใด ๆ บนอินเทอร์เน็ต → แสดงเป็นเพลท TCGBET + ชื่อการ์ดแทนรูปแตก

---

## 2. รายละเอียดแต่ละหัวข้อ

### ① แบรนด์/โลโก้ของเว็บ (Site branding)
- เพิ่ม `src/components/site-brand.tsx` — อ่าน `logo_url` จาก `tcg_settings`
  ถ้าเจ้าของเว็บอัปโหลดโลโก้ไว้จะแสดงโลโก้ ถ้ายังไม่ตั้ง (`logo_url = ""`) จะเรนเดอร์ **wordmark "TCGBET"**
  อัตโนมัติ ทำให้ไม่มีวันเห็นโลโก้แตก/โลโก้เปล่า
- ใช้แทนที่ข้อความ hardcoded ใน header / footer / หน้า login / หน้า register
- ไฟล์ที่เกี่ยวข้อง: `site-brand.tsx`, `login/page.tsx`, `register/page.tsx`

### ② ล็อกอินได้ทีละเครื่อง (single session) + แจ้งเตือนเมื่อมีเครื่องอื่นสวมรอย
- Migration `round16_single_session_and_login_resolve` (apply แล้วบน Supabase) เพิ่ม RPC:
  | RPC | หน้าที่ |
  |---|---|
  | `tcg_session_claim(p_token uuid, p_device text)` | ผูกโทเคนกับ device id, คืน `status: 'ok'` หรือ `'in_use'` (มีหน้าต่างยอมให้เครื่องเดิม 75 วินาที) และประทับ `intruder_at` ให้เจ้าของเซสชันเดิม |
  | `tcg_session_ping(p_token)` | heartbeat คืน `{ok, intrusion}` |
  | `tcg_session_ack(p_token)` | เจ้าของรับทราบว่ามีคนพยายามเข้า |
  | `tcg_session_release(p_token)` | ออกจากระบบ/ปิดแท็บอย่างสะอาด |
- ฝั่ง client: `src/components/providers.tsx` มี **`SessionGuard`**
  - เก็บ device id ใน `localStorage['tcg_device_token']`
  - ยิง heartbeat ทุก **20 วินาที**
  - **ป๊อปอัป 3 แบบ**: (1) ผู้บุกรุก → "บัญชีนี้ใช้งานอยู่บนอุปกรณ์อื่น", (2) เจ้าของเดิมที่ถูกแย่ง → "บัญชีของคุณถูกใช้บนอุปกรณ์อื่น", (3) ถูกเตะออก → บังคับกลับหน้า login

### ③ ล็อกอินด้วยชื่อผู้ใช้หรืออีเมลก็ได้
- RPC `tcg_resolve_email(p_identifier)` แปลง username → email ก่อนส่งให้ Supabase Auth
- `login/page.tsx` รับช่องเดียว พิมพ์ `admin@tcg.bet` หรือ `admin` ก็ได้ผลเหมือนกัน

### ④ หน้าโปรไฟล์ + อัปโหลด/ครอปอวาตาร์
- เขียน `src/app/account/profile/page.tsx` ใหม่ (ข้อมูลบัญชี, แต้ม, สถิติ, อวาตาร์)
- เพิ่ม `src/components/avatar-crop.tsx` — ครอปเป็นสี่เหลี่ยมจัตุรัสด้วย canvas ในเบราว์เซอร์
  (ซูม/ลากได้) ก่อนอัปโหลด ผ่าน `uploadSiteImage()` → bucket `site-assets`
- ไม่ต้องพึ่งไลบรารีครอปรูปภายนอก และไม่ส่งรูปใหญ่เกินจำเป็นขึ้นเซิร์ฟเวอร์

### ⑤ หลังการ์ด (card back)
- `public/card-back.jpg` (ลายตามแบบ Pokémon TCG Pocket ที่ส่งมาเป็นภาพอ้างอิง)
- `src/components/card-back.tsx` + ตั้ง `tcg_settings.card_back_url = '/card-back.jpg'`
- ใช้ตอนการ์ดคว่ำในกอง/ตอน reveal

### ⑥ Opening studio (ห้องเปิดซอง)
- `src/components/opening-studio.tsx` — ลำดับการเปิดซอง: ซอง → กรีดซอง → การ์ดพลิกทีละใบ → สรุปทั้ง็ค
- ผูกกับ `confirm.tsx` (`useConfirm`, `tone`) : **กดยืนยันซื้อ → เข้าห้องเปิดซองทันที** ไม่หลุดไปหน้าอื่น

### ⑦ หน้าซองการ์ด `/packs/[slug]` + สถิติ
- `src/app/packs/[slug]/page.tsx` แสดง: ราคา, ขนาด pool, จำนวนการ์ดที่พิมพ์ไปแล้วทั้งหมด (`printed_total`),
  อัตรา rare ขึ้น, การ์ดเด่น (`hero_image`), โหมดปก (`cover_mode`), ตารางการ์ดในซอง
- `src/components/packs-view.tsx` + `src/components/ticker.tsx` (แถบวิ่งผลการเปิดซONGL่าสุดแบบ live)
- ข้อมูลมาจาก view `tcg_v_packs` (pool_size / printed_total / cover_mode / hero_image / is_featured / sort_order)

### ⑧–⑨ i18n / ข้อความไทย
- คีย์ข้อความอยู่ใน `src/lib/i18n.tsx` ทั้งหมด (ป๊อปอัปเซสชัน, ปุ่ม, หน้าโปรไฟล์)
- หมายเหตุ: ข้อความ `"แตะเพื่อเปิด"` ที่ `reveal-deck.tsx` บรรทัด 122 ยังเป็น hardcode
  (ตกลงกันไว้ว่าอยู่นอกขอบเขตรอบนี้)

### ⑩ รูปการ์ดต้องโหลดขึ้นทุกใบ ← งานหลักของรอบนี้

**ตัวเลขก่อนแก้**
| รายการ | จำนวน |
|---|---|
| การ์ดทั้งหมดใน `tcg_cards` | 23,912 |
| URL ตรงกับ manifest ของ tcgdex (`en`) | 21,606 |
| ไม่ใช่โฮสต์ tcgdex | 1 |
| **สงสัยว่าพัง** | **2,305** |
| → ตรวจจริงแล้ว **ไม่พัง** | 385 |
| → **พังจริง** | 1,920 |

**ผลการซ่อม (เขียนลง `tcg_cards` แล้ว 1,641 ใบ ครอบคลุม 62 เซ็ต)**
| วิธี | จำนวน | ตัวอย่าง |
|---|---|---|
| `tcg` — manifest tcgdex **ภาษา/serie อื่น** ของการ์ดใบเดียวกัน | 681 | `col1` 106 ใบ → `en/col/col1/*`, `g1` 62 → `en/xy/g1/*`, `xya` 99, `30th` 158 |
| `alias` — ตาราง alias เซ็ต (30+ คู่) + PocketDecks | 638 | `swsh4.5sv`→`swsh45sv`, `sm7.5`→`sm75`, `swsh12.5gg`→`swsh12pt5gg`, `exu`→`ex10`, `hgssp`→`hsp`, `bog`→`bp`, `2011bw…2024sv`→`mcd11…mcd24`, `B1a/B2a/P-A`→ PocketDecks |
| `ptcg` — ยิงตรง `images.pokemontcg.io/{set}/{num}.png` | 235 | `swsh9tg/TG01.png`, `swshp`, `smp` |
| `name` — ค้น API ด้วย **ชื่อการ์ด** (+ให้คะแนนด้วย HP/ประเภท แล้วเรียงตามวันออก) | 58 | `exu`, `2021swsh`, `2022swsh`, `bog`, `hgssp`, `30th` |
| `scry` — คีย์ตรงของ `images.scrydex.com/pokemon/{set}-{id}` | 29 | `svp` 14, `mep` 12, `swshp` 3 |
| **รวม** | **1,641** | |

**SQL ที่ใช้ apply (รันครั้งเดียว)**
```sql
with k as (
  select c.id,
         coalesce(nullif(split_part(c.image_base,'/',6),''), c.set_id) ks,
         coalesce(nullif(split_part(c.image_base,'/',7),''), c.local_id) ki
  from tcg_cards c)
update tcg_cards t
   set image_small = f.new_small,
       image_large = f.new_large,
       image_base  = case when f.new_small like '%/low.webp'
                          then replace(f.new_small,'/low.webp','/high.webp')
                          else coalesce(f.new_large, f.new_small) end,
       updated_at  = now()
  from k, tcg_img_fix f
 where t.id = k.id and k.ks = f.set_id and k.ki = f.url_id
   and f.new_small is not null
   and f.status in ('tcg','ptcg','alias','name','scry');
-- ผล: applied 1,641 · sets 62
```

**ตรวจยืนยันหลังแก้**
- `?verify=1&lim=200` → **ok 200 / bad 0**
- ตรวจระดับไบต์ (โหลดไฟล์จริง + SHA-256) ตัวอย่าง 6 URL จากหลายแหล่ง → ได้ hash ต่างกันทั้งหมด
  (เช่น `en/xy/g1/48/low.webp` = webp 16,504 B, `smp/SM193.png` = png 196,995 B)
- negative control 2 URL (`30th/999`, `smp/SM99999`) → **404 ทั้งคู่** แปลว่าตัวตรวจไม่มั่ว

**279 ใบที่ซ่อมไม่ได้ (ไม่มีสแกนสาธารณะ)** → ใช้เพลท fallback
`mep 60 · mfb 34 · tk-hs-g 30 · tk-hs-r 30 · mee 16 · tk-dp-m 12 · tk-sm-r 11 · tk-dp-l 11 ·
2024sv 10 · ecard3 9 · cel25cc 8 · sve 8 · xya 6 · 30th-c 6 · 2015xy 6 · ex5.5 5 · 2014xy 4 ·
2017sm 3 · 2018sm 3 · 2023sv 3 · miscp 1 · hgssp 1 · 2012bw 1 · svp 1`

`src/components/card-image.tsx` รองรับอยู่แล้ว: `src` → `fallbackSrc` (high-res ไม่ก็ low-res) →
**เพลท CSS ไล่สีน้ำเงิน-ทอง มีขอบกรอบ 2 ชั้น + ตัวหนังสือ TCGBET + ชื่อการ์ด** (ไม่ใช่ไอคอนรูปแตก)

**สรุปผลลัพธ์ข้อ ⑩:** การ์ดที่แสดงรูปจริงได้ = **23,633 / 23,912 ใบ (98.8%)**

---

## 3. กับดักที่เจอระหว่างทาง (บันทึกไว้กันพลาดซ้ำ)

1. **`images.scrydex.com` ตอบ 200 พร้อมรูป placeholder ให้ทุก path ที่ไม่มีจริง**
   (`…/pokemon/zzzz-99999/small` ก็ขึ้น "พบ") → ตัวตรวจแบบ HEAD เดิมถูกหลอก
   **แก้:** เพิ่มโหมดตรวจระดับไบต์ (content-type + ความยาว + SHA-256 6 ไบต์แรก)
   พบว่า placeholder คือ PNG ขนาด **45,551 ไบต์ sha `01f03f71564c`**
   แล้วไล่ตรวจย้อนหลัง 56 แถวที่ชี้ไป scrydex → **เจอของปลอม 3 แถว ถอดออก**, ที่เหลือ 53 แถวเป็นรูปจริง
   (`images.pokemontcg.io` ก็คืน body มาตอน 404 แต่ **status เป็น 404** จึงหลอกเราไม่ได้)
2. **ID การ์ดในฐานข้อมูลไม่ตรงกับ ID ของแหล่งรูปสักแหล่ง** — เช่น `cel25c` ใช้ตัวอักษรต่อท้าย,
   `xyp` ใช้เลขแบบ `XY01` ขณะที่ DB เป็น `107a`, `swshp` ขาด SWSH299–301
   → ต้องใช้การจับคู่ด้วย **ชื่อการ์ด** เป็นหลัก ไม่ใช่เลข
3. **serverless timeout** — โหมดตรวจหนัก ๆ ถูกตัดที่ฝั่ง client ("Failed to fetch page")
   ทั้งที่เซิร์ฟเวอร์ยังทำงานต่อ → ต้องอ่านผลลัพธ์กลับจากตาราง `tcg_img_fix` ใน Supabase แทน
   และซอยงานเป็นชุดละ 150–400 แถว + flush ลง DB ทุก 10–20 แถว
4. **sandbox ยิงโฮสรูปตรงไม่ได้** (whitelist จำกัดแค่ github/npm/pypi) → ทุกการ probe
   ต้องรันบน Vercel Edge แล้วอ่านผลกลับ ทำให้แต่ละรอบทดสอบเสียเวลา build 60–90 วินาที

---

## 3.5 บั๊กที่เจอตอนตรวจท้ายงาน: CSP บล็อกรูปที่ซ่อมมาทั้งหมด ⚠️ (แก้แล้ว)

หลัง apply URL ใหม่ลง `tcg_cards` แล้ว ผมตรวจ distribution ของโฮสต์ในฐานข้อมูล:

| โฮสต์ของ `image_small` | จำนวนการ์ด |
|---|---|
| `assets.tcgdex.net` | 22,951 |
| `images.pokemontcg.io` | 743 |
| `raw.githubusercontent.com` (PocketDecks) | 132 |
| `images.scrydex.com` | 85 |
| `/cards/det1-25.jpg` (ไฟล์ local ใน `public/`) | 1 |
| **รวม** | **23,912** |

แต่ `next.config.ts` ตั้ง **Content-Security-Policy** ไว้ว่า
`img-src 'self' data: blob: https://assets.tcgdex.net https://*.supabase.co`

→ แปลว่า **960 ใบที่ชี้ไป pokemontcg.io / GitHub / scrydex จะถูกเบราว์เซอร์บล็อกเงียบ ๆ**
แล้ว `CardImage` จะ onError → แสดงเพลท fallback เท่าเดิม
**คือซ่อมในฐานข้อมูลสำเร็จแต่ผู้เล่นจะมองไม่เห็นผลเลย** — ถ้าไม่จับจุดนี้ได้ก่อนถือว่างานข้อ ⑩ ไม่จบจริง

**การแก้ (commit `de16187`)**
```ts
"img-src 'self' data: blob: https://assets.tcgdex.net https://*.supabase.co " +
  "https://images.pokemontcg.io https://raw.githubusercontent.com https://images.scrydex.com"
```
และเพิ่มทั้ง 3 โฮสต์เข้า `images.remotePatterns` ของ next/image เผื่อมีการสลับไปใช้ `<Image>` ในอนาคต
(ปัจจุบัน `CardImage` ใช้ `<img>` ธรรมดา จึงไม่มีปัญหาเรื่อง optimizer)

ยืนยันหลัง deploy: Vercel report ของ `tcg-bet-csp` แสดง `remotePatterns` ครบ 4 โฮสต์,
สถานะ READY และ alias `tcg-bet.vercel.app` ถูก assign แล้ว

---

## 4. การทำความสะอาด (ทำแล้วทั้งหมด)

| รายการ | สถานะ |
|---|---|
| ลบ `src/app/api/dev/img-audit/route.ts` (endpoint ชั่วคราวบนโปรดักชัน) | ✅ commit `15445ce` |
| `DROP TABLE public.tcg_img_fix` (ตารางชั่วคราว 2,305 แถว) | ✅ |
| ลบ Supabase Edge Function `img-audit` | ✅ |
| ลบ API key ชั่วคราว `ff7c67a2-7d3f-4db3-b24b-d2700fc574cb` | ✅ |
| `tsc --noEmit` ผ่าน | ✅ |
| Deploy โปรดักชันใหม่ (ไม่มี dev endpoint) | ✅ `dpl_DG4EuyEfXpiNCuoUAHiqUhZWLZsA` ("tcg-bet-final", sha `15445ce`) |
| Deploy แก้ CSP + พร้อมใช้งานจริง | ✅ `dpl_BeLHMDkFECADXUSgMj4VapScy2sq` ("tcg-bet-csp", sha `de16187`) — **ตัวที่ alias `tcg-bet.vercel.app` ชี้อยู่ตอนนี้** |

**Smoke test บนโปรดักชัน (หลัง deploy ตัวสุดท้าย)**
| หน้า | ผล |
|---|---|
| `/packs` | 200 — แสดง 217 ซอง, ตัวกรอง 20 ซีรีส์, ราคา/ปกครบ |
| `/packs/b2a-paldean-wonders` | 200 — pool 131 ใบ, การ์ด/ซอง 10, อัตราดรอป 6 ระดับ, pity 15, ปุ่มลัด 1/5/10/20/30/50 |
| `/api/dev/img-audit` | ถูกนำออกแล้ว (route ถูกลบใน commit `15445ce`) |
| `npx tsc --noEmit` + `next build` | ผ่านทั้งหมด (30 routes) |

**Commit สำคัญของรอบนี้:** `4564299` (ฟีเจอร์ R16 ทั้งชุด) → `aa5fc7b`, `62114a6`, `d93a2a2`,
`7be74ef`, `7611819`, `dbc936c`, `f8c5331`, `7a0872d`, `8c41d3d`, `6fe967a`, `8b41954`, `47482c0`
(เครื่องมือซ่อมรูปชั่วคราว) → `15445ce` (ลบเครื่องมือชั่วคราวออก) → **`de16187` (แก้ CSP ให้รูปที่ซ่อมโหลดได้จริง)**

---

## 5. สิ่งที่ยังค้าง / แนะนำรอบหน้า

1. **การ์ด 279 ใบไม่มีรูปจริง** — เลือกทาง **(ก) ใช้เพลท TCGBET** ตามที่ตกลง (สถานะปัจจุบัน)
   ทางเลือกสำรองถ้าอยากได้ 100%: (ข) ตั้ง `tcg_pack_pool.is_excluded = true` ให้การ์ดกลุ่มนี้
   (กระทบเศรษฐกิจซอง/อัตราดรอป ต้องคำนวณใหม่) หรือ (ค) ปิดขายซองที่การ์ดทั้งซองไม่มีรูป
   (`mfb`, `tk-hs-g`, `tk-hs-r`, `30th-c`, `cel25cc`, `mee`)
2. **ควรเปิดดูด้วยตาจริง 1 รอบ** ที่ `https://tcg-bet.vercel.app/packs` → เข้าซอง `Paldean Wonders` (b2a),
   `Shining Fates` (swsh4.5sv), `Dragon Majesty` (sm7.5) แล้วกด "ดูการ์ดทั้งหมดในพูล"
   เพื่อยืนยันว่ารูปโหลดขึ้นหลังแก้ CSP — โดยเฉพาะ 85 ใบที่มาจาก `images.scrydex.com`
   (ถ้าโฮสต์นั้นมีกัน hotlink ด้วย Referer รูปจะยังไม่ขึ้น ต้องย้ายไปโฮสต์อื่นหรือ proxy ผ่าน Supabase Storage)
3. **ยังไม่ได้ทดสอบ UI แบบ interactive บนเบราว์เซอร์** (ป๊อปอัป 3 แบบของ SessionGuard, การครอปอวาตาร์,
   ลำดับแอนิเมชัน opening studio, ยืนยันซื้อ→เปิดซอง) — ตรวจได้แค่ระดับโค้ด + build ผ่าน + หน้าเว็บตอบ 200
   บัญชีทดสอบ: `admin@tcg.bet / Admin1234!`, `player@tcg.bet / Player1234!`
   (ข้อ ② ทดสอบได้โดยล็อกอินบัญชีเดียวกัน 2 เบราว์เซอร์/2 เครื่อง แล้วรอไม่เกิน 75 วินาที)
4. `reveal-deck.tsx` บรรทัด 122 ยังมีข้อความไทย hardcode (`"แตะเพื่อเปิด"`) ควรย้ายเข้า `i18n.tsx`
5. ถ้าอัปโหลดโลโก้จริงในหน้าตั้งค่า (`tcg_settings.logo_url`) SiteBrand จะสลับไปใช้รูปทันที — ยังไม่ได้ตั้ง
   (ตอนนี้แสดง wordmark "TCGBET")
6. **ถ้าเพิ่มเซ็ตการ์ดใหม่ในอนาคต** ต้องเช็ค 2 อย่างเสมอ: (1) URL รูปมีอยู่จริงใน manifest ของ tcgdex
   และ (2) ถ้าใช้โฮสต์ใหม่ ต้องเพิ่มโฮสต์นั้นเข้า `img-src` ใน `next.config.ts` ไม่งั้นจะเจอปัญหาแบบข้อ 3.5 อีก
