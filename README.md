# TCGBet — Online Pokémon TCG Pack Opening Platform

Production: **https://tcg-bet.vercel.app** · ภาษาไทย/English · 1 THB = 1 Point

แพลตฟอร์มเปิดซองการ์ด Pokémon TCG แบบครบวงจร: แค็ตตาล็อกจริง 23,912 การ์ด (1996 → 2026),
สตูดิโอเปิดซอง 3D พร้อมเสียง, กระเป๋าพอยต์ + PromptPay, คลังการ์ด/ขายคืน/จัดส่งจริง,
และหลังบ้านครบชุด (อนุมัติสลิป, Pack Control, RTP Studio, Fulfillment, สมาชิก, ซิงก์แค็ตตาล็อก, ตั้งค่าร้าน)

## Stack
- Next.js 16 (App Router) + TypeScript + Tailwind v4
- Supabase (Postgres + RLS + Realtime + Storage) — เศรษฐศาสตร์ทั้งหมดเป็น SECURITY DEFINER RPC
- Vercel (production)

## โครงสร้างหลัก
```
src/app/                หน้าเว็บทั้งหมด (storefront, packs, account, admin, help, legal)
src/components/         app shell, pack cover renderer, opening studio, ticker, UI kit
src/lib/                supabase client, i18n (TH/EN), sound engine, utils (PromptPay QR payload)
docs/                   PHASE-1 blueprint, PHASE-4 QA report, ADMIN-GUIDE
```

## รันในเครื่อง
```bash
npm install
cp .env.example .env.local   # ใส่ NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev
```

## บัญชีทดลอง
| บทบาท | อีเมล | รหัสผ่าน |
|---|---|---|
| ลูกค้า | player@tcg.bet | Player1234! |
| แอดมิน | admin@tcg.bet | Admin1234! |

## เอกสาร
- [คู่มือแอดมิน](docs/ADMIN-GUIDE.md)
- [รายงานตรวจรับ Phase 4](docs/PHASE-4-QA-REPORT.md)
- [สถาปัตยกรรม Phase 1](docs/PHASE-1-ARCHITECTURE-BLUEPRINT.md)

> Demo deployment — ยังไม่เชื่อม payment gateway จริง (ใช้ PromptPay QR + สลิป + อนุมัติโดยแอดมิน)
