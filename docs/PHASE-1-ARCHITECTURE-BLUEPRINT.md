# พิมพ์เขียวระบบ — แพลตฟอร์มเปิดซองการ์ด Pokémon ออนไลน์
**Phase 1 / Architecture Blueprint — เวอร์ชัน 1.0 (รออนุมัติก่อนลงโค้ด)**

> เอกสารนี้คือ "สัญญาทางเทคนิค" ของโปรเจกต์ เมื่อคุณอนุมัติ ผมจะลงมือเฟส 2–5 ตามลำดับโดยไม่ต้องกลับมาถามซ้ำ
> ทุกหัวข้อที่มีเครื่องหมาย ⭐ คือจุดที่ผมเสนอค่าที่ดีที่สุดไว้แล้ว ถ้าไม่ตอบอะไรเลย ผมจะใช้ค่าเหล่านี้

---

## 0. สรุปผู้บริหาร (อ่าน 60 วินาที)

| ประเด็น | ข้อสรุป |
|---|---|
| สแต็ก | Next.js 16 (App Router) + TypeScript strict + Tailwind v4 + shadcn/ui + Supabase (Postgres 17 / Auth / RLS / RPC / Storage / Realtime) + Vercel |
| แหล่งข้อมูลการ์ด | **TCGdex เป็นแหล่งหลัก** (ฟรี ไม่ต้อง API key, มี 14 ภาษา, มีข้อมูลซอง/โลโก้/อาร์ตปกซอง) + adapter สำรอง pokemontcg.io |
| ข่าวสำคัญ | **pokemontcg.io ถูกประกาศเลิกใช้แล้ว** (ปิดรับสมัครคีย์ใหม่, คีย์เดิมใช้ได้ถึง 1 มี.ค. 2027) → ห้ามสร้างระบบที่ผูกกับมันเป็นแกนหลัก ผมจึงออกแบบเป็น Provider Adapter สลับแหล่งได้ |
| ระบบเงิน/พอยต์ | Server-authoritative 100% — ทุกธุรกรรมเป็น RPC `SECURITY DEFINER` + `FOR UPDATE` + Immutable Ledger + Idempotency |
| ซอง | ซิงก์ทุกชุดอัตโนมัติ, ซองที่ไม่มีอาร์ตจริงใช้ **Foil Pack Renderer** (โลโก้ชุดจริง + การ์ดตัวเอก + สัญลักษณ์ชุด) |
| แบรนด์ที่แนะนำ | **VAULTRA** (หลีกเลี่ยงเครื่องหมายการค้า "Poké/Pokémon" ในชื่อแบรนด์) |
| งบ infra/เดือน | Supabase Pro $25 (แนะนำ) + Vercel Hobby $0 + โดเมน ~350 บาท/ปี |
| จำนวนงาน | 4 เฟสที่เหลือ ประมาณ 5–7 รอบการทำงาน พร้อม checkpoint ให้ตรวจทุกเฟส |

---

## 1. Tech Stack ที่เลือก (และเหตุผล)

| ชั้น | เลือกใช้ | เหตุผลเชิงวิศวกรรม |
|---|---|---|
| Framework | **Next.js 16 App Router, React 19, TypeScript strict** | Server Components ทำให้ดึงข้อมูลแค็ตตาล็อก 20,000 ใบแบบ pagination ฝั่งเซิร์ฟเวอร์ได้เร็ว + SEO ดี + deploy บน Vercel ได้ตรงที่สุด |
| Styling | **Tailwind CSS v4 + shadcn/ui (Radix)** | ควบคุมดีไซน์พรีเมียมได้ละเอียด, accessible, ไม่มี CSS บวม |
| Animation | **motion (Framer Motion) + CSS 3D + Canvas particles (เบา)** | ทำ 3D tilt / tear / flip / rarity VFX ด้วย `transform` + `opacity` เป็นหลัก → 60fps บนมือถือ, รองรับ `prefers-reduced-motion` |
| State | Server Components + Server Actions เป็นหลัก, **Zustand** เฉพาะ Pack Opening Studio | ลด hydration, state ซับซ้อนอยู่ที่เดียว |
| Validation | **Zod** ใช้ร่วมกันทั้ง client/server (schema เดียว) | กันข้อมูลเพี้ยนสองชั้น |
| i18n | **next-intl** (th = default, en) + ฟอนต์แยกภาษา | สลับภาษาโดยไม่ reload, เก็บ locale ใน cookie/profile |
| Backend | **Supabase**: Postgres 17, Auth, RLS, RPC, Storage (สลิป), Realtime (ticker/สถานะเติมเงิน) | ตรงตามโจทย์ Zero-Trust: เศรษฐกิจทั้งหมดอยู่ใน DB |
| Money/Math | คำนวณใน PL/pgSQL (integer points) — ไม่มี float ในเงิน | กันเศษทศนิยมสะสม |
| Testing | **Vitest** (unit/EV math), **pgTAP-style SQL tests** ผ่าน psql (RLS/double-spend), **Playwright** (E2E จริงบน production) | ครอบทั้ง 5 ด่านตรวจ |
| Tooling | pnpm, ESLint (flat), Prettier, `tsc --noEmit`, GitHub Actions (optional) | Build gate แข็ง |

⭐ **ทำไมไม่ใช้ Stripe/Omise ตั้งแต่ต้น:** ยังไม่มีบัญชี/คีย์ + ค่าธรรมเนียม + KYC ผมจึงวาง **PaymentProvider interface** ไว้ (manual-slip เป็น implementation แรก) แล้วเสียบผู้ให้บริการจริงภายหลังโดยไม่แตะหน้าบ้าน

---

## 2. สถาปัตยกรรมระบบ (ภาพรวม)

```
┌──────────────────────────── ผู้ใช้ (มือถือ / เดสก์ท็อป) ────────────────────────────┐
│  Next.js 16 บน Vercel (SSR + RSC + Server Actions)  ·  ไทย/อังกฤษ  ·  Dark-first    │
│  ├─ Storefront: หน้าแรก / ตลาดซอง / รายละเอียดซอง / แพ็กเกจเปิดซอง                 │
│  ├─ Member: กระเป๋าพอยต์ / เติมเงิน+สลิป / คลังการ์ด / Pokédex / คำขอจัดส่ง          │
│  └─ Admin: แดชบอร์ด / Master Card / Pack Control / Drop-Rate Studio / สลิป / ส่งของ   │
└───────────────┬──────────────────────────────────────────────┬──────────────────────┘
                │ anon key + RLS (อ่านอย่างเดียวที่ปลอดภัย)     │ service role (เฉพาะ server)
                ▼                                              ▼
┌──────────────────────────── Supabase ──────────────────────────────────────────────┐
│  Auth (email/password)        Storage: slips/, og/            Realtime: hits/topups   │
│  Postgres 17                                                                        │
│   ├─ public tables + RLS เข้ม (ลูกค้าเห็นของตัวเองเท่านั้น)                          │
│   ├─ RPC SECURITY DEFINER: open_pack / buyback / request_shipping / approve_topup…   │
│   └─ Ledger แบบ immutable + idempotency + audit_logs                                │
└───────────────┬─────────────────────────────────────────────────────────────────────┘
                │ sync job (Edge Function / cron / CLI)
                ▼
┌────────── แหล่งข้อมูลภายนอก ──────────┐
│ TCGdex (หลัก, ไม่ต้อง key)            │  → sets, cards, boosters(logo, artwork_front)
│ pokemontcg.io (สำรองรูป/ราคา)         │  → image fallback, TCGplayer/Cardmarket price
│ assets.tcgdex.net / images.* (CDN)    │  → รูปการ์ด hi-res (2.5:3.5)
└───────────────────────────────────────┘
```

**หลักการ 3 ข้อที่ผมจะยึด:**
1. **Client ไม่เคยเชื่อถือได้** — เบราว์เซอร์ส่งได้แค่ "intent" (ซองไหน, กี่ซอง, idempotency key) ส่วนราคา/การสุ่ม/ยอดพอยต์/ราคารับคืน เกิดใน Postgres ทั้งหมด
2. **ทุกอย่างที่กระทบเงิน ต้อง atomic** — `SELECT … FOR UPDATE` + `INSERT ledger` + `UPDATE balance` ใน transaction เดียว
3. **ทุกการเปลี่ยนแปลงต้องตรวจย้อนหลังได้** — `pack_opens.weights_snapshot`, `audit_logs`, `error_logs`, `sync_jobs`

---

## 3. แหล่งข้อมูลการ์ด & Catalog Sync Engine

### 3.1 ข้อค้นพบสำคัญ (ผมเช็กให้แล้ว)
- **pokemontcg.io**: ครอบคลุม 20,000+ ใบ / 170+ ชุด, มี `images.logo` + `images.symbol` ของชุด, รูปการ์ด hi-res, ราคา TCGplayer/Cardmarket — **แต่ถูก deprecate แล้ว** (ปิดรับคีย์ใหม่, คีย์เดิมถึง 1 มี.ค. 2027) และไม่มีอาร์ตปกซอง
- **TCGdex**: ฟรี, ไม่ต้อง auth, REST + GraphQL, **14 ภาษา**, ข้อมูลการ์ดมี `rarity`, `illustrator`, `variants` (normal/holo/reverse), `pricing` และที่สำคัญคือ object **`boosters[]` ที่มี `logo`, `artwork_front`, `artwork_back`** → ใช้เป็นแหล่งปกซองจริงได้บางชุด
- **สรุปสถาปัตยกรรม:** ใช้ **TCGdex = source of truth หลัก** และทำ `CatalogProvider` interface รองรับ `tcgdex | pokemontcg | manual` → อนาคตเปลี่ยนเจ้าได้โดยไม่ต้องรื้อ

### 3.2 กลยุทธ์การซิงก์ (Batch / Retry / Cache / Idempotent)
```
1) sync sets        → GET /v2/en/sets            → upsert sets + map era/series (160+ ชุด)
2) sync set detail  → GET /v2/en/sets/{id}       → brief cards + logo/symbol + boosters
3) sync cards       → ทีละชุด, batch 100–250     → upsert cards (ON CONFLICT id DO UPDATE)
4) enrich images    → ตรวจ HEAD 200 / content-type image → เลือก small/large
5) prices           → pricing จาก provider → market_price_thb (fallback: mapping จาก USD/EUR)
6) boosters         → booster artwork → packs (cover_mode = official_art)
```
- ทุกครั้งที่ซิงก์ = 1 แถวใน `sync_jobs` (stats: ชุดที่พบ/เพิ่ม/อัปเดต, การ์ด, รูปเสีย, เวลาที่ใช้, error)
- **Retry แบบ exponential backoff** (3 ครั้ง) + rate limiter ฝั่ง job (ไม่เกิน 10 req/s) + cache response 24 ชม.
- **Idempotent**: upsert ตาม `id` ภายนอก (`base1-4`) → กดซิงก์ซ้ำกี่ครั้งก็ไม่เกิดข้อมูลซ้ำ
- ปุ่มในหลังบ้าน: `ซิงก์ทั้งระบบ` / `ซิงก์ชุดเดียว` / `ซิงก์เฉพาะชุดใหม่` (diff จาก `updatedAt`) / `ตรวจรูปเสีย`
- ข้อจำกัดจริง: บางชุด (โดยเฉพาะ promo เก่า/ชุดใหม่ที่ยังไม่สแกน) **ยังไม่มีรูป** → ระบบจะ mark `image_status = missing` แล้วแสดง "ยังไม่มีภาพสแกน" แทนรูปแตก **ห้ามใช้รูปมั่ว** ตามนโยบายของคุณ

### 3.3 มาตรฐานรูปภาพ (Strict Media Policy) — วิธีบังคับใช้จริง
| ข้อกำหนด | กลไก |
|---|---|
| รูปการ์ดต้องตรงชื่อ/เลขใบ | ใช้ URL จาก provider ตาม `card.id` ตรงตัว ไม่มีการจับคู่ด้วยชื่อ |
| สัดส่วน 2.5:3.5 | `<CardImage>` ครอบด้วย `aspect-[5/7]` + `object-contain` |
| ไม่มีรูปแตก | `onError` → fallback component (gradient + ชื่อ + เลข) + `image_status` จาก DB |
| Lazy/Skeleton | `loading="lazy"`, `decoding="async"`, skeleton shimmer ระหว่างโหลด |
| เร็ว & ประหยัด | **ไม่ใช้ Vercel Image Optimization กับ 20,000 รูป** (จะชนโควต้า Hobby) → hotlink CDN ของ TCGdex (`.webp`) + `Cache-Control` + custom loader; รูปที่ใช้บ่อย (ซอง/OG) แคชเองใน Supabase Storage |

### 3.4 ปกซอง (Booster Pack Art) — แผน 3 ชั้น
1. **ชั้น 1 – Official booster artwork** จาก `boosters[].artwork_front` / `logo` ของ TCGdex (ชุดที่ทราบแน่ชัดว่าตรงชุด)
2. **ชั้น 2 – Official-Style Foil Pack Renderer** (คอมโพเนนต์ของเราเอง) สำหรับชุดที่ไม่มีอартจริง:
   - `set.logo` จริง + การ์ด Chase Card จริงของชุด + `set.symbol` จริง
   - ดีไซน์ฟอยล์มาตรฐานเดียวกันทุกชุด: ไล่สีจาก hash ของ `set_id` (deterministic), ฟอยล์ sweep, ขอบเงิน, แถบ "10 CARDS · 1 RARE+" ตาม config ซอง
   - Render ด้วย CSS/SVG ล้วน (คมทุกความละเอียด) + optional server render (Satori) สำหรับ OG image/LINE share
3. **ชั้น 3 – Fallback**: gradient + โลโก้ชุด + ชื่อชุด (ไม่ปล่อยว่าง)
> แอดมินสามารถอัปโหลดรูปปกซองเองทับได้รายซอง (manual override) เผื่อคุณได้รูปจริงมาทีหลัง

---

## 4. แนวทางดีไซน์ UI/UX

**ทิศทาง: "Obsidian Gallery" — แกลเลอรีการ์ดระดับพรีเมียม พื้นมืดจัด แสงฟอยล์เป็นพระเอก**

| องค์ประกอบ | ค่า |
|---|---|
| สีพื้น | `#08090C` (obsidian), surface `#12141B`, elevated `#191C25` |
| สีหลัก | Prism Violet `#7C5CFF` → Aurora Cyan `#22D3EE` (gradient), Gold `#F5C24B` สำหรับแรร์/แรร์ลิสต์ |
| สถานะ | success `#34D399`, warning `#FBBF24`, danger `#F87171`, muted `#8B93A7` |
| ฟอนต์ | Display: **Sora** · Body ละติน: **Inter** · ไทย: **IBM Plex Sans Thai** (next/font, self-host) |
| ธีม | Dark-first + Light mode สำหรับหน้าหลังบ้าน/เอกสาร (ลดเมื่อยตาเวลาทำงานนาน) |
| Grid | max-w 1280, 12 คอลัมน์, spacing 4/8/12/16/24/32, radius 16–24, glass card + subtle grain |
| Motion | 150–250ms micro, 400–900ms reveal; ทุก VFX ต้องมี `reduced-motion` fallback |
| ระดับ VFX | Tier 1 นุ่มนวล → Tier 5 แจ็กพอต (aura + prismatic burst + confetti + banner มูลค่า) ผูกกับ `rarity_tiers.vfx_level` ใน DB (ปรับได้ไม่ต้องแก้โค้ด) |
| มือถือ | Bottom action bar, ปุ่มใหญ่ ≥44px, ทดสอบ 360px ขึ้นไป; หน้าเปิดซองใช้ full-screen immersive mode |

**ชื่อแบรนด์ 3 ตัวเลือก** (ผมหลีกเลี่ยงคำว่า Poké/Pokémon ในชื่อแบรนด์เพื่อลดความเสี่ยงเครื่องหมายการค้า):

| # | ชื่อ | Tagline | บุคลิก / ภาพจำ |
|---|---|---|---|
| **1 ⭐** | **VAULTRA** | *“เปิดในตำนาน · เก็บไว้ในคลัง”* | Vault + Ultra — สั้น จำง่าย เป็นเจ้าของได้ ใช้ได้ทั้งไทย/สากล, โทน obsidian+gold, โลโก้รูปเพชร/ห้องนิรภัย |
| 2 | **AURORA PACKS** | *“Every rip, a light show.”* | ออโรร่า holo, ไล่สีเขียวมิ้นต์-ม่วง, ดูพรีเมียมสายแฟชั่น |
| 3 | **PACKVERSE** | *“The universe of pulls.”* | จักรวาล/เกมมิ่ง霓虹, ม่วง-ฟ้า neon, สาย live-ticker/esports |

> ชื่อโดเมน/โซเชียลจะเช็กให้จริงอีกครั้งตอนจด (เช่น vaultra.gg / vaultra.co.th) — ถ้าคุณมีชื่อในใจแล้วบอกได้เลย

---

## 5. แผนผังฐานข้อมูล Supabase

### 5.1 หลักการ
- เงิน/พอยต์เป็น **integer** ทั้งหมด (`points bigint`) — 1 บาท = 1 พอยต์ (ปรับได้ใน `settings`)
- **Immutable ledger**: `wallet_ledger` เพิ่มได้อย่างเดียว (RLS ห้าม update/delete) และเก็บ `balance_before` / `balance_after`
- ทุกตารางเปิด **RLS** และมี policy แยก `anon` / `authenticated` / `admin` (ผ่าน `is_admin()` / `is_staff()` แบบ SECURITY DEFINER)
- Index ครบตามคอลัมน์ที่กรอง/ค้นจริง: `cards(set_id)`, `cards(rarity_code)`, `cards(name gin_trgm)`, `vault_items(user_id,status)`, `wallet_ledger(user_id,created_at)`, `topups(status,created_at)`, `pull_items(created_at)`

### 5.2 ตารางหลัก (24 ตาราง)

| กลุ่ม | ตาราง | หน้าที่ / คอลัมน์สำคัญ |
|---|---|---|
| คน | `profiles` | ผูก `auth.users.id`, `role(customer/staff/admin)`, `status(active/banned)`, `locale`, `display_name` |
| | `addresses` | ที่อยู่หลายรายการ, `is_default` |
| เงิน | `wallet_accounts` | `user_id PK`, `balance_points`, CHECK ≥ 0 |
| | `wallet_ledger` | `delta_points`, `balance_before/after`, `type`, `ref_type/ref_id`, `idempotency_key UNIQUE`, `admin_id`, `note` |
| | `idempotency_keys` | เก็บ response ของ RPC เพื่อ replay ได้ (กันกดเบิ้ล) |
| | `topups` | `amount_thb`, `points`, `bonus_points`, `ref_code`, `status`, `slip_path`, `slip_hash UNIQUE`, `reviewed_by`, `reject_reason`, `expires_at` |
| | `coupons` / `coupon_redemptions` | โค้ดพอยต์/ส่วนลด, limit ต่อคน, ช่วงเวลา |
| แค็ตตาล็อก | `eras` | ยุค/ซีรีส์ + ลำดับการแสดง (Base → Neo → e-Card → EX → DP → PL → HGSS → BW → XY → SM → SWSH → SV) |
| | `sets` | `id` (เช่น `base1`), `name`, `series`, `era_id`, `release_date`, `printed_total`, `logo_url`, `symbol_url`, `source` |
| | `cards` | `id`, `set_id`, `name`, `number`, `rarity_code`, `supertype`, `types[]`, `hp`, `artist`, `image_small/large`, `image_status`, `market_price_thb`, `buyback_points`, `is_chase`, `is_featured`, `weight_override` |
| | `rarity_tiers` | `code`, `name_th/en`, `sort_order`, `vfx_level`, `default_weight`, `default_buyback_pct` |
| ซอง | `packs` | `slug`, `set_id?`, `cover_mode(official_art/foil_render/manual)`, `cover_image_url`, `hero_card_id`, `price_points`, `cards_per_pack`, `status(draft/active/paused/sold_out/archived)`, `stock_total/sold`, `per_user_daily_limit`, `sale_start/end`, `guarantees jsonb`, `is_oripa` |
| | `pack_tiers` | น้ำหนักต่อระดับ rarity ของซองนั้น (+ `min_guaranteed`) — ใช้ตรวจ sum = 100% |
| | `pack_pool` | การ์ดในพูล + `weight_multiplier` (per-card override) + `is_excluded` |
| | `pack_schedules` | ตั้งเวลาเปิด/ปิดขายล่วงหน้า (optional, ใช้กับ cron) |
| เปิดซอง | `pack_opens` | `user_id`, `pack_id`, `quantity`, `cost_points`, `idempotency_key`, `seed`, `weights_snapshot jsonb`, `created_at` |
| | `pull_items` | ผลรายใบ: `card_id`, `rarity_code`, `slot_index` |
| คลัง | `vault_items` | `user_id`, `card_id`, `status(in_vault/buyback_sold/shipping_pending/shipped/delivered)`, `buyback_points_snapshot`, `acquired_at` |
| ส่งของ | `shipping_requests` / `shipping_request_items` | `address_snapshot jsonb`, `status`, `fee_points`, `carrier`, `tracking_no`, timestamps |
| ระบบ | `settings` | key-value jsonb (ชื่อร้าน/โลโก้/PromptPay/rate/ค่าส่ง/kill-switch) |
| | `audit_logs` | actor, action, entity, before/after jsonb, ip, ua — ทุกอย่างที่แอดมินทำ |
| | `error_logs` | level, message, stack, context, route, user_id |
| | `sync_jobs` | provider, scope, status, stats jsonb, error |
| | `notifications` | แจ้งเตือนในแอป (สลิปอนุมัติ/ถูกตีกลับ/พัสดุออก) |
| | `rate_limits` | sliding window ต่อ key (login/slip/coupon/open) |

**Views สำหรับหน้าเว็บ:** `v_recent_hits` (ผลเปิดล่าสุด ≥ rarity ที่กำหนด, ปิดชื่อผู้ใช้บางส่วน), `v_set_progress` (การ์ดที่ถือต่อชุด), `v_dashboard_kpi` (ยอดเติม/เปิด/RTP รายวัน), `v_public_settings` (เฉพาะ key ที่เปิดเผยได้)

### 5.3 RPC หลัก (ทั้งหมด `SECURITY DEFINER`, `search_path = ''`, ตรวจสิทธิ์ในฟังก์ชัน)

| RPC | ผู้เรียก | กลไกกันโกง/กันซ้ำ |
|---|---|---|
| `open_pack(p_pack_id, p_qty, p_idem)` | ลูกค้า | lock wallet `FOR UPDATE` → ตรวจ status/เวลา/stock/limit รายวัน → หักพอยต์ → สุ่มราย tier + guarantee + pity → insert pulls + vault → คืนผลพร้อมยอดใหม่ |
| `buyback_cards(p_vault_ids[], p_idem)` | ลูกค้า | ตรวจเจ้าของ + `status=in_vault` ทุกใบ → ใช้ `buyback_points_snapshot` (ไม่ให้ client ส่งราคา) → เครดิต + ledger |
| `request_shipping(p_vault_ids[], p_address_id, p_idem)` | ลูกค้า | snapshot ที่อยู่, คิดค่าส่งจาก settings, เปลี่ยนสถานะเป็น `shipping_pending` |
| `submit_topup(p_amount, p_points, p_slip_path, p_slip_hash, p_ref_code)` | ลูกค้า | `slip_hash UNIQUE` กันสลิปซ้ำทั้งระบบ + rate limit + ไฟล์ ≤ 5MB jpg/png/webp |
| `approve_topup(p_id, p_note)` | admin/staff | lock แถว topup (ต้อง `pending`) → เครดิต + ledger + audit (atomic ครั้งเดียว) |
| `reject_topup(p_id, p_reason)` | admin/staff | เปลี่ยนสถานะ + แจ้งเตือน + audit |
| `redeem_coupon(p_code, p_idem)` | ลูกค้า | lock coupon → ตรวจ limit/ช่วงเวลา → เครดิต + ledger |
| `admin_adjust_points(p_user, p_delta, p_reason)` | admin | **บังคับ** reason (≥ 8 ตัวอักษร) + audit log + ledger `admin_adjust` |
| `admin_set_pack_rates(p_pack_id, p_tiers jsonb)` | admin | ตรวจ `sum(weight) = 100 ± 0.01` + ตรวจว่า pool ไม่ว่าง + บันทึก before/after |
| `admin_simulate_pack(p_pack_id, p_runs 1000)` | admin | Monte Carlo ฝั่ง DB ล้วน (ไม่เขียนข้อมูลจริง) คืน EV / RTP / distribution / hit rate |
| `admin_bulk_toggle(p_scope, p_value)` | admin | เปิด/ปิดยกชุด/ยกยุค + kill switch ทั้งระบบ (`settings.store_status = maintenance`) |
| `admin_update_prices(p_mode, p_payload)` | admin | ตั้งสูตร buyback % ของ market price ตาม tier หรือ override รายใบ |
| `admin_toggle_user(p_user, p_status, p_reason)` | admin | แบน/ระงับ + audit |
| `admin_fulfill_shipping(p_id, p_status, p_carrier, p_tracking)` | admin/staff | เปลี่ยนสถานะ + แจ้งเตือนลูกค้า |

**Idempotency:** ทุก RPC ที่กินเงินรับ `p_idempotency_key` (uuid จาก client) — ถ้าคีย์ซ้ำจะคืน response เดิมทันที ไม่ทำงานซ้ำ (บวก unique index บน `wallet_ledger.idempotency_key` เป็นด่านที่สอง)

### 5.4 RLS สรุป
- `profiles`: อ่านของตัวเอง / admin อ่านทั้งหมด; แก้ได้เฉพาะ `display_name`, `locale`, `avatar` (คุมด้วย trigger)
- `wallet_*`, `vault_items`, `topups`, `shipping_*`, `pull_items`: เจ้าของเท่านั้น (`user_id = auth.uid()`); **ไม่มี policy INSERT/UPDATE ตรงให้ role `authenticated`** → เขียนได้ผ่าน RPC เท่านั้น
- `sets`, `cards`, `packs`, `pack_tiers`, `pack_pool`: `anon` + `authenticated` อ่านได้ (การ์ด/ซองที่ `status=active` สำหรับ packs; tiers/pool เปิดอ่านเพื่อความโปร่งใสเรื่องเรต)
- `coupons`, `audit_logs`, `error_logs`, `sync_jobs`, `settings`(เต็ม): admin/staff เท่านั้น
- Storage `slips`: เขียนได้เฉพาะ path ของตัวเอง, อ่านได้เฉพาะเจ้าของ + staff; bucket เป็น private + signed URL อายุสั้น

---

## 6. Drop Rate & RTP Studio (หัวใจของกำไร)

### 6.1 อัลกอริทึมสุ่ม (server-side เท่านั้น)
```
open_pack → สำหรับแต่ละ slot:
  1) สุ่ม tier ตามน้ำหนัก pack_tiers (cumulative weight)
  2) ตรวจ guarantee: ถ้าจำนวน Rare+ ในซองยังไม่ถึงขั้นต่ำ → upgrade slot สุดท้าย
  3) ตรวจ pity: ถ้า user เปิดซองนี้ต่อเนื่องครบ N ซองโดยไม่ได้ Rare+ → บังคับ tier แรร์
  4) ภายใน tier: สุ่มการ์ดจาก pack_pool ด้วย weight = 1 × weight_multiplier (ยกเว้นซ้ำในซองเดียวกันตาม config)
  5) บันทึก seed + weights_snapshot ลง pack_opens เพื่อตรวจย้อนหลัง/พิสูจน์ความโปร่งใส
```

### 6.2 สูตรที่หน้าแอดมินต้องโชว์แบบเรียลไทม์
```
EV_per_pack  = Σ_tier ( P(tier) × avg_buyback_value(tier, pool) ) + Σ_guarantee bonus
RTP_%        = EV_per_pack ÷ price_points × 100
Profit_margin= (price_points − EV_per_pack) ÷ price_points
```
- **Guardrail:** เตือนสีเหลืองถ้า `RTP > 85%`, แดงถ้า `RTP > 95%` (ขายขาดทุน), เตือนถ้า `RTP < 40%` (ลูกค้าไม่พอใจ/ผิดกฎหมายคุ้มครองผู้บริโภคด้านความโปร่งใส) — ค่า threshold แก้ได้ใน settings
- **บังคับ:** ปุ่ม Save จะ disable ถ้า `Σ weight ≠ 100` หรือ pool ว่าง หรือการ์ดใน pool ไม่มี `buyback_points`
- **Monte Carlo 1,000 ซอง:** รันใน DB คืนค่า `hit rate จริงต่อ tier`, ค่าเบี่ยงเบนจากทฤษฎี, EV จริง, top pulled cards → กดดูได้ก่อนเปิดขายจริง
- **Transparency ฝั่งลูกค้า:** หน้า "อัตราดรอป" แสดง % ต่อ tier (ปัดเป็น 0.01%) + จำนวนการ์ดในพูล + การ์ด Chase พร้อมราคารับคืน — ตรงกับที่ผู้ใช้เห็นตอนเปิดจริง

---

## 7. ระบบเติมเงิน & การชำระเงิน

```
[ลูกค้า] เลือกแพ็กเกจ/กรอกยอด → rpc_create_topup()
   → สร้าง ref_code + QR PromptPay (EMVCo payload สร้างฝั่ง server, ฝังยอดเป๊ะ) + countdown 15 นาที
   → อัปโหลดสลิป (validate type/size/hash) → upload Storage (path ส่วนตัว) → rpc_submit_topup()
   → สถานะ pending (Realtime อัปเดตหน้าจอทันทีเมื่อแอดมินกด)
[แอดมิน] Top-Up Approval Center → ดูสลิปเต็มจอ + ประวัติสลิปซ้ำ (slip_hash) + ยอดตรง/ไม่ตรง
   → approve_topup() (atomic) / reject_topup(reason) → ลูกค้าได้ notification
```
- **PaymentProvider interface:** `createIntent()`, `verifySlip()`, `handleWebhook()` — ตอนนี้ใช้ `ManualSlipProvider`; อนาคตเสียบ `SlipOKProvider`, `OmiseProvider`, `StripeProvider` ได้โดยไม่แตะ UI
- **QR PromptPay** สร้างจาก payload มาตรฐาน EMVCo (BOT) ฝั่ง server — ไม่พึ่ง library ฝั่ง client
- **Anti-fraud พื้นฐาน:** slip_hash ไม่ซ้ำ, 1 ref_code ต่อ 1 สลิป, ยอดต้องตรง (±0), จำกัด 5 สลิป/ชม., แจ้งเตือนแอดมินถ้าคนเดียวกันส่งสลิปซ้ำหลายครั้ง

---

## 8. โครงสร้างโค้ด (Clean Modular)

```
src/
  app/(storefront)/…          หน้าแรก, marketplace, pack/[slug], live, help, legal
  app/(member)/account/…      wallet, topup, vault, pokedex, shipping, settings
  app/(admin)/admin/…         dashboard, cards, packs, rates, topups, fulfillment, users, coupons, sync, settings, logs
  app/api/…                   webhook, og-image, health
  core/                       config, i18n, types, money, errors, supabase clients
  services/                   catalog, packs, wallet, topup, vault, shipping, admin, simulation
  components/ui/              design system
  components/pack/            3D pack, tear, card flip, rarity VFX, audio
  components/card/            CardImage, HoloCard, RarityBadge
  supabase/migrations/        SQL idempotent (0001_init … 00xx_rpc)
  scripts/                    sync-catalog.ts, seed.ts, verify-media.ts, mc-sim.ts
  tests/                      unit, sql, e2e
```
- ทุกหน้า: `error.tsx` + `loading.tsx` + `not-found.tsx` + Empty State + Toast
- Error → `error_logs` (server) และ Sentry-ready hook (optional)

---

## 9. แผนทดสอบ 5 ด่าน (ผมจะรันเองทั้งหมดก่อนส่ง)

| ด่าน | วิธีทดสอบ | เกณฑ์ผ่าน |
|---|---|---|
| 1. Build & Static | `tsc --noEmit`, `next lint`, `next build`, `prettier --check` | 0 error, 0 warning |
| 2. DB & Security | SQL test: anon พยายาม update wallet, insert ledger, อนุมัติสลิป, อ่าน vault คนอื่น → ต้องถูก RLS ปฏิเสธ; ยิง `open_pack` พร้อมกัน 5 ครั้งคีย์เดียวกัน → หักพอยต์ครั้งเดียว; 2 คีย์ต่างกันแต่พอยต์ไม่พอ → ใบที่สอง fail ทั้งคู่ไม่ partial | ผ่าน 100% |
| 3. Catalog & Media | นับ sets/cards จริง, สุ่มตรวจ 50 รูปการ์ด + 50 ปกซอง, HEAD request หา 404 | 0 รูปแตก, ตัวเลขตรงรายงาน |
| 4. Drop-Rate Math | Monte Carlo 100,000 ซองเทียบ weight ที่ตั้ง (chi-square), ตรวจ EV/RTP | คลาดเคลื่อน < ±1.5% ที่ n=100k |
| 5. E2E จริง | Playwright: สมัคร→เติม→อนุมัติ→เปิด 1/5/10 ซอง→ขายคืน→ขอส่ง→แอดมินใส่เลขพัสดุ→ปิดขายซอง→ลองซื้อต้องไม่ได้ + responsive 360/768/1440 + สลับภาษา | ผ่านทุก scenario |

---

## 10. แผนส่งมอบ & ลำดับงาน

| เฟส | งาน | ผลลัพธ์ที่คุณเห็น |
|---|---|---|
| **2** | Migrations + RLS + RPC + seed + Sync Engine รันเข้าฐานจริง | รายงาน: จำนวนชุด/การ์ดที่ซิงก์, ตัวอย่างรูป, ผล SQL security test |
| **3A** | Storefront + หน้าเลือกซอง + รายละเอียดซอง + ระบบเปิดซอง/VFX/เสียง | Preview link ให้ลองกดจริง |
| **3B** | Wallet/Top-up/Vault/Pokédex/Shipping + Admin ครบทุกโมดูล | Preview link + บัญชีทดสอบ |
| **4** | รัน 5 ด่านตรวจ + แก้จนผ่าน | รายงานผลตรวจทุกข้อ |
| **5** | Deploy Vercel production + ผูก Supabase + คู่มือ + บัญชีทดสอบ | ลิงก์จริง + คู่มือ |

**ประมาณการ:** 5–7 รอบการทำงาน (ผมจะหยุดรายงานเป็น checkpoint ทุกเฟส ไม่ปล่อยยาวจนคุณตามไม่ทัน)

---

## 11. ความเสี่ยง & การจัดการ (พูดตรง ๆ แบบมืออาชีพ)

| ความเสี่ยง | ผลกระทบ | วิธีจัดการ |
|---|---|---|
| **Supabase org นี้มี 2 โปรเจกต์อยู่แล้ว** (WebsiteBuffet_db, MarketWeb) แผนฟรีจำกัด 2 โปรเจกต์ active | อาจสร้างโปรเจกต์ใหม่ไม่ได้ | ⭐ แนะนำ Pro $25/เดือน แล้วสร้างโปรเจกต์ใหม่แยกขาด (ปลอดภัยสุด, มี backup รายวัน) / ทางเลือกฟรี: ใช้ schema แยกชื่อ `pokebet` ในโปรเจกต์เดิม (แชร์ auth + โควต้า 500MB) / ทางเลือกที่ 3: pause โปรเจกต์เก่า 1 ตัว |
| pokemontcg.io ถูกเลิกใช้ มี.ค. 2027 | รูป/ราคาอาจหาย | ใช้ TCGdex เป็นหลัก + adapter สลับแหล่ง + เก็บ `image_status` และ mirror รูปสำคัญไว้ Storage |
| รูปการ์ดเป็นลิขสิทธิ์ของ The Pokémon Company / ผู้สแกน | ใช้เชิงพาณิชย์มีความเสี่ยง | ใช้ hotlink ตามเงื่อนไขแหล่งข้อมูล, ระบุเครดิต, และก่อนเปิดขายจริงควรมี legal review + สัญญา/ใบอนุญาตถ้าจะ scale |
| ลักษณะธุรกิจ (สุ่มของรางวัลมูลค่าจริง + รับซื้อคืนเป็นพอยต์) | อาจเข้าข่ายกฎหมายการพนัน/ e-Money ในไทย | ออกแบบให้ **พอยต์ไหลเวียนในระบบเท่านั้น (ไม่ถอนเป็นเงินสด)**, เกต 18+, T&C/กติกาการสุ่มชัดเจน, แสดงอัตราดรอปโปร่งใส — ก่อนเปิดจริงควรให้ทนายตรวจ 1 ครั้ง (ผมทำเอกสารกติกา/ข้อกำหนดให้ได้) |
| ต้นทุนรูปภาพ/แบนด์วิดท์เมื่อมีคนใช้เยอะ | เกินโควต้า Hobby | ไม่อุ่นเครื่อง image optimizer, ใช้ webp + cache, mirror รูปที่ใช้บ่อย, scale ขึ้น Pro เมื่อจำเป็น |

---

## 12. สิ่งที่ผมจะใส่ให้เป็นค่าเริ่มต้น (ถ้าคุณไม่ระบุ)

- แบรนด์: **VAULTRA** · ธีม Obsidian Gallery · ไทยเป็นภาษาเริ่มต้น
- อัตราแลกเปลี่ยน 1 บาท = 1 พอยต์ · ค่าส่ง 50 พอยต์ (ฟรีเมื่อครบ 1,500 พอยต์)
- ซองเริ่มต้น: ชุดละ 1 ซอง (Base → Scarlet & Violet) จำนวนการ์ดต่อซอง 10 ใบ, ราคา 199 พอยต์ (ปรับได้รายซอง), การันตี Rare+ 1 ใบ, pity ที่ 15 ซอง
- ซองที่เปิดขายวันแรก: **ครบทุกยุค 12 ชุดคัดสรร** (Base, Neo Genesis, EX Ruby, DP, HGSS, BW, XY Evolutions, SM Cosmic Eclipse, SWSH Evolving Skies, SV 151, SV Paldea Evolved, ชุดล่าสุด) — ที่เหลือตั้ง `draft` ให้คุณกดเปิดเองทีละชุด
- บัญชีทดสอบ: `customer@demo.vaultra` (พอยต์ 10,000) / `admin@demo.vaultra` (role admin)
- Buyback: 65% ของ market price โดย default แยกตาม tier (Common 40% → Secret Rare 80%) ปรับได้ในหลังบ้าน

---

## 13. สรุปสิ่งที่ต้องได้รับการยืนยัน (ตอบครั้งเดียว)

1. **ชื่อแบรนด์:** VAULTRA (แนะนำ) / AURORA PACKS / PACKVERSE / ชื่อของคุณเอง
2. **โปรเจกต์ Supabase:** สร้างใหม่บน Pro (แนะนำ) / ใช้ schema แยกในโปรเจกต์เดิม (ฟรี) / pause โปรเจกต์เก่า
3. **การเงินเฟสแรก:** อัปโหลดสลิป + แอดมินอนุมัติ (แนะนำ — พร้อมเสียบ API ภายหลัง) / ต่อ Payment Gateway จริงทันที (ต้องมีคีย์ + ค่าธรรมเนียม)
4. **ขอบเขตซองที่เปิดขายวันแรก:** 12 ชุดคัดสรร (แนะนำ) / เปิดทุกชุดพร้อมกัน (~200 ซอง)

> ถ้าคุณตอบ "ใช้ค่าแนะนำทั้งหมด" ผมจะเริ่มเฟส 2 ทันที และจะไม่ถามเรื่องพวกนี้อีก
