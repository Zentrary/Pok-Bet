# รายงานรอบที่ 21 — แก้ scroll lock บนมือถือ (iOS)

**วันที่:** 29 พฤศจิกายน 2026  
**Branch:** `arena/8fbc6601-pokbet` (branch active ที่ Arena ระบุ; base `c74c168`)  
**Commit แก้โค้ด:** `20ee9c4` — `fix mobile overlay scroll chaining`  
**PR:** [#16 — Round 21: iOS body scroll lock for modals and mobile overlays](https://github.com/Zentrary/PokBet/pull/16)  
**Production:** https://tcg-bet.vercel.app — deployment `dpl_9JqhZBVmUWWw43YsLTMjttmSD8r5` (**READY / PROMOTED**)

## อาการ

บน iPhone เมื่อเปิด modal เช่น **การ์ดในซอง** แล้วปัดในรายการการ์ด บางครั้ง gesture ถูกส่งต่อไปยังหน้าใต้ modal (scroll chaining) หรือหน้าเบื้องหลังเลื่อนแทนรายการใน modal

## การแก้ไข

1. เพิ่ม `useBodyScrollLock(open)` ใน `src/components/ui.tsx`
   - ตอนเปิด อ่าน `window.scrollY` และเก็บค่า inline styles เดิมของ `body` (`position`, `top`, `left`, `right`, `overflow` รวม priority)
   - ล็อกหน้าโดยใช้ `position: fixed`, `top: -Ypx`, `left/right: 0` และ `overflow: hidden`
   - ตอนปิดคืน styles เดิมและ `window.scrollTo(0, Y)`
   - มี reference count รองรับกรณี overlay ซ้อนกัน เพื่อไม่ปลดล็อกหน้าเร็วเกินไปเมื่อปิดเพียงชั้นเดียว
2. ใช้ hook ใน `Modal` กลาง พร้อม `overscroll-contain touch-pan-y` ที่ scroll container
3. เพิ่ม containment ให้ grid รายการ **การ์ดในซอง** โดยตรง เพื่อกันการส่งต่อ gesture จาก list ไปยัง modal ชั้นนอก
4. ใช้ hook กับ drawer มือถือใน `app-shell.tsx` และตัวซูมการ์ดใน `opening-studio.tsx`; drawer ใช้ `overscroll-contain touch-pan-y` ด้วย
5. ไม่เปลี่ยนดีไซน์หรือหน้าตาของส่วนใด

## การตรวจสอบ

| รายการ | ผล |
|---|---|
| `npm ci` | ✅ ติดตั้งสำเร็จ · audit พบ 0 vulnerabilities |
| `npx tsc --noEmit` | ✅ ผ่าน |
| `rm -rf .next/types` แล้ว `next build` ด้วย Supabase public env ที่ตั้งไว้ใน Vercel | ✅ build ผ่าน · 33/33 routes |
| ESLint เฉพาะ `src/components/ui.tsx` และหน้า pack | ✅ ผ่าน |
| `npm run lint` ทั้งโปรเจกต์ | ⚠️ ยังไม่ผ่าน: พบ 22 errors / 31 warnings จาก lint issues เดิมหลายจุด (รวมกฎ `react-hooks/set-state-in-effect` ใน effect ที่ไม่ได้แก้ในรอบนี้) |
| Preview port 3000 | ✅ รีสตาร์ตบน `0.0.0.0`; `GET /` ตอบ HTTP 200 และ CSS ที่ build มีทั้ง `overscroll-contain` กับ `touch-pan-y` |
| Vercel Production | ✅ `READY / PROMOTED` จาก commit `20ee9c4` · alias `tcg-bet.vercel.app` |
| GitHub PR | ✅ เปิด PR #16 จาก branch ปัจจุบัน; Vercel checks ผ่าน |

## ข้อจำกัดของ QA รอบนี้

ไม่มี iPhone จริงหรือ browser automation ใน sandbox จึงยังไม่ได้ยืนยัน gesture บน iOS จริง และยังไม่ได้ล็อกอินทดสอบบัญชี admin/player ด้วย browser จริง โปรดตรวจบนอุปกรณ์จริงจาก Preview ที่เปิดไว้ โดยลองปัดรายการการ์ดไปถึงขอบบน/ล่าง แล้วเช็กว่าหน้าข้างหลังไม่ขยับและตำแหน่ง scroll กลับมาตามเดิมหลังปิด modal
