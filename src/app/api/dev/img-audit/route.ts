import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * TEMPORARY dev-only audit: cross-checks every tcg_cards image url against the
 * tcgdex assets manifest (datas.json) and reports mismatches so dead scans can
 * be repaired. Removed once the catalogue verifies clean.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const manifest: any = await (await fetch("https://assets.tcgdex.net/datas.json", { cache: "no-store" })).json();
    const en: Record<string, Record<string, Record<string, string>>> = manifest.en;
    const index = new Map<string, string>();
    for (const [serie, sets] of Object.entries(en)) for (const setId of Object.keys(sets)) index.set(setId, serie);

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    type Row = { set_id: string; local_id: string; image_base: string | null };
    let rows: Row[] = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await sb.from("tcg_cards").select("set_id,local_id,image_base").order("set_id").order("local_id").range(off, off + 999);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      rows = rows.concat((data as Row[]) ?? []);
      if (!data || data.length < 1000) break;
    }

    const params = new URL(request.url).searchParams;

    // ?plan=1 → per-set fix plan: manifest serie + id-transform rule histogram
    if (params.get("plan")) {
      const plan = new Map<string, { serie: string | null; absent: boolean; n: number; ok: number; rules: Record<string, number>; noneIds: string[] }>();
      for (const r of rows) {
        const u = r.image_base ?? "";
        if (!u.startsWith("https://assets.tcgdex.net/")) continue;
        const p = u.split("/");
        const id = p[6] ?? "";
        const e = plan.get(r.set_id) ?? { serie: index.get(r.set_id) ?? null, absent: !index.has(r.set_id), n: 0, ok: 0, rules: {}, noneIds: [] };
        e.n++;
        const trueSerie = e.serie;
        const keys = trueSerie ? (en[trueSerie]?.[r.set_id] ?? {}) : {};
        const keySet = new Set(Object.keys(keys));
        if (keySet.has(id)) {
          e.ok++;
        } else {
          const num = /^\d+$/.test(id) ? parseInt(id, 10) : NaN;
          let rule = "none";
          if (!Number.isNaN(num)) {
            if (keySet.has(String(num))) rule = "unpad";
            else if (keySet.has(String(num).padStart(3, "0"))) rule = "pad3";
            else if (keySet.has(String(num).padStart(2, "0"))) rule = "pad2";
          }
          if (rule === "none") {
            const hit = Object.keys(keys).find((k) => k.toLowerCase() === id.toLowerCase());
            if (hit) rule = "case";
          }
          e.rules[rule] = (e.rules[rule] ?? 0) + 1;
          if (rule === "none" && e.noneIds.length < 4) e.noneIds.push(id);
        }
        plan.set(r.set_id, e);
      }
      const out = Object.fromEntries(
        [...plan.entries()].filter(([, v]) => v.n - v.ok > 0).map(([k, v]) => [k, { serie: v.serie, absent: v.absent, n: v.n, bad: v.n - v.ok, rules: v.rules, noneIds: v.noneIds }]),
      );
      return NextResponse.json({ setsWithIssues: Object.keys(out).length, plan: out });
    }

    // per-set diff mode: ?set=swsh9tg → manifest keys vs db ids with suggested fixes
    const onlySet = params.get("set");
    if (onlySet) {
      const serie = index.get(onlySet) ?? null;
      const keys = serie ? Object.keys(en[serie][onlySet] ?? {}) : [];
      const dbRows = rows.filter((r) => r.set_id === onlySet);
      const keySet = new Set(keys);
      const diff = dbRows.map((r) => {
        const u = r.image_base ?? "";
        const p = u.split("/");
        const idInUrl = p[6] ?? "";
        if (keySet.has(idInUrl)) return { id: r.local_id, url: idInUrl, fix: null as string | null };
        const num = /^\d+$/.test(idInUrl) ? parseInt(idInUrl, 10) : NaN;
        let fix: string | null = null;
        if (!Number.isNaN(num)) {
          if (keySet.has(String(num))) fix = "unpad";
          else if (keySet.has(String(num).padStart(3, "0"))) fix = "pad3";
          else if (keySet.has(String(num).padStart(2, "0"))) fix = "pad2";
        }
        if (!fix) {
          const hit = keys.find((k) => k.toLowerCase() === idInUrl.toLowerCase());
          if (hit) fix = "case:" + hit;
        }
        return { id: r.local_id, url: idInUrl, fix };
      });
      return NextResponse.json({
        set: onlySet,
        manifestSerie: serie,
        manifestKeyCount: keys.length,
        sampleKeys: keys.slice(0, 12),
        dbCount: dbRows.length,
        unmatched: diff.filter((d) => d.fix !== null || !keySet.has(d.url)).slice(0, 400),
        unmatchedCount: diff.filter((d) => !keySet.has(d.url)).length,
      });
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
