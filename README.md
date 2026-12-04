<div align="center">

# 🎴 TCGBet

**แพลตฟอร์มเปิดซองการ์ด Pokémon TCG ออนไลน์**
เปิดซองแบบ 3D พร้อมเสียง สะสมการ์ดจริงจากแค็ตตาล็อก 30 ปี และเล่นเกมลุ้นพอยต์

[![Production](https://img.shields.io/badge/🌐_Live-tcg--bet.vercel.app-7c5cff?style=flat-square)](https://tcg-bet.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)

<img src="docs/homepage.jpg" alt="หน้าแรกของ TCGBet" width="920" />

</div>

---

## ✨ ฟีเจอร์หลัก

- **📦 เปิดซองการ์ดจริง** — แค็ตตาล็อก 23,912 ใบ จาก 221 ชุด (1996 → 2026) เปิดซองด้วยแอนิเมชัน 3D + เสียงประกอบ การ์ดที่เปิดได้เข้าคลังทันที ขายคืนเป็นพอยต์ หรือขอจัดส่งการ์ดจริงได้
- **🧪 ทดลองเปิดซองฟรี** — ไม่ต้องสมัครสมาชิก ผลทดลองเป็นการจำลองเพื่อชมการ์ดเท่านั้น ไม่ใช้พอยต์และไม่เพิ่มการ์ดเข้าคลัง
- **💰 กระเป๋าพอยต์** — เติมเงินผ่าน PromptPay QR + อัปโหลดสลิป หรือ TrueMoney Angpao แบบอัตโนมัติ (อัตรา 1 บาท = 1 พอยต์) ถอนเงินพร้อมระบบอนุมัติหลังบ้าน
- **🎮 เกมลุ้นพอยต์ 7 แบบ** — ทุกเกมสุ่มฝั่งเซิร์ฟเวอร์ ตรวจสูตรได้ และมี **โหมดทดลองเล่น** ให้ลองฟรีด้วยยอดจำลอง
- **🛠️ หลังบ้านครบชุด** — อนุมัติสลิป, Pack Control, RTP Studio, คำสั่งจัดส่ง, จัดการสมาชิก, ซิงก์แค็ตตาล็อก และตั้งค่าเกมรายเกม
- **🌏 สองภาษา** — ไทย / English ทั้งเว็บ

## 🎮 เกมทั้งหมด

| เกม | คำอธิบาย |
|---|---|
| เปิดซองการ์ด | เลือกซอง หมุนเปิด 3D ลุ้นการ์ดแรร์เข้าคลัง |
| Card Upgrade | เอาการ์ดในคลังไปเสี่ยงอัปเกรดเป็นใบที่แพงกว่า |
| Trade-Up | รวมการ์ด 5 ใบ แลกใบระดับสูงกว่าแบบสุ่ม |
| Case Break | เปิดเคสสุ่มรางวัลการ์ดหลายระดับในครั้งเดียว |
| Crash | กราฟตัวคูณวิ่งขึ้นแบบเรียลไทม์ กดถอนก่อนกราฟแตก |
| Card Mines | เปิดช่อง 5×5 หลบกับระเบิด ยิ่งเปิดยิ่งคูณ |
| แลกการ์ด ↔ พอยต์ | แลกพอยต์เป็นแพ็กการ์ดสุ่ม หรือขายการ์ดคืนทันที |

## 🧱 เทคโนโลยี

| ส่วน | ที่ใช้ |
|---|---|
| Frontend | Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 |
| Backend | Supabase — Postgres + RLS + Realtime + Storage |
| เกมและเงิน | SECURITY DEFINER RPC ฝั่งเซิร์ฟเวอร์ทั้งหมด (ยอดเงินและผลสุ่มแก้จาก client ไม่ได้) |
| Deploy | Vercel — https://tcg-bet.vercel.app |

## 📁 โครงสร้างโปรเจกต์

```
src/app/           หน้าเว็บ (หน้าร้าน, เกม, บัญชีผู้ใช้, หลังบ้าน /admin)
src/components/    คอมโพเนนต์เกม, สตูดิโอเปิดซอง, UI kit
src/lib/           Supabase client, i18n (TH/EN), โหมดทดลองเล่น, เสียง, ยูทิลิตี้
supabase/          SQL migrations และเทสต์ฐานข้อมูล
docs/              คู่มือแอดมิน, คู่มือตั้งค่าเกม, เช็กลิสต์ก่อนเปิดร้าน
```

## 🚀 เริ่มต้นใช้งาน

```bash
npm install
cp .env.example .env.local   # ใส่ NEXT_PUBLIC_SUPABASE_URL และ NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:3000
```

| คำสั่ง | ใช้ทำอะไร |
|---|---|
| `npm run dev` | รันเซิร์ฟเวอร์พัฒนา |
| `npm run build` | สร้าง production build |
| `npm run start` | รัน production build |
| `npm run lint` | ตรวจ ESLint |
| `npm run test:game-display` | ตรวจคอมโพเนนต์แสดงผลและพิกัดเกม |
| `npm run test:game-layout` | ตรวจผลเกมและเลย์เอาต์บนเบราว์เซอร์ |
| `npm run test:sound` | ตรวจสูตรเสียง ความสม่ำเสมอ และการเปิด/ปิดเสียง |
| `npm run test:sound-browser` | ตรวจเสียง WebAudio และจังหวะเสียงเกมบนเบราว์เซอร์ |
| `npm run test:pack-demo` | ตรวจการสุ่มเพื่อแสดงผลและการล็อกการเลื่อน |
| `npm run test:pack-mobile` | ตรวจเปิดซองทดลอง/จริงจำลอง ป๊อปอัป และ footer บนเบราว์เซอร์ |

สำหรับเทสต์เบราว์เซอร์ ให้ติดตั้ง Chromium ด้วย `npx playwright install chromium` แล้วเปิด `npm run dev` ก่อนรัน `npm run test:game-layout`, `npm run test:sound-browser` หรือ `npm run test:pack-mobile` (ตั้ง `TEST_BASE_URL` ได้หากใช้พอร์ตอื่น) เทสต์จำลอง Supabase REST/auth ฝั่งเบราว์เซอร์และไม่ทำรายการเงินจริง ส่วนเซิร์ฟเวอร์อาจอ่านแค็ตตาล็อกสาธารณะขณะเรนเดอร์หน้า

บัญชีแอดมินสำหรับเข้าระบบหลังบ้านดูได้ใน [คู่มือแอดมิน](docs/ADMIN-GUIDE.md)

## 📚 เอกสาร

- [คู่มือแอดมิน](docs/ADMIN-GUIDE.md) — งานหลังบ้านประจำวัน
- [คู่มือตั้งค่าเกม](docs/GAMES-SETUP.md) — ค่าเกม คณิตศาสตร์ และ RPC
- [เช็กลิสต์ก่อนเปิดร้าน](docs/LAUNCH-CHECKLIST.md)
- [TrueMoney Angpao top-up](docs/TRUEMONEY-TOPUP.md) — การตั้งค่า self-hosted API, env และการตรวจสอบรายการ
- [สถาปัตยกรรม Phase 1](docs/PHASE-1-ARCHITECTURE-BLUEPRINT.md) · [รายงานตรวจรับ Phase 4](docs/PHASE-4-QA-REPORT.md)

---

<div align="center">
<sub>TCGBet — เปิดซองในตำนาน เก็บไว้ในคลังของคุณ</sub>
</div>
