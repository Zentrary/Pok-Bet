<div align="center">

# PokBet

**TCGBet — แพลตฟอร์มเปิดซองการ์ดสะสมและเกมออนไลน์**

[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-black?style=flat-square&logo=vercel)](https://vercel.com)

</div>

---

## ภาพรวม

เว็บแอป Next.js สำหรับเปิดซองการ์ด จัดการคลังการ์ด เล่นเกม และดูแลระบบผ่านหน้าแอดมิน ใช้ Supabase สำหรับฐานข้อมูล การยืนยันตัวตน และไฟล์ที่ผู้ใช้อัปโหลด ส่วน TrueMoney Angpao ทำงานเป็นบริการแยกใน `angpao-service/`

## เทคโนโลยี

| ส่วน | เทคโนโลยี |
|---|---|
| เว็บและ API | Next.js 16 App Router, React 19, TypeScript |
| สไตล์ | Tailwind CSS 4 |
| ฐานข้อมูลและ Auth | Supabase Postgres, RLS, RPC, Storage, Realtime |
| Deploy เว็บ | Vercel |
| บริการ TrueMoney | FastAPI แยกใน `angpao-service/` |

## โครงสร้างโปรเจกต์

```text
PokBet/
├── angpao-service/          # บริการ TrueMoney Angpao (deploy แยกจากเว็บ)
├── docs/
│   └── truemoney-topup.md   # คู่มือติดตั้งและดูแลระบบ TrueMoney
├── public/                  # รูปและ static assets ที่เว็บเสิร์ฟโดยตรง
│   ├── games/               # ภาพเกม
│   ├── og/                  # ภาพ Open Graph
│   └── ...                  # ภาพประกอบตามหมวดสินค้า
├── src/
│   ├── app/                 # URL pages, layouts และ API routes ของ Next.js
│   ├── components/
│   │   ├── admin/           # UI เฉพาะหน้าแอดมิน
│   │   ├── games/           # UI ของแต่ละเกม
│   │   └── ...              # UI และคอมโพเนนต์ที่ใช้ร่วมกัน
│   ├── lib/                 # business logic, hooks, Supabase clients และ utilities
│   └── proxy.ts             # proxy ของ Next.js 16
├── supabase/
│   ├── migrations/          # schema, RPC และการเปลี่ยนแปลงฐานข้อมูลแบบ versioned
│   └── tests/               # SQL/RLS tests
├── tests/                   # unit และ browser tests
├── .env.example             # รายชื่อตัวแปรแวดล้อม (ไม่มี secret จริง)
├── next.config.ts
├── package.json
└── README.md
```

**หมายเหตุ:** โครงสร้างนี้ยึด Next.js App Router ไม่ใช่ Express ดังนั้น URL และ API route อยู่ภายใต้ `src/app/` ส่วน logic ฐานข้อมูล/RPC อยู่ใน `supabase/migrations/` จึงไม่สร้างโฟลเดอร์ `controllers/`, `routes/`, `models/` หรือ `sockets/` ที่ไม่มีหน้าที่ในสถาปัตยกรรมปัจจุบัน

## รูปภาพและไฟล์ static

ภาพประกอบที่โปรเจกต์เก็บและดูแลเองอยู่ใน `public/` และถูกติดตามใน Git แล้ว หน้าเว็บอ้างอิงด้วย path จาก root เช่น `/games/plinko.jpg` — เมื่อนำ source code ไป clone หรือย้าย host ไฟล์เหล่านี้จะมาพร้อม repository

รูปการ์ดในแค็ตตาล็อกและรูปที่ผู้ใช้อัปโหลดอาจมาจาก TCGdex, Supabase Storage หรือ URL ที่ตั้งค่าในฐานข้อมูล จึงไม่ใช่ไฟล์ใน `public/` และไม่ได้รวมอยู่ใน source repository การ mirror รูปจากผู้ให้บริการภายนอกควรตรวจสิทธิ์และเงื่อนไขการใช้งานก่อน หากย้ายระบบทั้งหมด ต้องย้าย/สำรองฐานข้อมูล Supabase และ Storage bucket แยกต่างหากด้วย

เมื่อต้องเพิ่มภาพ static ใหม่ ให้วางไว้ในหมวดที่เกี่ยวข้องใต้ `public/` ใช้ไฟล์ที่มีสิทธิ์นำมาใช้ได้ และอ้างอิงด้วย path เช่น `/games/my-game.webp` หลีกเลี่ยงการใส่ไฟล์ build, cache หรือภาพแค็ตตาล็อกจำนวนมากลง Git

## เริ่มใช้งานในเครื่อง

ต้องมี Node.js เวอร์ชันที่รองรับ Next.js 16 และโปรเจกต์ Supabase สำหรับข้อมูลที่ใช้จริง

```bash
npm ci
cp .env.example .env.local
```

เติมค่าที่จำเป็นใน `.env.local` แล้วเริ่มเว็บ:

```bash
npm run dev
```

เปิด `http://localhost:3000` ในเบราว์เซอร์

### Environment variables

| ตัวแปร | ใช้สำหรับ |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL ของ Supabase project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public/anon key สำหรับ client |
| `NEXT_PUBLIC_SITE_URL` | URL หลักของเว็บไซต์ (ไม่บังคับ; ตั้งเมื่อใช้โดเมนของตัวเอง) |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_SITE_VERIFICATION` | token ยืนยันเว็บไซต์กับ search engine (ไม่บังคับ) |
| `SUPABASE_SERVICE_ROLE_KEY` | server-side operations เท่านั้น — ห้ามใช้ prefix `NEXT_PUBLIC_` หรือเปิดเผยใน client |
| `TRUEMONEY_ANGPAO_API_URL` | URL ของบริการ Angpao ที่ deploy แยก |
| `TRUEMONEY_ANGPAO_API_KEY` | secret สำหรับเรียกบริการ Angpao |
| `TRUEMONEY_RECEIVER_PHONE` | ค่า fallback ของเบอร์รับ TrueMoney (ถ้าไม่ได้ตั้งในหน้าแอดมิน) |
| `TRUEMONEY_VOUCHER_SECRET` | secret สำหรับ fingerprint voucher; ดูรายละเอียดในคู่มือ TrueMoney |

ค่าตัวอย่างอยู่ใน `.env.example`; คัดลอกค่าจริงจาก Supabase/Vercel และอย่า commit `.env.local` หรือ secret ลง GitHub

## คำสั่งที่ใช้บ่อย

| คำสั่ง | รายละเอียด |
|---|---|
| `npm run dev` | รัน development server |
| `npm run build` | ตรวจ TypeScript และสร้าง production build |
| `npm run start` | รัน production build ในเครื่อง |
| `npm run lint` | ตรวจโค้ดด้วย ESLint |
| `npm run test:truemoney` | ทดสอบ flow TrueMoney |
| `npm run test:economy` | ทดสอบกติกาเศรษฐกิจของเกม |
| `npm run test:game-display` | ทดสอบการแสดงผลเกม |
| `npm run test:game-layout` | browser tests สำหรับ layout เกม |

## Deploy และย้ายระบบ

1. ตั้งค่า environment variables ใน Vercel ตาม `.env.example` แล้ว deploy repository นี้จาก root
2. ใช้ `supabase/migrations/` เพื่อเตรียม schema/RPC ใน Supabase project ปลายทาง และย้ายข้อมูล/Storage แยกตามความจำเป็น
3. หากเปิดใช้ TrueMoney ให้ deploy `angpao-service/` แยก ตั้ง URL และ secret ให้ตรงกัน และทำตาม [คู่มือ TrueMoney](docs/truemoney-topup.md)
4. ตั้งโดเมนใหม่ผ่าน `NEXT_PUBLIC_SITE_URL` เมื่อย้ายโดเมน

อย่านำค่า service-role key, Angpao API key, token หรือ `.env.local` ไปใส่ใน GitHub, client bundle หรือ public issue
