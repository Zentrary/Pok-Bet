import type { Metadata } from "next";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "สถานะระบบ — TCGBet" };

type Stats = {
  packs: number;
  cards: number;
  sets: number;
  series: number;
  members: number;
  pulls_today: number;
  last_open_at: string | null;
};

async function getStats(): Promise<{ stats: Stats | null; error: string | null; ms: number }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { stats: null, error: "missing env", ms: 0 };
  const started = Date.now();
  try {
    const res = await fetch(`${url}/rest/v1/rpc/tcg_public_stats`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    });
    if (!res.ok) return { stats: null, error: `HTTP ${res.status}`, ms: Date.now() - started };
    return { stats: (await res.json()) as Stats, error: null, ms: Date.now() - started };
  } catch (e) {
    return { stats: null, error: (e as Error).message, ms: Date.now() - started };
  }
}

/** ตรวจว่า CSS (Tailwind) ถูกคอมไพล์และเสิร์ฟจริง — กันเคสหน้าเว็บไม่มีสไตล์ */
async function checkCss(origin: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const html = await fetch(`${origin}/`, { cache: "no-store" }).then((r) => r.text());
    const href = html.match(/\/_next\/static\/[^"']+\.css/)?.[0];
    if (!href) return { ok: false, detail: "ไม่พบไฟล์ CSS ในหน้าแรก" };
    const res = await fetch(`${origin}${href}`, { cache: "no-store" });
    const css = await res.text();
    const bytes = Buffer.byteLength(css, "utf8");
    const hasUtilities = css.includes(".mx-auto{") && css.includes(".grid{");
    return {
      ok: res.ok && hasUtilities && bytes > 20000,
      detail: `${Math.round(bytes / 1024)} KB · utilities ${hasUtilities ? "ครบ" : "ไม่ครบ"}`,
    };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  }
}

export default async function StatusPage() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "tcg-bet.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const [{ stats, error, ms }, css] = await Promise.all([getStats(), checkCss(`${proto}://${host}`)]);
  const dbOk = Boolean(stats && stats.cards > 0);
  const rows: [string, string][] = stats
    ? [
        ["ซองที่เปิดขาย", String(stats.packs)],
        ["การ์ดในแค็ตตาล็อก", stats.cards.toLocaleString("en-US")],
        ["ชุดการ์ด", String(stats.sets)],
        ["ซีรีส์", String(stats.series)],
        ["สมาชิก", String(stats.members)],
        ["การ์ดที่ถูกเปิดวันนี้", String(stats.pulls_today)],
        ["เปิดซองล่าสุด", stats.last_open_at ? new Date(stats.last_open_at).toLocaleString("th-TH") : "—"],
      ]
    : [];

  const checks = [
    { name: "ฐานข้อมูล (Supabase REST)", ok: dbOk, detail: dbOk ? `ตอบสนองใน ${ms} ms` : `เชื่อมต่อไม่ได้ · ${error ?? "unknown"}` },
    { name: "สไตล์ชีต (Tailwind CSS)", ok: css.ok, detail: css.detail },
  ];

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <div className="flex items-center gap-3">
        <span className={`flex h-3 w-3 rounded-full ${dbOk && css.ok ? "bg-emerald-400" : "bg-red-500"}`} />
        <h1 className="font-display text-2xl font-extrabold">สถานะระบบ / System status</h1>
      </div>
      <p className="mt-2 text-sm text-white/45">
        หน้านี้ตรวจจากฝั่งเซิร์ฟเวอร์โดยตรง (ไม่ผ่านเบราว์เซอร์) ทั้งการเชื่อมต่อฐานข้อมูลและการเสิร์ฟสไตล์ชีต
      </p>

      <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="space-y-2">
          {checks.map((c) => (
            <div key={c.name} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-white/60">{c.name}</span>
              <span className={c.ok ? "text-emerald-400" : "text-red-400"}>
                {c.ok ? "ปกติ" : "ผิดปกติ"} · {c.detail}
              </span>
            </div>
          ))}
        </div>

        {rows.length > 0 && (
          <dl className="mt-4 divide-y divide-white/5 border-t border-white/5 pt-2">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between py-2 text-sm">
                <dt className="text-white/45">{k}</dt>
                <dd className="font-medium text-white/85">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <p className="mt-4 text-[11px] leading-relaxed text-white/30">
        ถ้าฐานข้อมูลขึ้นสีแดง = เซิร์ฟเวอร์คุยกับ Supabase ไม่ได้ (ตรวจ env vars บน Vercel หรือสถานะโปรเจกต์ Supabase)
        ถ้า CSS ขึ้นสีแดง = ไฟล์สไตล์ไม่ได้ถูกคอมไพล์ตอน build (ตรวจ next.config.ts / @tailwindcss loader)
      </p>
    </div>
  );
}
