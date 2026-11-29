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

    // ---- repair sweep: ?sweep=1&lim=600 → probes suspects, upserts verdicts into tcg_img_fix
    if (params.get("sweep")) {
      const lim = Math.min(900, Math.max(1, parseInt(params.get("lim") ?? "600", 10) || 600));
      const keyOf = (row: Row, u: string) => {
        const q = parse(u);
        return { set: q.set || row.set_id, id: q.id || row.local_id };
      };
      const done = new Set<string>();
      for (let off = 0; ; off += 1000) {
        const { data } = await sb.from("tcg_img_fix").select("set_id,url_id").range(off, off + 999);
        const arr = (data as { set_id: string; url_id: string }[]) ?? [];
        for (const d of arr) done.add(`${d.set_id}|${d.url_id}`);
        if (arr.length < 1000) break;
      }
      const todo = suspect.filter(({ row, u }) => !done.has((k => `${k.set}|${k.id}`)(keyOf(row, u)))).slice(0, lim);

      type Rec = { set_id: string; url_id: string; status: string; new_small: string | null; new_large: string | null; source: string | null };
      const recs = await mapPool(todo, 16, async ({ row, u }): Promise<Rec> => {
        const k = keyOf(row, u);
        const base: Rec = { set_id: k.set, url_id: k.id, status: "dead", new_small: null, new_large: null, source: null };
        // 1) is the url we already have actually alive?
        const orig = row.image_small && row.image_small.startsWith("https://assets.tcgdex.net/") ? row.image_small : u;
        if (await alive(orig)) return { ...base, status: "alive" };
        // 2) same card under another language/serie in the tcgdex manifest
        for (const loc of locs.get(k.set) ?? []) {
          const keySet = new Set(loc.keys);
          let hit: string | null = keySet.has(k.id) ? k.id : null;
          if (!hit) {
            const num = /^\d+$/.test(k.id) ? parseInt(k.id, 10) : NaN;
            if (!Number.isNaN(num)) {
              if (keySet.has(String(num))) hit = String(num);
              else if (keySet.has(String(num).padStart(3, "0"))) hit = String(num).padStart(3, "0");
              else if (keySet.has(String(num).padStart(2, "0"))) hit = String(num).padStart(2, "0");
            }
          }
          if (!hit) hit = loc.keys.find((x) => x.toLowerCase() === k.id.toLowerCase()) ?? null;
          if (!hit) continue;
          const pre = `https://assets.tcgdex.net/${loc.lang}/${loc.serie}/${k.set}/${hit}`;
          if (await alive(`${pre}/low.webp`))
            return { ...base, status: "tcg", new_small: `${pre}/low.webp`, new_large: (await alive(`${pre}/high.webp`)) ? `${pre}/high.webp` : `${pre}/low.webp`, source: `${loc.lang}/${loc.serie}/${k.set}/${hit}` };
        }
        // 3) pokemontcg.io mirror (same set code + card number)
        const nums = [...new Set([k.id, row.local_id].filter(Boolean))].filter((n) => /^[A-Za-z0-9.\-]+$/.test(n));
        for (const n of nums) {
          const small = `https://images.pokemontcg.io/${k.set}/${n}.png`;
          if (!(await alive(small))) continue;
          const hires = `https://images.pokemontcg.io/${k.set}/${n}_hires.png`;
          return { ...base, status: "ptcg", new_small: small, new_large: (await alive(hires)) ? hires : small, source: `pokemontcg.io/${k.set}/${n}` };
        }
        return base;
      });

      let written = 0;
      for (let i = 0; i < recs.length; i += 200) {
        const chunk = recs.slice(i, i + 200);
        const { error } = await sb.from("tcg_img_fix").upsert(chunk, { onConflict: "set_id,url_id" });
        if (error) return NextResponse.json({ error: error.message, written }, { status: 500 });
        written += chunk.length;
      }
      const tally = (st: string) => recs.filter((r) => r.status === st).length;
      return NextResponse.json({
        dbTotal: rows.length,
        manifestOk,
        nonTcgdex,
        suspectTotal: suspect.length,
        alreadyProbed: done.size,
        scanned: todo.length,
        written,
        alive: tally("alive"),
        tcg: tally("tcg"),
        ptcg: tally("ptcg"),
        dead: tally("dead"),
        deadSample: recs.filter((r) => r.status === "dead").slice(0, 12).map((r) => `${r.set_id}|${r.url_id}`),
      });
    }

    // ---- alias pass: ?alias=1&lim=400 → resolves still-dead rows through mirror set codes
    // (pokemontcg.io / scrydex card lists fetched from the edge, TCG Pocket via PocketDecks)
    if (params.get("alias")) {
      const lim = Math.min(900, Math.max(1, parseInt(params.get("lim") ?? "400", 10) || 400));
      const ALIAS: Record<string, string[]> = {
        "30th": ["me55"], "30th-c": ["me55c"], bog: ["bp"], cel25cc: ["cel25c"],
        ecard2: ["ecard2"], ecard3: ["ecard3"], "ex5.5": ["fut20"], exu: ["ex10"],
        hgssp: ["hsp"], "sm7.5": ["sm75"], "sm3.5": ["sm35"], "swsh12.5gg": ["swsh12pt5gg"],
        "swsh4.5sv": ["swsh45sv"], "tk-ex-latia": ["tk1a"], "tk-ex-latio": ["tk1b"],
        "tk-ex-p": ["tk2a"], "tk-ex-m": ["tk2b"], "tk-hs-g": ["tk3a", "tk-hs-g"], "tk-hs-r": ["tk3b", "tk-hs-r"],
        "tk-dp-m": ["tk-dp-m"], "tk-dp-l": ["tk-dp-l"], "tk-sm-r": ["tk-sm-r"],
        "2011bw": ["mcd11"], "2012bw": ["mcd12"], "2014xy": ["mcd14"], "2015xy": ["mcd15"],
        "2016xy": ["mcd16"], "2017sm": ["mcd17"], "2018sm": ["mcd18"], "2019sm": ["mcd19"],
        "2021swsh": ["mcd21"], "2022swsh": ["mcd22"], "2023sv": ["mcd23"], "2024sv": ["mcd24"],
        sve: ["sve"], svp: ["svp"], swshp: ["swshp"], xya: ["xyp", "xya"], miscp: ["miscp"],
        mep: ["mep"], mee: ["mee"], mfb: ["mfb"],
      };
      const POCKET: Record<string, string> = { B1a: "b1a", B2a: "b2a", "P-A": "pa" };
      const API = "https://api.pokemontcg.io/v2/cards";

      // dead rows still needing a source, joined with card names
      let deadRows: { set_id: string; url_id: string }[] = [];
      for (let off = 0; ; off += 1000) {
        const { data, error: deadErr } = await sb
          .from("tcg_img_fix")
          .select("set_id,url_id")
          .eq("status", "dead")
          .order("set_id")
          .order("url_id")
          .range(off, off + 999);
        if (deadErr) return NextResponse.json({ error: deadErr.message }, { status: 500 });
        const arr = (data as { set_id: string; url_id: string }[]) ?? [];
        deadRows = deadRows.concat(arr);
        if (arr.length < 1000) break;
      }
      const deadList = deadRows.filter((d) => ALIAS[d.set_id] || POCKET[d.set_id]);
      const todo = deadList.slice(0, lim);
      // card names for the dead rows
      const needSets = [...new Set(todo.map((t) => t.set_id))];
      const nameQ = await sb.from("tcg_cards").select("set_id,local_id,name,image_base").in("set_id", needSets);
      const nameOf = new Map<string, string>();
      for (const r of (nameQ.data as { set_id: string; local_id: string; name: string; image_base: string | null }[]) ?? []) {
        nameOf.set(`${r.set_id}|${r.local_id}`, r.name ?? "");
        const uid = parse(r.image_base ?? "").id;
        if (uid) nameOf.set(`${r.set_id}|${uid}`, r.name ?? "");
      }

      // fetch mirror card lists once per candidate set
      type Mirror = { byNum: Map<string, { small: string; large: string }>; byName: Map<string, { small: string; large: string }> };
      const mirrorCache = new Map<string, Mirror | null>();
      async function mirror(code: string): Promise<Mirror | null> {
        if (mirrorCache.has(code)) return mirrorCache.get(code) ?? null;
        const byNum = new Map<string, { small: string; large: string }>();
        const byNm = new Map<string, { small: string; large: string }>();
        let got = false;
        for (let page = 1; page <= 4; page++) {
          const url = `${API}?q=set.id:${encodeURIComponent(code)}&pageSize=250&page=${page}&select=number,name,images`;
          let j: any = null;
          try {
            j = await (await fetch(url, { cache: "no-store" })).json();
          } catch {
            j = null;
          }
          const arr = (j?.data ?? []) as { number?: string; name?: string; images?: { small?: string; large?: string } }[];
          if (!arr.length) break;
          got = true;
          for (const c of arr) {
            const small = c.images?.small;
            if (!small || !c.number) continue;
            const rec = { small, large: c.images?.large ?? small };
            if (!byNum.has(c.number)) byNum.set(c.number, rec);
            const nm = (c.name ?? "").trim().toLowerCase();
            if (nm && !byNm.has(nm)) byNm.set(nm, rec);
          }
          if (arr.length < 250) break;
        }
        const m = got ? { byNum, byName: byNm } : null;
        mirrorCache.set(code, m);
        return m;
      }
      const numVariants = (id: string) => {
        const out = new Set<string>([id]);
        const m = id.match(/^(.*?)(0*)(\d+)(.*)$/);
        if (m) {
          const [, pre, , digits, post] = m;
          const n = String(parseInt(digits, 10));
          out.add(`${pre}${n}${post}`);
          out.add(`${pre}${n.padStart(2, "0")}${post}`);
          out.add(`${pre}${n.padStart(3, "0")}${post}`);
        }
        return [...out];
      };

      type Rec = { set_id: string; url_id: string; status: string; new_small: string | null; new_large: string | null; source: string | null };
      const recs: Rec[] = [];
      let api429 = 0;
      for (const d of todo) {
        const nm = (nameOf.get(`${d.set_id}|${d.url_id}`) ?? "").trim().toLowerCase();
        let pick: { small: string; large: string; via: string } | null = null;
        const pocket = POCKET[d.set_id];
        if (pocket && /^[A-Za-z0-9]+$/.test(d.url_id)) {
          const u = `https://raw.githubusercontent.com/PocketDecks/pokemon-tcg-pocket-cards/refs/heads/main/images/webp/cards/${pocket}/${d.url_id}.webp`;
          if (await alive(u)) pick = { small: u, large: u, via: `pocket/${pocket}/${d.url_id}` };
        }
        if (!pick) {
          for (const code of ALIAS[d.set_id] ?? []) {
            const mi = await mirror(code);
            if (!mi) continue;
            for (const v of numVariants(d.url_id)) {
              const hit = mi.byNum.get(v);
              if (hit) {
                pick = { ...hit, via: `${code}/${v}` };
                break;
              }
            }
            if (!pick && nm) {
              const hit = mi.byName.get(nm);
              if (hit) pick = { ...hit, via: `${code}/name:${nm.slice(0, 24)}` };
            }
            if (pick) break;
          }
        }
        if (pick && (await alive(pick.small))) {
          recs.push({ set_id: d.set_id, url_id: d.url_id, status: "alias", new_small: pick.small, new_large: pick.large, source: pick.via });
        } else {
          recs.push({ set_id: d.set_id, url_id: d.url_id, status: "dead2", new_small: null, new_large: null, source: null });
        }
      }
      for (let i = 0; i < recs.length; i += 200) {
        const { error } = await sb.from("tcg_img_fix").upsert(recs.slice(i, i + 200), { onConflict: "set_id,url_id" });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({
        deadTotal: deadList.length,
        scanned: todo.length,
        alias: recs.filter((r) => r.status === "alias").length,
        stillDead: recs.filter((r) => r.status !== "alias").length,
        stillDeadSets: [...new Set(recs.filter((r) => r.status !== "alias").map((r) => r.set_id))],
        api429,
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
