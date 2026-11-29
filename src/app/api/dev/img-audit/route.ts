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
    const langs = Object.keys(manifest).filter((k) => typeof manifest[k] === "object");
    type SerieMap = Record<string, Record<string, Record<string, string>>>;
    const sections = langs.map((l) => [l, manifest[l] as SerieMap] as const);
    const index = new Map<string, { lang: string; serie: string }>();
    for (const [lang, sec] of sections) for (const [serie, sets] of Object.entries(sec)) for (const setId of Object.keys(sets)) if (!index.has(setId)) index.set(setId, { lang, serie });
    const en: SerieMap = sections[0]?.[1] ?? {};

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

    // ?plan=1 → per-set fix plan: manifest lang+serie + id-transform rule histogram
    if (params.get("plan")) {
      const plan = new Map<string, { lang: string | null; serie: string | null; absent: boolean; n: number; ok: number; rules: Record<string, number>; noneIds: string[] }>();
      for (const r of rows) {
        const u = r.image_base ?? "";
        if (!u.startsWith("https://assets.tcgdex.net/")) continue;
        const p = u.split("/");
        const id = p[6] ?? "";
        const loc = index.get(r.set_id);
        const e = plan.get(r.set_id) ?? { lang: loc?.lang ?? null, serie: loc?.serie ?? null, absent: !loc, n: 0, ok: 0, rules: {}, noneIds: [] };
        e.n++;
        const keys = loc ? (sections.find(([l]) => l === loc.lang)?.[1][loc.serie]?.[r.set_id] ?? {}) : {};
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
        [...plan.entries()]
          .filter(([, v]) => v.n - v.ok > 0 || v.absent)
          .map(([k, v]) => [k, { lang: v.lang, serie: v.serie, absent: v.absent, n: v.n, bad: v.n - v.ok, rules: v.rules, noneIds: v.noneIds }]),
      );
      return NextResponse.json({ langs, setsWithIssues: Object.keys(out).length, plan: out });
    }

    // per-set diff mode: ?set=swsh9tg -> manifest keys vs db ids with suggested fixes
    const onlySet = params.get("set");
    if (onlySet) {
      const loc = index.get(onlySet) ?? null;
      const sec = loc ? sections.find(([l]) => l === loc.lang)?.[1] : undefined;
      const keys = loc && sec ? Object.keys(sec[loc.serie]?.[onlySet] ?? {}) : [];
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
        manifestLang: loc?.lang ?? null,
        manifestSerie: loc?.serie ?? null,
        manifestKeyCount: keys.length,
        sampleKeys: keys.slice(0, 12),
        dbCount: dbRows.length,
        unmatched: diff.filter((d) => !keySet.has(d.url)).slice(0, 400),
        unmatchedCount: diff.filter((d) => !keySet.has(d.url)).length,
      });
    }

    let ok = 0;
    let nonTcgdex = 0;
    const badLoc = new Map<string, { lang: string; serie: string; n: number }>();
    const badId = new Map<string, { rule: string; n: number; samples: string[] }>();
    const missing: { set: string; id: string }[] = [];

    for (const r of rows) {
      const u = r.image_base ?? "";
      if (!u.startsWith("https://assets.tcgdex.net/")) {
        nonTcgdex++;
        continue;
      }
      const p = u.split("/");
      const [, , , , langU, serieU, set, id] = p;
      const secU = sections.find(([l]) => l === langU)?.[1];
      if (secU?.[serieU]?.[set]?.[id]) {
        ok++;
        continue;
      }
      const loc = index.get(set);
      const sec = loc ? sections.find(([l]) => l === loc.lang)?.[1] : undefined;
      if (loc && sec?.[loc.serie]?.[set]?.[id]) {
        const e = badLoc.get(set) ?? { lang: loc.lang, serie: loc.serie, n: 0 };
        e.n++;
        badLoc.set(set, e);
        continue;
      }
      const keys = loc && sec ? Object.keys(sec[loc.serie]?.[set] ?? {}) : [];
      const keySet = new Set(keys);
      let rule: string | null = null;
      const num = /^\d+$/.test(id) ? parseInt(id, 10) : NaN;
      if (!Number.isNaN(num)) {
        if (keySet.has(String(num))) rule = "unpad";
        else if (keySet.has(String(num).padStart(3, "0"))) rule = "pad3";
        else if (keySet.has(String(num).padStart(2, "0"))) rule = "pad2";
      }
      if (!rule && keys.length) {
        const hit = keys.find((k) => k.toLowerCase() === id.toLowerCase());
        if (hit) rule = "case:" + hit;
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
      badLocCount: [...badLoc.values()].reduce((a, b) => a + b.n, 0),
      badLoc: Object.fromEntries(badLoc),
      badIdCount: [...badId.values()].reduce((a, b) => a + b.n, 0),
      badId: Object.fromEntries(badId),
      missingCount: missing.length,
      missing: missing.slice(0, 500),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
