"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

export type Lang = "th" | "en";

const dict = {
  "nav.home": ["หน้าแรก", "Home"],
  "nav.packs": ["ซองการ์ด", "Packs"],
  "nav.live": ["เปิดล่าสุด", "Live Hits"],
  "nav.vault": ["คลังการ์ด", "My Vault"],
  "nav.leaderboard": ["กระดานผู้นำ", "Leaderboard"],
  "nav.wallet": ["กระเป๋าพอยต์", "Wallet"],
  "nav.admin": ["หลังบ้าน", "Admin"],
  "nav.login": ["เข้าสู่ระบบ", "Sign in"],
  "nav.register": ["สมัครสมาชิก", "Sign up"],
  "nav.logout": ["ออกจากระบบ", "Sign out"],
  "nav.hello": ["สวัสดี", "Hello"],
  "common.loading": ["กำลังโหลด...", "Loading..."],
  "common.search": ["ค้นหา", "Search"],
  "common.all": ["ทั้งหมด", "All"],
  "common.save": ["บันทึก", "Save"],
  "common.cancel": ["ยกเลิก", "Cancel"],
  "common.confirm": ["ยืนยัน", "Confirm"],
  "common.close": ["ปิด", "Close"],
  "common.points": ["พอยต์", "pts"],
  "common.baht": ["บาท", "THB"],
  "common.empty": ["ยังไม่มีข้อมูล", "Nothing here yet"],
  "common.error": ["เกิดข้อผิดพลาด", "Something went wrong"],
  "home.badge": ["แพลตฟอร์มเปิดซองการ์ดระดับพรีเมียม", "Premium Pokémon pack opening"],
  "home.title1": ["เปิดซองในตำนาน", "Rip the classics."],
  "home.title2": ["เก็บไว้ในคลังของคุณ", "Keep them in your vault."],
  "home.sub": [
    "ทุกชุดตั้งแต่ Base Set 1999 จนถึงชุดล่าสุด พร้อมแอนิเมชันเปิดซอง 3D เสียงประกอบ และระบบขายคืนเป็นพอยต์ทันที",
    "Every set from Base Set 1999 to today — 3D opening animations, sound design and instant point buyback.",
  ],
  "home.cta": ["เลือกซองการ์ด", "Browse packs"],
  "home.cta2": ["ดูการ์ดที่เพิ่งเปิด", "See recent pulls"],
  "home.ticker": ["เปิดล่าสุด", "Live pulls"],
  "home.featured": ["ซองแนะนำ", "Featured packs"],
  "home.allpacks": ["ดูซองทั้งหมด", "All packs"],
  "home.stats.packs": ["ซองในระบบ", "Packs"],
  "home.stats.cards": ["การ์ดในแค็ตตาล็อก", "Cards"],
  "home.stats.sets": ["ชุดการ์ด", "Sets"],
  "home.how": ["เปิดซองยังไง", "How it works"],
  "home.how1": ["เลือกซอง", "Pick a pack"],
  "home.how1d": ["ทุกยุค ทุกซีรีส์ พร้อมอัตราดรอปโปร่งใส", "Every era with transparent drop rates."],
  "home.how2": ["ฉีกซอง", "Tear it open"],
  "home.how2d": ["แอนิเมชัน 3D เสียงฟอยล์ และแสงสะท้อน", "3D foil tilt, tear physics and sound."],
  "home.how3": ["เก็บหรือขายคืน", "Keep or cash in"],
  "home.how3d": ["เก็บเข้าคลัง ขายคืนเป็นพอยต์ หรือขอรับการ์ดจริง", "Vault it, sell it back, or ship it home."],
  "packs.title": ["ซองการ์ดทั้งหมด", "All packs"],
  "packs.sub": ["กรองตามยุค ซีรีส์ ราคา และค้นหาชื่อการ์ดที่อยากล่า", "Filter by era, series, price or chase card."],
  "packs.sort.new": ["มาใหม่ก่อน", "Newest"],
  "packs.sort.price": ["ราคาน้อยไปมาก", "Price: low to high"],
  "packs.sort.featured": ["แนะนำ", "Featured"],
  "packs.search.ph": ["ค้นหาชื่อซอง / ชุด / โปเกมอน", "Search pack, set or Pokémon"],
  "pack.cards": ["การ์ดต่อซอง", "cards per pack"],
  "pack.odds": ["อัตราดรอป", "Drop rates"],
  "pack.chase": ["การ์ดเด่นในซองนี้", "Chase cards"],
  "pack.pool": ["การ์ดในพูล", "Cards in pool"],
  "pack.open1": ["เปิด 1 ซอง", "Open 1"],
  "pack.open5": ["เปิด 5 ซอง", "Open 5"],
  "pack.open10": ["เปิด 10 ซอง", "Open 10"],
  "pack.soldout": ["ขายหมดแล้ว", "Sold out"],
  "pack.paused": ["ปิดการขายชั่วคราว", "Paused"],
  "pack.draft": ["ยังไม่เปิดขาย", "Coming soon"],
  "pack.buyback": ["รับซื้อคืน", "Buyback"],
  "pack.insufficient": ["พอยต์ไม่พอ", "Not enough points"],
  "open.tilt": ["เอียงซองด้วยเมาส์/นิ้ว", "Tilt the pack"],
  "open.tear": ["ปาดเพื่อฉีกซอง", "Swipe to tear"],
  "open.tap": ["แตะเพื่อพลิกการ์ด", "Tap to flip"],
  "open.skip": ["เปิดทั้งหมด", "Reveal all"],
  "open.summary": ["สรุปผลการเปิด", "Pull summary"],
  "open.keep": ["เก็บเข้าคลังทั้งหมด", "Keep all in vault"],
  "open.sell": ["ขายคืนทั้งหมด", "Sell all back"],
  "open.again": ["เปิดซองต่อ", "Open again"],
  "open.sold": ["ขายคืนแล้ว", "Sold back"],
  "open.bigwin": ["แจ็กพอต!", "JACKPOT!"],
  "wallet.title": ["กระเป๋าพอยต์", "Wallet"],
  "wallet.balance": ["พอยต์คงเหลือ", "Available points"],
  "wallet.topup": ["เติมพอยต์", "Top up"],
  "wallet.history": ["ประวัติพอยต์", "Point history"],
  "wallet.nohistory": ["ยังไม่มีธุรกรรม", "No transactions yet"],
  "wallet.rate": ["อัตราแลกเปลี่ยน", "Exchange rate"],
  "topup.title": ["เติมพอยต์ด้วย PromptPay", "Top up with PromptPay"],
  "topup.amount": ["จำนวนเงิน (บาท)", "Amount (THB)"],
  "topup.create": ["สร้าง QR PromptPay", "Create PromptPay QR"],
  "topup.scan": ["สแกนจ่ายด้วยแอปธนาคาร", "Scan with your banking app"],
  "topup.upload": ["อัปโหลดสลิป", "Upload slip"],
  "topup.uploaded": ["ส่งสลิปแล้ว รอแอดมินตรวจสอบ", "Slip sent, waiting for review"],
  "topup.min": ["ขั้นต่ำ", "Minimum"],
  "topup.expires": ["หมดอายุใน", "Expires in"],
  "vault.title": ["คลังการ์ดของฉัน", "My vault"],
  "vault.sub": ["การ์ดทุกใบที่คุณเปิดได้", "Every card you have pulled."],
  "vault.sell": ["ขายคืนที่เลือก", "Sell selected"],
  "vault.ship": ["ขอรับการ์ดจริง", "Request shipping"],
  "vault.invault": ["ในคลัง", "In vault"],
  "vault.sold": ["ขายแล้ว", "Sold"],
  "vault.shipping": ["กำลังจัดส่ง", "Shipping"],
  "pokedex.title": ["ความคืบหน้าคอลเลกชัน", "Set progress"],
  "ship.title": ["คำขอจัดส่ง", "Shipping"],
  "ship.new": ["สร้างคำขอใหม่", "New request"],
  "ship.fee": ["ค่าจัดส่ง", "Shipping fee"],
  "admin.dash": ["แดชบอร์ด", "Dashboard"],
  "admin.topups": ["อนุมัติการเติมเงิน", "Top-up approvals"],
  "admin.withdrawals": ["อนุมัติการถอนเงิน", "Withdrawals"],
  "admin.kpi.withdraw": ["คำขอถอนรอโอน", "Withdrawals pending"],
  "wallet.withdraw": ["ถอนเงิน", "Withdraw"],
  "wallet.historyAll": ["ประวัติพอยต์ทั้งหมด", "Full point history"],
  "admin.packs": ["จัดการซอง", "Packs"],
  "admin.cards": ["จัดการการ์ด", "Cards"],
  "admin.rates": ["เรตดรอป & RTP", "Drop rate & RTP"],
  "admin.codes": ["โค้ด & คูปอง", "Codes & coupons"],
  "admin.shipping": ["จัดส่ง", "Fulfillment"],
  "admin.users": ["สมาชิก", "Members"],
  "admin.sync": ["ซิงก์แค็ตตาล็อก", "Catalog sync"],
  "admin.settings": ["ตั้งค่าร้าน", "Store settings"],
  "admin.kpi.revenue": ["ยอดเติมวันนี้", "Top-ups today"],
  "admin.kpi.opens": ["ซองที่เปิดวันนี้", "Packs opened today"],
  "admin.kpi.pending": ["สลิปรอตรวจ", "Pending slips"],
  "admin.kpi.ship": ["คำขอจัดส่งรอแพ็ก", "Shipping queue"],
  "admin.kpi.rtp": ["RTP จริง (30 วัน)", "Actual RTP (30d)"],
  "admin.kpi.users": ["สมาชิกทั้งหมด", "Members"],
  "admin.kpi.float": ["พอยต์หมุนเวียน", "Points in circulation"],
  "admin.save.rates": ["บันทึกเรต", "Save rates"],
  "admin.sim": ["จำลอง 1,000 ซอง", "Simulate 1,000 packs"],
  "admin.ev": ["EV ต่อซอง", "EV per pack"],
  "admin.rtp": ["RTP", "RTP"],
  "admin.margin": ["กำไรขั้นต้น", "Margin"],
  "admin.sum.warning": ["ผลรวมน้ำหนักต้องเท่ากับ 100%", "Weights must total 100%"],
  "admin.kill": ["ปิดร้านชั่วคราว (Kill switch)", "Global kill switch"],
  "admin.approve": ["อนุมัติ", "Approve"],
  "admin.reject": ["ตีกลับ", "Reject"],
  "admin.slip": ["สลิป", "Slip"],
  "auth.email": ["อีเมล", "Email"],
  "auth.password": ["รหัสผ่าน", "Password"],
  "auth.username": ["ชื่อผู้ใช้", "Username"],
  "auth.login": ["เข้าสู่ระบบ", "Sign in"],
  "auth.register": ["สมัครสมาชิก", "Create account"],
  "auth.have": ["มีบัญชีแล้ว?", "Already have an account?"],
  "auth.none": ["ยังไม่มีบัญชี?", "No account yet?"],
  "auth.welcome": ["ยินดีต้อนรับสู่ TCGBet", "Welcome to TCGBet"],
} as const;

type Key = keyof typeof dict;

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (k: Key) => string }>({
  lang: "th",
  setLang: () => {},
  t: (k) => k,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("th");

  useEffect(() => {
    const saved = localStorage.getItem("tcg_lang") as Lang | null;
    if (saved === "th" || saved === "en") setLangState(saved);
  }, []);

  const value = useMemo(
    () => ({
      lang,
      setLang: (l: Lang) => {
        setLangState(l);
        localStorage.setItem("tcg_lang", l);
      },
      t: (k: Key) => dict[k]?.[lang === "th" ? 0 : 1] ?? k,
    }),
    [lang],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  return useContext(Ctx);
}
