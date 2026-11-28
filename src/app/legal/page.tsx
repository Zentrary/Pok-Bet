"use client";
import { useI18n } from "@/lib/i18n";
import { Card } from "@/components/ui";

const sections = [
  {
    h: ["1. ลักษณะของบริการ", "1. Nature of the service"],
    th: "TCGBet เป็นแพลตฟอร์มเปิดซองการ์ด Pokémon TCG ออนไลน์ ด้วยระบบพอยต์ที่แลกได้ 1 บาท = 1 พอยต์ การ์ดที่แสดงในระบบคือการ์ดจริงจากแค็ตตาล็อกสาธารณะ และผู้ใช้สามารถเลือกเก็บเป็นพอยต์ ขายคืน หรือขอรับการ์ดจริงได้ตามเงื่อนไขที่ระบุ",
    en: "TCGBet is an online Pokémon TCG pack-opening platform using a points system (1 THB = 1 point). Cards shown come from the public card catalog. Users may keep cards as points, sell them back, or request physical shipping under the conditions stated.",
  },
  {
    h: ["2. บัญชีและอายุผู้ใช้", "2. Accounts and eligibility"],
    th: "ผู้ใช้ต้องมีอายุ 20 ปีบริบูรณ์ขึ้นไป ต้องให้ข้อมูลที่ถูกต้อง และรับผิดชอบการรักษารหัสผ่านของตนเอง บัญชีเดียวต่อหนึ่งคน การสร้างบัญชีซ้ำเพื่อหลีกเลี่ยงข้อจำกัดถือเป็นการผิดเงื่อนไข",
    en: "Users must be 20 or older, provide accurate information and keep their credentials secure. One account per person; creating duplicate accounts to bypass limits is a breach of these terms.",
  },
  {
    h: ["3. พอยต์และการเติมเงิน", "3. Points and top-ups"],
    th: "พอยต์ไม่มีวันหมดอายุ ไม่สามารถโอนให้ผู้อื่น หรือแลกกลับเป็นเงินสดได้ การเติมเงินทำผ่าน PromptPay และตรวจสอบด้วยสลิปโดยแอดมิน ระบบจะปฏิเสธสลิปซ้ำ ยอดไม่ตรง หรือสลิปปลอม และอาจระงับบัญชีในกรณีทุจริต",
    en: "Points never expire, are non-transferable and cannot be exchanged back into cash. Top-ups are made via PromptPay and verified from slips by an admin. Duplicate, mismatched or forged slips are rejected and fraud may result in suspension.",
  },
  {
    h: ["4. การเปิดซองและความโปร่งใส", "4. Pack openings and fairness"],
    th: "ผลการเปิดซองถูกตัดสินบนเซิร์ฟเวอร์ด้วย seed ที่บันทึกไว้ทุกครั้ง อัตราดรอปของแต่ละซองแสดงบนหน้ารายละเอียดซอง เราไม่แก้ผลลัพธ์ย้อนหลัง แต่ขอสงวนสิทธิ์ปรับอัตราดรอปของซองในอนาคตโดยมีผลกับการเปิดครั้งถัดไปเท่านั้น",
    en: "Results are decided server-side with a stored seed. Drop rates per pack are published on the pack page. We never alter past results, but may adjust future drop rates; changes only affect subsequent opens.",
  },
  {
    h: ["5. การขายคืนและการจัดส่ง", "5. Buyback and shipping"],
    th: "ราคาขายคืนแสดงบนการ์ดแต่ละใบและอาจแตกต่างกันตามระดับความหายาก การขอรับการ์ดจริงมีค่าจัดส่งเป็นพอยต์และต้องมีที่อยู่จัดส่งในประเทศไทยที่ถูกต้อง ระยะเวลาจัดส่งขึ้นอยู่กับผู้ให้บริการขนส่ง",
    en: "Buyback values are shown per card and vary by rarity tier. Physical shipping requires a valid Thai address and a points fee; delivery times depend on the carrier.",
  },
  {
    h: ["6. การเล่นอย่างมีความรับผิดชอบ", "6. Responsible play"],
    th: "ผลิตภัณฑ์นี้เป็นสินค้าสะสมเพื่อความบันเทิง ไม่ใช่การลงทุนหรือการพนัน ผู้ใช้ควรกำหนดงบประมาณและหยุดเมื่อรู้สึกว่าเกินความพอดี หากต้องการความช่วยเหลือสามารถติดต่อทีมงานได้ตลอดเวลา",
    en: "This is an entertainment collectible product, not an investment or gambling. Set a budget and stop if it stops feeling fun. Contact support any time for help.",
  },
  {
    h: ["7. การเปลี่ยนแปลงข้อกำหนด", "7. Changes to these terms"],
    th: "เราอาจปรับปรุงข้อกำหนดเหล่านี้และจะแจ้งการเปลี่ยนแปลงสำคัญผ่านหน้าเว็บ การใช้บริการต่อหลังการเปลี่ยนแปลงถือว่ายอมรับข้อกำหนดใหม่",
    en: "We may update these terms and will announce material changes on the site. Continued use after changes means acceptance of the new terms.",
  },
];

export default function LegalPage() {
  const { lang } = useI18n();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold">{lang === "th" ? "ข้อกำหนดและนโยบาย" : "Terms & policies"}</h1>
      <p className="mt-1 text-xs text-white/40">
        {lang === "th" ? "อัปเดตล่าสุด: 28 พฤศจิกายน 2026" : "Last updated: 28 November 2026"}
      </p>

      <div className="mt-6 space-y-3">
        {sections.map((s, i) => (
          <Card key={i} className="p-5">
            <h2 className="text-sm font-semibold text-white/85">{lang === "th" ? s.h[0] : s.h[1]}</h2>
            <p className="mt-2 text-xs leading-relaxed text-white/50">{lang === "th" ? s.th : s.en}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold">{lang === "th" ? "ติดต่อเรา" : "Contact"}</h2>
        <p className="mt-1 text-xs text-white/50">
          {lang === "th"
            ? "อีเมล support@tcg.bet · ทีมงานตอบทุกวันทำการ 10:00–19:00 (เวลาไทย) ข้อพิพาทจะได้รับการตรวจสอบจาก audit log ภายใน 7 วันทำการ"
            : "support@tcg.bet · Support replies 10:00–19:00 ICT on business days. Disputes are investigated using the audit log within 7 business days."}
        </p>
      </Card>
    </div>
  );
}
