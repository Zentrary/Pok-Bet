# SEO — สรุปว่าอะไรเสร็จแล้ว / อะไรต้องกดเอง (ฉบับคนไม่แตะโค้ด)

## คำตอบสั้น
เว็บ **พร้อมให้ Google/Bing เก็บ index แล้ว** ฝั่งโค้ดไม่มีอะไรบล็อก (robots เปิด, sitemap ครบ, title/description/OG ครบทุกหน้า)
แต่ **การ "กดส่ง" ให้ search engine รู้จักเว็บ เป็นเรื่องของบัญชีคุณ** — ผมล็อกอิน Google แทนคุณไม่ได้ และใน sandbox นี้ต่อเน็ตออกนอกได้เฉพาะ GitHub/npm/PyPI จึงเปิด google.com ไม่ได้

**ไม่ต้องเข้า GitHub และไม่ต้องรีเว็บ/รีดีพลอยเอง** ถ้าแค่ต้องการให้เว็บถูกค้นเจอ — ทำครั้งเดียวที่ Google Search Console

## สิ่งที่ผมทำให้แล้ว (ฝั่งเว็บ)
| รายการ | สถานะ |
|---|---|
| `robots.txt` เปิดให้ crawl ยกเว้น `/admin /account /login /register /api/` | ✅ |
| `sitemap.xml` มี 34 URL รวม **10 กล่องสุ่ม** ครบ | ✅ |
| ทุกหน้ากล่องมี `<title>`, `description`, `canonical`, `og:image` (JPEG 1200×630), `og:type`, `twitter:card` | ✅ |
| `<h1>` มาใน HTML แรก (ไม่ต้องรอ JS) | ✅ |
| JSON-LD (Organization + WebSite) ให้ Google ผูกชื่อ "TCGBet" กับโดเมน | ✅ |
| รองรับ meta tag ยืนยันสิทธิ์ทั้ง Google และ Bing ผ่าน env var (ไม่ต้องแก้โค้ด) | ✅ |

## สิ่งที่ต้องมี "คุณ" ทำ — ครั้งเดียว ประมาณ 10 นาที

### A. Google Search Console
1. เปิด <https://search.google.com/search-console> → **Add property** → เลือก **Domain** → พิมพ์ `tcg-bet.vercel.app`
2. Google จะให้ TXT record — ถ้าไม่สะดวกแก้ DNS ให้เลือก **URL prefix** แล้วใช้วิธี **HTML tag** แทน (ง่ายสุด)
3. คัดลอกค่าใน `content="..."` มาใส่เป็น env var ใน Vercel
   - Name: `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`
   - Value: ค่าที่ Google ให้ (เฉพาะตัวค่า ไม่ต้องใส่ `<meta ...>`)
   - Environment: Production → **Redeploy 1 ครั้ง**
4. กลับไปกด **Verify** ใน Search Console
5. เมนู **Sitemaps** → พิมพ์ `sitemap.xml` → **Submit**
6. เมนู **URL Inspection** → วางลิงก์กล่องที่อยากให้ขึ้นก่อน เช่น
   `https://tcg-bet.vercel.app/games/lootbox/hypercar-vault` → **Request indexing**
   (ทำ 5–10 ลิงก์ที่สำคัญพอ ไม่ต้องทำทั้ง 34)

### B. Bing Webmaster Tools (ไม่บังคับ แต่ฟรีและเร็ว)
1. <https://www.bing.com/webmasters> → Add site (import จาก Search Console ได้เลย)
2. ถ้าใช้วิธี meta tag: env var `NEXT_PUBLIC_BING_SITE_VERIFICATION` = ค่า `msvalidate.01`
3. Submit `sitemap.xml` เหมือนกัน

### C. หลัง deploy
- เปิด <https://tcg-bet.vercel.app/robots.txt> และ `/sitemap.xml` ดูว่าขึ้นจริง
- แชร์ลิงก์กล่องใน LINE/Facebook ดูว่าขึ้นการ์ดพรีวิว (ตอนนี้เป็น JPEG แล้ว ไม่ใช่ WebP ที่มักไม่ขึ้น)

## ต้องรอกี่วัน
- **Bing**: 1–3 วัน
- **Google**: ปกติ 3–14 วันสำหรับหน้าใหม่ บางทีเป็นเดือนถ้าเว็บใหม่มาก — "Request indexing" ช่วยเร่งแต่ไม่รับประกัน
- ค้นด้วย `site:tcg-bet.vercel.app` เพื่อดูว่าถูกเก็บไปกี่หน้า (จำกัดผลลัพธ์ แต่พอเห็นภาพ)

## เรื่องที่ต้องรู้ไว้ (สำคัญกับธุรกิจ)
1. **โดเมน `.vercel.app` เป็นซับโดเมนฟรี** — ถ้าอยากให้ค้นชื่อ "TCGBet" เจอง่ายและดูน่าเชื่อถือ ควรผูกโดเมนจริง (เช่น `tcgbet.com`) แล้วตั้ง 301 จาก vercel.app มาที่โดเมนใหม่ **ก่อน** ลงทุนทำ SEO
2. เนื้อหาเว็บเป็นเกม/พอยต์เสมือน — บางประเทศ/บางนโยบายโฆษณา (Google Ads, Meta Ads) จำกัดหมวดนี้ การค้นหาแบบ organic ไม่โดนแบบนั้น แต่การยิงโฆษณาอาจโดน
3. **ห้ามซื้อ backlink / ใช้ฟาร์มลิงก์** — เสี่ยง penalty และกู้ยาก

## สรุป 1 บรรทัด
โค้ดพร้อม 100% · สิ่งที่เหลือคือคุณล็อกอิน Search Console → Verify → Submit sitemap → Request indexing ครั้งเดียว (ไม่ต้องแตะ GitHub)
