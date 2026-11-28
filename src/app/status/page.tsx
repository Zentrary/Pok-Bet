import type { Metadata } from "next";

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

export default async function StatusPage() {
  const { stats, error, ms } = await getStats();
  const ok = Boolean(stats && stats.cards > 0);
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

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <div className="flex items-center gap-3">
        <span className={`flex h-3 w-3 rounded-full ${ok ? "bg-emerald-400" : "bg-red-500"}`} />
        <h1 className="font-display text-2xl font-extrabold">สถานะระบบ / System status</h1>
      </div>
      <p className="mt-2 text-sm text-white/45">
        หน้านี้ดึงข้อมูลจากเซิร์ฟเวอร์โดยตรง (ไม่ผ่านเบราว์เซอร์) เพื่อยืนยันว่าฐานข้อมูลตอบสนองปกติ
      </p>

      <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex items-center justify-between text-sm">
          <span className="text-white/60">ฐานข้อมูล (Supabase REST)</span>
          <span className={ok ? "text-emerald-400" : "text-red-400"}>
            {ok ? `ปกติ · ${ms} ms` : `ผิดปกติ · ${error ?? "unknown"}`}
          </span>
        </div>
        {rows.length > 0 && (
          <dl className="mt-4 divide-y divide-white/5">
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
        ถ้าหน้านี้ขึ้นสีแดง แปลว่าฝั่งเซิร์ฟเวอร์คุยกับฐานข้อมูลไม่ได้ (ตรวจ env vars บน Vercel หรือสถานะโปรเจกต์ Supabase)
        ถ้าขึ้นสีเขียวแต่หน้าเว็บยังโหลดช้า ให้ตรวจเน็ตเวิร์กของผู้ใช้/ส่วนขยายเบราว์เซอร์ที่บล็อก request
      </p>
    </div>
  );
}
