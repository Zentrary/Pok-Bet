"use client";
import { useEffect, useState } from "react";
import { ChevronDown, CreditCard, HelpCircle, Mail, Package, ShieldCheck } from "lucide-react";
import { FacebookIcon, InstagramIcon, TikTokIcon } from "@/components/social-icons";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { Card } from "@/components/ui";

const faq = [
  {
    q: ["TCGBet คืออะไร", "What is TCGBet?"],
    a: [
      "เป็นแพลตฟอร์มเปิดซองการ์ด Pokémon TCG ออนไลน์ ทุกซองใช้การ์ดจริงจากแค็ตตาล็อกจริงตั้งแต่ชุดปี 1999 จนถึงชุดล่าสุด เมื่อเปิดได้การ์ดจะเข้ากระเป๋าของคุณทันที แล้วเลือกได้ว่าจะเก็บเป็นพอยต์ ขายคืน หรือขอรับการ์ดจริงทางไปรษณีย์",
      "TCGBet is an online Pokémon TCG pack-opening platform. Every pack draws from the real card catalog (1999 → today). Cards land in your vault instantly — keep them, sell them back for points, or request physical shipping.",
    ],
  },
  {
    q: ["พอยต์ใช้อะไรได้บ้าง", "What are points used for?"],
    a: [
      "พอยต์ใช้เปิดซองได้ทุกซองบนเว็บ ไม่มีวันหมดอายุ เติมผ่าน PromptPay หรือ TrueMoney Angpao แล้วใช้เลือกซองที่ชอบได้เลย",
      "Points open any pack on the site and never expire. Top up via PromptPay or TrueMoney Angpao and spend them on whatever pack you like.",
    ],
  },
  {
    q: ["เติมเงินยังไง ใช้เวลานานไหม", "How do top-ups work?"],
    a: [
      "ไปที่ กระเป๋าพอยต์ → เติมพอยต์ เลือก PromptPay เพื่อสแกน QR และแนบสลิป หรือเลือก TrueMoney Angpao เพื่อวางลิงก์ซองและรับพอยต์อัตโนมัติเมื่อระบบยืนยันยอดสำเร็จ หากสถานะซองเป็น “รอตรวจสอบ” อย่าส่งซองซ้ำ ให้แอดมินตรวจสอบก่อน",
      "Open Wallet → Top up. Choose PromptPay to scan the QR and upload a slip, or TrueMoney Angpao to paste a voucher link and receive points automatically after verification. If a voucher says “Needs review”, do not resubmit it; staff will verify the outcome.",
    ],
  },
  {
    q: ["ขายคืนการ์ดได้เท่าไหร่", "What is the buyback value?"],
    a: [
      "ราคาขายคืนกำหนดตามระดับความหายากของการ์ด และแสดงตรงบนการ์ดทุกใบก่อนกดขายคืน ไม่มีค่าธรรมเนียมแอบแฝง พอยต์เข้าทันทีแบบทันทีทันใด",
      "Buyback is set by rarity tier and shown on every card before you sell. No hidden fees — points credit instantly.",
    ],
  },
  {
    q: ["ขอรับการ์ดจริงต้องทำยังไง", "How do I get physical cards?"],
    a: [
      "ไปที่ คลังการ์ด เลือกการ์ดที่ต้องการ → ขอรับการ์ดจริง กรอกที่อยู่ จ่ายค่าส่งเป็นพอยต์ ระบบจะออกเลขพัสดุให้ติดตามได้ในหน้าคำขอจัดส่ง",
      "In My Vault, select cards → Request shipping, fill in your address and pay the shipping fee in points. Tracking appears under Shipping.",
    ],
  },
  {
    q: ["ผลการเปิดซองตรวจสอบย้อนหลังได้ไหม", "Are pulls auditable?"],
    a: [
      "ได้ ทุกครั้งที่เปิดซอง เซิร์ฟเวอร์จะสุ่มและบันทึก seed ไว้ พร้อมบันทึก audit log แบบแก้ไม่ได้ การ์ดที่ได้จึงตรวจสอบย้อนหลังได้เสมอ",
      "Yes. Every open is rolled server-side with a stored seed and an immutable audit-log entry, so results are always verifiable.",
    ],
  },
];

export default function HelpPage() {
  const { lang } = useI18n();
  const [open, setOpen] = useState(0);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="text-center">
        <HelpCircle className="mx-auto h-10 w-10 text-violet-300" />
        <h1 className="mt-3 font-display text-3xl font-extrabold">{lang === "th" ? "ศูนย์ช่วยเหลือ" : "Help center"}</h1>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          { icon: CreditCard, t: ["เติมเงิน", "Top-up"], d: ["PromptPay / TrueMoney", "PromptPay / TrueMoney"] },
          { icon: Package, t: ["เปิดซอง", "Open packs"], d: ["1 / 5 / 10 ซอง", "1 / 5 / 10 packs"] },
          { icon: ShieldCheck, t: ["ความปลอดภัย", "Fairness"], d: ["เซิร์ฟเวอร์เป็นผู้สุ่ม", "Server-authoritative"] },
        ].map((c, i) => (
          <Card key={i} className="p-4 text-center">
            <c.icon className="mx-auto h-5 w-5 text-gold" />
            <div className="mt-2 text-sm font-semibold">{lang === "th" ? c.t[0] : c.t[1]}</div>
            <div className="text-[11px] text-white/40">{lang === "th" ? c.d[0] : c.d[1]}</div>
          </Card>
        ))}
      </div>

      <div className="mt-8 space-y-2">
        {faq.map((f, i) => (
          <Card key={i} className="overflow-hidden">
            <button onClick={() => setOpen(open === i ? -1 : i)} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
              <span className="text-sm font-medium">{lang === "th" ? f.q[0] : f.q[1]}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-white/40 transition ${open === i ? "rotate-180" : ""}`} />
            </button>
            {open === i && (
              <div className="border-t border-white/8 px-4 py-3 text-xs leading-relaxed text-white/55">
                {lang === "th" ? f.a[0] : f.a[1]}
              </div>
            )}
          </Card>
        ))}
      </div>

      <ContactCard lang={lang} />
    </div>
  );
}

function ContactCard({ lang }: { lang: "th" | "en" }) {
  const [contacts, setContacts] = useState<{ key: string; label: string; url: string }[]>([]);
  useEffect(() => {
    void supabase
      .from("tcg_settings")
      .select("key,value")
      .in("key", ["contact_facebook", "contact_tiktok", "contact_instagram", "contact_email", "support_contact"])
      .then(({ data }) => {
        const map = new Map((data ?? []).map((r) => [r.key, String(r.value).replace(/^"|"$/g, "").trim()]));
        const list = [
          { key: "facebook", label: "Facebook", url: map.get("contact_facebook") ?? "" },
          { key: "tiktok", label: "TikTok", url: map.get("contact_tiktok") ?? "" },
          { key: "instagram", label: "Instagram", url: map.get("contact_instagram") ?? "" },
          { key: "email", label: "Email", url: map.get("contact_email") ?? "" },
        ].filter((c) => c.url);
        setContacts(list);
      });
  }, []);

  const Icon = (key: string) =>
    key === "facebook" ? FacebookIcon : key === "instagram" ? InstagramIcon : key === "tiktok" ? TikTokIcon : Mail;

  return (
    <Card className="mt-6 p-5 text-center">
      <div className="text-sm font-semibold">{lang === "th" ? "ยังมีคำถามอยู่?" : "Still stuck?"}</div>
      <p className="mt-1 text-xs text-white/45">
        {lang === "th" ? "ทักสอบถามทีมงานได้ผ่านช่องทางด้านล่าง (ตอบในเวลาทำการ)" : "Reach the team through any channel below — we reply during business hours."}
      </p>
      {contacts.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {contacts.map((c) => {
            const I = Icon(c.key);
            const href = c.key === "email" ? `mailto:${c.url}` : c.url.startsWith("http") ? c.url : c.url.startsWith("@") ? `https://www.tiktok.com/${c.key === "tiktok" ? c.url : ""}` : `https://${c.url}`;
            return (
              <a
                key={c.key}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:border-white/25 hover:text-white"
              >
                <I className="h-3.5 w-3.5" /> {c.label}
              </a>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 text-xs text-white/45">
          {lang === "th" ? "Email support@tcg.bet" : "Email support@tcg.bet"}
        </p>
      )}
    </Card>
  );
}
