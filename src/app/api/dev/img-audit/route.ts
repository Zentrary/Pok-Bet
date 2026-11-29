import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * TEMPORARY dev-only audit: cross-checks every tcg_cards image url against the
 * tcgdex assets manifest (datas.json) and reports mismatches so dead scans can
 * be repaired. Removed once the catalogue verifies clean.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const manifest: any = await (await fetch("https://assets.tcgdex.net/datas.json", { cache: "no-store" })).json();
    const en: Record<string, Record<string, Record<string, string>>> = manifest.en;
    const index = new Map<string, string>();
    for (const [serie, sets] of Object.entries(en)) for (const setId of Object.keys(sets)) index.set(setId, serie);

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    type Row = { set_id: string; local_id: string; image_base: string | null };
    let rows: Row[] = [];
    for (let off = 0; ; off += 2000) {
      const { data, error } = await sb.from("tcg_cards").select("set_id,local_id,image_base").range(off, off + 1999);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      rows = rows.concat((data as Row[]) ?? []);
      if (!data || data.length < 2000) break;
    }

    let ok = 0;
    let nonTcgdex = 0;
    const badSerie = new Map<string, { db: string; manifest: string; n: number }>();
    const badId = new Map<string, { rule: string; n: number; samples: string[] }>();
    const missing: { set: string; id: string }[] = [];

    for (const r of rows) {
      const u = r.image_base ?? "";
      if (!u.startsWith("https://assets.tcgdex.net/")) {
        nonTcgdex++;
        continue;
      }
      const p = u.split("/");
      const [, , , , serie, set, id] = p;
      if (en[serie]?.[set]?.[id]) {
        ok++;
        continue;
      }
      const trueSerie = index.get(set);
      if (trueSerie && en[trueSerie]?.[set]?.[id]) {
        const e = badSerie.get(set) ?? { db: serie, manifest: trueSerie, n: 0 };
        e.n++;
        badSerie.set(set, e);
        continue;
      }
      const keys: Record<string, string> | undefined = trueSerie ? en[trueSerie]?.[set] : en[serie]?.[set];
      let rule: string | null = null;
      if (keys) {
        const num = /^\d+$/.test(id) ? parseInt(id, 10) : NaN;
        if (!Number.isNaN(num)) {
          if (keys[String(num)]) rule = "unpad";
          else if (keys[String(num).padStart(3, "0")]) rule = "pad3";
          else if (keys[String(num).padStart(2, "0")]) rule = "pad2";
        }
        if (!rule) {
          const lower = id.toLowerCase();
          const hit = Object.keys(keys).find((k) => k.toLowerCase() === lower);
          if (hit) rule = "case:" + hit;
        }
      }
      if (rule) {
        const e = badId.get(set) ?? { rule, n: 0, samples: [] };
        e.n++;
        if (e.samples.length < 6) e.samples.push(id);
        badId.set(set, e);
        continue;
      }
      if (missing.length < 500) missing.push({ set, id });
    }

    return NextResponse.json({
      total: rows.length,
      ok,
      nonTcgdex,
      badSerieCount: [...badSerie.values()].reduce((a, b) => a + b.n, 0),
      badSerie: Object.fromEntries(badSerie),
      badIdCount: [...badId.values()].reduce((a, b) => a + b.n, 0),
      badId: Object.fromEntries(badId),
      missingCount: missing.length,
      missing: missing.slice(0, 500),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
