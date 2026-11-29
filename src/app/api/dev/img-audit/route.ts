import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * TEMPORARY dev-only audit: cross-checks every tcg_cards image url against the
 * tcgdex assets manifest (datas.json) and live-probes candidates from the edge
 * so dead scans can be repaired. Removed once the catalogue verifies clean.
 *
 * url shape: https://assets.tcgdex.net/{lang}/{serie}/{set}/{id}/{quality}.webp
 *            p[3]=lang p[4]=serie p[5]=set p[6]=id p[7]=quality.ext
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SerieMap = Record<string, Record<string, Record<string, string>>>;

const aliveCache = new Map<string, boolean>();

async function alive(url: string): Promise<boolean> {
  const hit = aliveCache.get(url);
  if (hit !== undefined) return hit;
  let ok = false;
  try {
    const r = await fetch(url, { method: "HEAD", cache: "no-store" });
    if (r.ok) ok = true;
    else if (r.status === 403 || r.status === 405 || r.status === 501 || r.status >= 500) {
      const g = await fetch(url, { method: "GET", cache: "no-store" });
      ok = g.ok;
    }
  } catch {
    ok = false;
  }
  aliveCache.set(url, ok);
  return ok;
}

async function mapPool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    type Row = { set_id: string; local_id: string; image_base: string | null; image_small: string | null };
    let rows: Row[] = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await sb
        .from("tcg_cards")
        .select("set_id,local_id,image_base,image_small")
        .order("set_id")
        .order("local_id")
        .range(off, off + 999);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      rows = rows.concat((data as Row[]) ?? []);
      if (!data || data.length < 1000) break;
    }

    // ---- probe oracle sanity check: ?probe=1&urls=a,b,c
    if (params.get("probe")) {
      const urls = (params.get("urls") ?? "").split(",").filter(Boolean).slice(0, 12);
      const out: Record<string, boolean> = {};
      for (const u of urls) out[u] = await alive(u);
      return NextResponse.json(out);
    }

    const manifest: any = await (await fetch("https://assets.tcgdex.net/datas.json", { cache: "no-store" })).json();
    const langs = Object.keys(manifest).filter((k) => typeof manifest[k] === "object");
    const sections = langs.map((l) => [l, manifest[l] as SerieMap] as const);
    const secOf = (l: string) => sections.find(([x]) => x === l)?.[1];
    // every (lang, serie) that contains a given set id
    const locs = new Map<string, { lang: string; serie: string; keys: string[] }[]>();
    for (const [lang, sec] of sections)
      for (const [serie, sets] of Object.entries(sec))
        for (const [setId, cards] of Object.entries(sets)) {
          const arr = locs.get(setId) ?? [];
          arr.push({ lang, serie, keys: Object.keys(cards) });
          locs.set(setId, arr);
        }

    const parse = (u: string) => {
      const p = u.split("/");
      return { lang: p[3] ?? "", serie: p[4] ?? "", set: p[5] ?? "", id: p[6] ?? "" };
    };

    // rows whose url is not verifiable from the manifest, in db order
    const suspect: { row: Row; u: string }[] = [];
    let manifestOk = 0;
    let nonTcgdex = 0;
    for (const row of rows) {
      const u = row.image_base ?? "";
      if (!u.startsWith("https://assets.tcgdex.net/")) {
        nonTcgdex++;
        continue;
      }
      const q = parse(u);
      if (secOf(q.lang)?.[q.serie]?.[q.set]?.[q.id]) {
        manifestOk++;
        continue;
      }
      suspect.push({ row, u });
    }

    // ---- repair sweep: ?fix=1&off=0&lim=200
    if (params.get("fix")) {
      const off = Math.max(0, parseInt(params.get("off") ?? "0", 10) || 0);
      const lim = Math.min(400, Math.max(1, parseInt(params.get("lim") ?? "200", 10) || 200));
      const slice = suspect.slice(off, off + lim);

      type Res = { tag: string; s: string };
      const results = await mapPool(slice, 16, async ({ row, u }): Promise<Res> => {
        const q = parse(u);
        const set = q.set || row.set_id;
        const id = q.id || row.local_id;
        const key = `${set}|${id}`;
        // 1) original url still alive?
        const orig = row.image_small && row.image_small.startsWith("https://assets.tcgdex.net/") ? row.image_small : u;
        if (await alive(orig)) return { tag: "alive", s: key };
        // 2) same card under another language/serie of the manifest
        for (const loc of locs.get(set) ?? []) {
          const keySet = new Set(loc.keys);
          let hit: string | null = keySet.has(id) ? id : null;
          if (!hit) {
            const num = /^\d+$/.test(id) ? parseInt(id, 10) : NaN;
            if (!Number.isNaN(num)) {
              if (keySet.has(String(num))) hit = String(num);
              else if (keySet.has(String(num).padStart(3, "0"))) hit = String(num).padStart(3, "0");
              else if (keySet.has(String(num).padStart(2, "0"))) hit = String(num).padStart(2, "0");
            }
          }
          if (!hit) hit = loc.keys.find((k) => k.toLowerCase() === id.toLowerCase()) ?? null;
          if (!hit) continue;
          const cand = `https://assets.tcgdex.net/${loc.lang}/${loc.serie}/${set}/${hit}/low.webp`;
          if (await alive(cand)) return { tag: "tcg", s: `${key}|${loc.lang}|${loc.serie}|${hit}` };
        }
        // 3) pokemontcg.io mirror (same set code, card number)
        const nums = [...new Set([id, row.local_id].filter(Boolean))].filter((n) => /^[A-Za-z0-9.\-]+$/.test(n));
        for (const n of nums) {
          const cand = `https://images.pokemontcg.io/${set}/${n}.png`;
          if (await alive(cand)) return { tag: "ptcg", s: `${key}|${n}` };
        }
        return { tag: "dead", s: key };
      });

      const group = (tag: string) => results.filter((r) => r.tag === tag).map((r) => r.s);
      return NextResponse.json({
        suspectTotal: suspect.length,
        manifestOk,
        nonTcgdex,
        dbTotal: rows.length,
        off,
        lim,
        scanned: slice.length,
        alive: group("alive"),
        tcg: group("tcg"),
        ptcg: group("ptcg"),
        dead: group("dead"),
      });
    }

    // ---- per-set manifest plan: ?plan=1
    if (params.get("plan")) {
      const plan = new Map<string, { locs: string; n: number; bad: number; ids: string[] }>();
      for (const { row, u } of suspect) {
        const q = parse(u);
        const set = q.set || row.set_id;
        const id = q.id || row.local_id;
        const e = plan.get(set) ?? { locs: (locs.get(set) ?? []).map((l) => `${l.lang}/${l.serie}#${l.keys.length}`).join(",") || "ABSENT", n: 0, bad: 0, ids: [] };
        e.n++;
        e.bad++;
        if (e.ids.length < 3) e.ids.push(id);
        plan.set(set, e);
      }
      const suspectRows = new Set(suspect.map((s) => s.row));
      for (const row of rows) {
        const u = row.image_base ?? "";
        if (!u.startsWith("https://assets.tcgdex.net/")) continue;
        if (suspectRows.has(row)) continue;
        const q = parse(u);
        const e = plan.get(q.set) ?? { locs: (locs.get(q.set) ?? []).map((l) => `${l.lang}/${l.serie}#${l.keys.length}`).join(",") || "ABSENT", n: 0, bad: 0, ids: [] };
        e.n++;
        plan.set(q.set, e);
      }
      const out = Object.fromEntries([...plan.entries()].map(([k, v]) => [k, v]));
      return NextResponse.json({ langs, dbTotal: rows.length, manifestOk, nonTcgdex, suspectTotal: suspect.length, sets: Object.keys(out).length, plan: out });
    }

    return NextResponse.json({
      total: rows.length,
      manifestOk,
      nonTcgdex,
      suspectTotal: suspect.length,
      suspectBySet: Object.fromEntries(
        [...suspect.reduce((m, { u, row }) => {
          const s = parse(u).set || row.set_id;
          m.set(s, (m.get(s) ?? 0) + 1);
          return m;
        }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]),
      ),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
