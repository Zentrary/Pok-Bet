# Round 75 — ปิดหมายเหตุ 3 ข้อ (Safari / ธุรกรรมจริง / SEO)

วันที่: 2026-12-02 · branch `arena/fdb4237c-pokbet`

หมายเหตุเดิมที่ค้างอยู่ทุกครั้งคือ

1. ยังไม่ได้ทดสอบ iOS Safari
2. ยังไม่ได้ทดสอบธุรกรรมจริง
3. รูปเป็นภาพเรนเดอร์ AI · SEO รอ Google index / Search Console

รอบนี้ไล่ปิดทีละข้อตามที่ทำได้จริงในสภาพแวดล้อมนี้ พร้อมบอกตรง ๆ ว่าส่วนไหน **ยังปิดไม่ได้** เพราะต้องมีอุปกรณ์/บัญชีภายนอก

---

## 1) iOS Safari

**ข้อจำกัด:** sandbox ต่ออินเทอร์เน็ตได้เฉพาะ github / npm / pypi และ CDN ที่ดาวน์โหลด WebKit ของ Playwright ถูกบล็อก (`cdn.playwright.dev` → 000) จึง**รัน Safari/WebKit จริงไม่ได้** สิ่งที่ทำแทนคือ

- รันด้วย **Chromium + โปรไฟล์ iPhone 15** (393×852, DPR 3, `isMobile`, `hasTouch`, UA ของ iOS 17.5 Safari)
- ตรวจโค้ด/CSS ที่ Safari ต่างจาก Chromium

### สิ่งที่เจอและแก้แล้ว

| ปัญหา | ผลกับ iOS | การแก้ |
|---|---|---|
| ไม่มี `viewport-fit=cover` | `env(safe-area-inset-*)` เป็น 0 ทั้งที่โค้ดใช้อยู่ 2 จุด → แถบเดิมพัน/ฉากเปิดกล่องชิด home indicator | เพิ่ม `viewportFit: "cover"` ใน `src/app/layout.tsx` |
| `.glass` มีแต่ `backdrop-filter` | Safari < 18 ไม่อ่าน property ที่ไม่ prefixed → panel แบนไม่เบลอ | เพิ่ม `-webkit-backdrop-filter` ใน `src/app/globals.css` |
| ปุ่มเลือกจำนวน ×1/×2/×5 สูง 29px | ต่ำกว่าเกณฑ์ hit target 44px ของ Apple กดพลาดง่ายตอนเล่น | `max-sm:min-h-11` + padding เพิ่ม (เดสก์ท็อปเท่าเดิม) → วัดได้ **44px** |
| H1 ใน HTML แรกเป็น "กล่องสุ่ม" | ก่อน JS ทำงาน (และ crawler ที่ไม่รัน JS) เห็นชื่อกลาง ๆ | ส่งชื่อกล่องจาก server เข้า component (`initialName`) |

### ผลตรวจ 10 กล่องบน iPhone 15 profile

| กล่อง | H1 | overflow-x | ภาพเสีย | ปุ่มเปิด | บรรทัดเปิดเผย |
|---|---|---|---|---|---|
| ทุก 10 กล่อง | ชื่อกล่องจริง | 0 px | 0 | 44px | ✅ |

- console error: มี 1 ต่อหน้า = `fonts.googleapis.com` ที่ sandbox บล็อก (ไม่ใช่บั๊กของเว็บ; production โหลดได้)
- เหลือ tap target เล็ก 12 จุด = ลิงก์เมนู/ฟุตเตอร์ (16px) และปุ่มสลับภาษา (28px) — เป็นลิงก์รอง ไม่ใช่ปุ่มเล่น

**ยังปิดไม่ได้:** การทดสอบบน Safari จริง (iPhone/iPad), bounce scroll, 100dvh ตอน address bar ยุบ, การยืนยันตัวตนแบบ passkey/หน้าจอ Face ID
ไฟล์: `docs/round75/iphone-hypercar-vault.jpg`, `docs/round75/iphone-art-toy-vault.jpg`

---

## 2) ธุรกรรมจริง (Production Supabase)

เดิมยังไม่เคยยิง RPC จริงเพราะกลัวแต้มผู้เล่นจริงถูกหัก รอบนี้ใช้วิธี **รันจริงแล้ว rollback ทั้งหมด** ด้วย `DO $$ … raise exception … $$` คำสั่งเดียวจบ → ถ้า raise = ทั้ง statement ถูกยกเลิก ไม่มีอะไรลงฐาน

ทดสอบผ่าน `execute_query` บน project `mzspbgebttteegyvztmf`:

| การทดสอบ | ผล |
|---|---|
| เปิด `hypercar-vault` (900) | ยอด 5,000 → 4,600 = หัก 900 บวกคืน 500 (ได้ EV Hatchback) ✓ |
| เปิด `art-toy-vault` (550) | ได้ Sonny Angel 100 → 5,000 → 4,550 ✓ |
| เปิด `sneaker-vault` (350) | ได้ไอเทมระดับสูง → 5,000 → 8,650 ✓ |
| **idempotency** ยิงซ้ำ key เดิม | แถว `tcg_game_rounds` = **1 แถว**, ยอดไม่เปลี่ยน (8,650 → 8,650), ฟังก์ชันคืน `replayed: true` ✓ |
| ตรวจหลัง rollback | `idempotency_key like 'audit-%'` = **0 แถว**, rounds จริงคงที่ 518, กล่อง active 10, ยอดรวมกระเป๋าไม่เปลี่ยน ✓ |

สิ่งที่ยืนยันได้จากของจริง: guard ยืนยันตัวตน → advisory lock กันเปิดซ้ำพร้อมกัน → replay คืนผลเดิม → หักแต้ม → สุ่มตามน้ำหนักจริง → คืนแต้มตามมูลค่าไอเทม → เขียน ledger

**ยังปิดไม่ได้:** การกดเปิดกล่องผ่าน UI ด้วยบัญชีจริง + การจ่ายเงินจริง (Payment/Stripe) และการทดสอบ redeploy บน Vercel

---

## 3) รูป AI + SEO

### เปิดเผยว่าเป็นภาพ AI (ทำแล้ว)
เพิ่มบรรทัดใต้ปุ่มเปิดกล่องใน `src/components/lootbox-game.tsx`

> "พอยต์ในเกมล้วน ไม่มีการจัดส่งของจริง · ภาพสินค้าเป็นภาพจำลองที่สร้างด้วย AI"
> (EN: "Game points only — nothing is shipped · Item artwork is AI-generated illustration")

ตรวจแล้วขึ้นครบ **10/10 กล่อง** ทั้ง desktop และ iPhone

### SEO ที่ตรวจได้จริง
รัน production build โดยชี้ server ไปที่ PostgREST stub ในเครื่อง (ให้ SSR เรนเดอร์ข้อมูลจริงได้) แล้วเก็บผล:

| หัวข้อ | ผล |
|---|---|
| `/robots.txt` | Allow / · Disallow /admin /account /login /register /api/ · ชี้ sitemap ถูก |
| `/sitemap.xml` | **34 URL · มีครบ 10 กล่อง** (`/games/lootbox/<slug>`) |
| `<title>` | `TCGBet \| <ชื่อกล่อง>` ครบ 10 |
| canonical | ครบ 10 ชี้ URL เต็ม |
| og:image | เดิมเป็น `.webp` → **แก้เป็น JPEG 1200×630** (`/og/lootbox-<slug>.jpg`) เพราะ LINE/Meta มักไม่แสดง preview WebP (คนไทยแชร์ผ่าน LINE เป็นหลัก) |
| og:type | เดิมไม่มี → ใส่ `website` |
| twitter:card | `summary_large_image` ✓ |
| robots meta | `index, follow` ✓ |
| JSON-LD | มีใน layout ✓ |
| `<h1>` | เดิม "กล่องสุ่ม" → ตอนนี้เป็นชื่อกล่องใน HTML แรก |

รายละเอียดดิบ: `docs/round75/seo-audit.json` · ไฟล์ OG ใหม่: `public/og/lootbox-<slug>.jpg` (9 ไฟล์, 896 KB)

**ยังปิดไม่ได้:** การ submit sitemap และกดขอ index ใน Google Search Console (ต้องล็อกอินบัญชีเจ้าของ) — ทำได้แค่เตรียมทุกอย่างให้พร้อม
หมายเหตุ: ระหว่างตรวจ sitemap ไม่มี URL ของ pack เพราะ stub คืน `[]` ให้ query `status=neq.archived` (ข้อจำกัดของ stub ไม่ใช่โค้ด) — บน production pack ยังอยู่ใน sitemap ตามเดิม

---

## Gates
`npx tsc --noEmit` ✅ · `npx eslint src --quiet` ✅ · `node --test tests/*.test.mjs` 14/14 ✅
