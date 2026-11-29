import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * TEMPORARY dev-only image repair tool.
 *
 * Card scans live at  https://assets.tcgdex.net/{lang}/{serie}/{set}/{id}/{quality}.webp
 * so a url splits to p[3]=lang p[4]=serie p[5]=set p[6]=id p[7]=quality.ext
 *
 * Modes
 *  (none)          → summary of how many urls the tcgdex manifest cannot verify
 *  ?probe=1&urls=  → live HEAD/GET oracle for a handful of urls
 *  ?sweep=1&lim=   → probe every unverified row, store verdicts in tcg_img_fix
 *  ?alias=1&lim=   → resolve still-dead rows through mirror set codes (pokemontcg.io / PocketDecks)
 *  ?name=1&lim=    → last resort: look the card name up across the whole pokemontcg.io catalogue
 *  ?verify=1&lim=  → re-probe rows that already carry a replacement url
 * The whole file is deleted once the catalogue verifies clean.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SerieMap = Record<string, Record<string, Record<string, string>>>;
type Rec = { set_id: string; url_id: string; status: string; new_small: string | null; new_large: string | null; source: string | null };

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
  const workers = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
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

const PTCG_API = "https://api.pokemontcg.io/v2/cards";
/** tcgdex set id → mirror set codes on pokemontcg.io, most specific first */
const ALIAS: Record<string, string[]> = {
  "30th": ["me55"],
  "30th-c": ["me55c"],
  bog: ["bp"],
  cel25cc: ["cel25c"],
  ecard2: ["ecard2"],
  ecard3: ["ecard3"],
  exu: ["ex10"],
  hgssp: ["hsp"],
  "sm3.5": ["sm35"],
  "sm7.5": ["sm75"],
  "swsh12.5gg": ["swsh12pt5gg"],
  "swsh4.5sv": ["swsh45sv"],
  "tk-ex-latia": ["tk1a"],
  "tk-ex-latio": ["tk1b"],
  "tk-ex-p": ["tk2a"],
  "tk-ex-m": ["tk2b"],
  "tk-hs-g": ["tk3a", "tk-hs-g"],
  "tk-hs-r": ["tk3b", "tk-hs-r"],
  "2011bw": ["mcd11"],
  "2012bw": ["mcd12"],
  "2014xy": ["mcd14"],
  "2015xy": ["mcd15"],
  "2016xy": ["mcd16"],
  "2017sm": ["mcd17"],
  "2018sm": ["mcd18"],
  "2019sm": ["mcd19"],
  "2021swsh": ["mcd21"],
  "2022swsh": ["mcd22"],
  "2023sv": ["mcd23"],
  "2024sv": ["mcd24"],
};
/** TCG Pocket sets → PocketDecks image tree */
const POCKET: Record<string, string> = { B1a: "b1a", B2a: "b2a", "P-A": "pa" };
/** sets whose art is bespoke (fan/creator cards): never substitute another card's scan */
const NO_NAME_MATCH = new Set(["ex5.5", "xya"]);

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

    async function readRows() {
      type Row = { set_id: string; local_id: string; name: string | null; image_base: string | null; image_small: string | null };
      let rows: Row[] = [];
      for (let off = 0; ; off += 1000) {
        const { data, error } = await sb
          .from("tcg_cards")
          .select("set_id,local_id,name,image_base,image_small")
          .order("set_id")
          .order("local_id")
          .range(off, off + 999);
        if (error) throw new Error(error.message);
        rows = rows.concat((data as Row[]) ?? []);
        if (!data || data.length < 1000) break;
      }
      return rows;
    }
    const parse = (u: string) => {
      const p = (u ?? "").split("/");
      return { lang: p[3] ?? "", serie: p[4] ?? "", set: p[5] ?? "", id: p[6] ?? "" };
    };
    async function flush(rec: Rec, buf: Rec[]) {
      buf.push(rec);
      if (buf.length >= 20) {
        await writeRecs(buf.splice(0, buf.length));
      }
    }
    async function writeRecs(recs: Rec[]) {
      for (let i = 0; i < recs.length; i += 200) {
        const { error } = await sb.from("tcg_img_fix").upsert(recs.slice(i, i + 200), { onConflict: "set_id,url_id" });
        if (error) throw new Error(error.message);
      }
    }
    async function readFix(status?: string) {
      let out: { set_id: string; url_id: string }[] = [];
      for (let off = 0; ; off += 1000) {
        let q = sb.from("tcg_img_fix").select("set_id,url_id").order("set_id").order("url_id").range(off, off + 999);
        if (status) q = q.eq("status", status);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        const arr = (data as { set_id: string; url_id: string }[]) ?? [];
        out = out.concat(arr);
        if (arr.length < 1000) break;
      }
      return out;
    }

    // ---- probe oracle: ?probe=1&urls=a,b,c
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
    const locs = new Map<string, { lang: string; serie: string; keys: string[] }[]>();
    for (const [lang, sec] of sections)
      for (const [serie, sets] of Object.entries(sec))
        for (const [setId, cards] of Object.entries(sets)) {
          const arr = locs.get(setId) ?? [];
          arr.push({ lang, serie, keys: Object.keys(cards) });
          locs.set(setId, arr);
        }

    const rows = await readRows();
    const suspect: { row: (typeof rows)[number]; u: string; set: string; id: string }[] = [];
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
      suspect.push({ row, u, set: q.set || row.set_id, id: q.id || row.local_id });
    }

    // ---- sweep: probe every unverified tcgdex url once
    if (params.get("sweep")) {
      const lim = Math.min(900, Math.max(1, parseInt(params.get("lim") ?? "400", 10) || 400));
      const done = new Set((await readFix()).map((d) => `${d.set_id}|${d.url_id}`));
      const todo = suspect.filter((s) => !done.has(`${s.set}|${s.id}`)).slice(0, lim);
      const recs = await mapPool(todo, 16, async ({ row, u, set, id }): Promise<Rec> => {
        const base: Rec = { set_id: set, url_id: id, status: "dead", new_small: null, new_large: null, source: null };
        const orig = row.image_small && row.image_small.startsWith("https://assets.tcgdex.net/") ? row.image_small : u;
        if (await alive(orig)) return { ...base, status: "alive" };
        for (const loc of locs.get(set) ?? []) {
          const keySet = new Set(loc.keys);
          let hit: string | null = keySet.has(id) ? id : null;
          if (!hit) hit = numVariants(id).find((v) => keySet.has(v)) ?? null;
          if (!hit) hit = loc.keys.find((k) => k.toLowerCase() === id.toLowerCase()) ?? null;
          if (!hit) continue;
          const pre = `https://assets.tcgdex.net/${loc.lang}/${loc.serie}/${set}/${hit}`;
          if (await alive(`${pre}/low.webp`)) {
            const high = `${pre}/high.webp`;
            return { ...base, status: "tcg", new_small: `${pre}/low.webp`, new_large: (await alive(high)) ? high : `${pre}/low.webp`, source: `${loc.lang}/${loc.serie}/${set}/${hit}` };
          }
        }
        for (const n of [...new Set([id, row.local_id].filter(Boolean))].filter((x) => /^[A-Za-z0-9.\-]+$/.test(x))) {
          for (const v of numVariants(n)) {
            const small = `https://images.pokemontcg.io/${set}/${v}.png`;
            if (!(await alive(small))) continue;
            const hires = `https://images.pokemontcg.io/${set}/${v}_hires.png`;
            return { ...base, status: "ptcg", new_small: small, new_large: (await alive(hires)) ? hires : small, source: `pokemontcg.io/${set}/${v}` };
          }
        }
        return base;
      });
      await writeRecs(recs);
      const tally = (st: string) => recs.filter((r) => r.status === st).length;
      return NextResponse.json({
        dbTotal: rows.length,
        manifestOk,
        nonTcgdex,
        suspectTotal: suspect.length,
        alreadyProbed: done.size,
        scanned: todo.length,
        alive: tally("alive"),
        tcg: tally("tcg"),
        ptcg: tally("ptcg"),
        dead: tally("dead"),
      });
    }

    // ---- mirror card lists (pokemontcg.io), cached per set code
    type Mirror = { byNum: Map<string, { small: string; large: string }>; byName: Map<string, { small: string; large: string }>; n: number };
    const mirrorCache = new Map<string, Mirror | null>();
    async function mirror(code: string): Promise<Mirror | null> {
      if (mirrorCache.has(code)) return mirrorCache.get(code) ?? null;
      const byNum = new Map<string, { small: string; large: string }>();
      const byName = new Map<string, { small: string; large: string }>();
      let got = 0;
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      for (let page = 1; page <= 4; page++) {
        let j: any = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(`${PTCG_API}?q=set.id:${encodeURIComponent(code)}&pageSize=250&page=${page}`, { cache: "no-store" });
            if (r.ok) {
              j = await r.json();
              break;
            }
            if (r.status === 429 || r.status >= 500) {
              await sleep(1500 * (attempt + 1));
              continue;
            }
            break;
          } catch {
            await sleep(1200 * (attempt + 1));
          }
        }
        const arr = (j?.data ?? []) as any[];
        if (!arr.length) break;
        for (const c of arr) {
          const small: string | undefined = c?.images?.small;
          if (!small || !c?.number) continue;
          got++;
          const rec = { small, large: c?.images?.large ?? small };
          if (!byNum.has(c.number)) byNum.set(c.number, rec);
          const nm = String(c.name ?? "").trim().toLowerCase();
          if (nm && !byName.has(nm)) byName.set(nm, rec);
        }
        if (arr.length < 250) break;
      }
      const m = got ? { byNum, byName, n: got } : null;
      mirrorCache.set(code, m);
      return m;
    }

    // names for every card, keyed both by local id and by the id inside the url
    const nameOf = new Map<string, string>();
    for (const r of rows) {
      const nm = (r.name ?? "").trim();
      nameOf.set(`${r.set_id}|${r.local_id}`, nm);
      const uid = parse(r.image_base ?? "").id;
      if (uid) nameOf.set(`${r.set_id}|${uid}`, nm);
    }

    // ---- alias pass: dead rows → mirror set code, matched by card name first
    if (params.get("alias")) {
      const lim = Math.min(900, Math.max(1, parseInt(params.get("lim") ?? "400", 10) || 400));
      const dead = (params.get("retry") ? [...(await readFix("dead")), ...(await readFix("dead2"))] : await readFix("dead")).slice(0, lim);
      const recs: Rec[] = [];
      const buf: Rec[] = [];
      const mirrorStats: Record<string, number> = {};
      for (const d of dead) {
        const nm = (nameOf.get(`${d.set_id}|${d.url_id}`) ?? "").toLowerCase();
        let pick: { small: string; large: string; via: string } | null = null;
        const pocket = POCKET[d.set_id];
        if (pocket && /^[A-Za-z0-9]+$/.test(d.url_id)) {
          const u = `https://raw.githubusercontent.com/PocketDecks/pokemon-tcg-pocket-cards/refs/heads/main/images/webp/cards/${pocket}/${d.url_id}.webp`;
          if (await alive(u)) pick = { small: u, large: u, via: `pocket/${pocket}/${d.url_id}` };
        }
        if (!pick) {
          const codes = [...new Set([...(ALIAS[d.set_id] ?? []), d.set_id])];
          for (const code of codes) {
            const mi = await mirror(code);
            mirrorStats[code] = mi ? mi.n : -1;
            if (!mi) continue;
            let hit = nm ? mi.byName.get(nm) : undefined;
            let via = `${code}/name`;
            if (!hit) {
              for (const v of numVariants(d.url_id)) {
                const h = mi.byNum.get(v);
                if (h) {
                  hit = h;
                  via = `${code}/num:${v}`;
                  break;
                }
              }
            }
            if (hit && (await alive(hit.small))) {
              pick = { ...hit, via };
              break;
            }
          }
        }
        const rec: Rec = pick
          ? { set_id: d.set_id, url_id: d.url_id, status: "alias", new_small: pick.small, new_large: pick.large, source: pick.via }
          : { set_id: d.set_id, url_id: d.url_id, status: "dead2", new_small: null, new_large: null, source: null };
        recs.push(rec);
        await flush(rec, buf);
      }
      await writeRecs(buf);
      return NextResponse.json({
        scanned: dead.length,
        alias: recs.filter((r) => r.status === "alias").length,
        stillDead: recs.filter((r) => r.status === "dead2").length,
        stillDeadSets: [...new Set(recs.filter((r) => r.status === "dead2").map((r) => r.set_id))],
        mirrors: mirrorStats,
      });
    }

    // ---- diagnostics: ?diag=1&codes=mcd11,me55c&q=Charizard
    if (params.get("diag")) {
      const codes = (params.get("codes") ?? "").split(",").filter(Boolean).slice(0, 8);
      const out: Record<string, unknown> = {};
      for (const c of codes) {
        const mi = await mirror(c);
        out[c] = mi ? { n: mi.n, nums: [...mi.byNum.keys()].slice(0, 10), names: [...mi.byName.keys()].slice(0, 10) } : null;
      }
      const q = params.get("q");
      if (q) {
        let arr: any[] = [];
        try {
          const r = await fetch(`${PTCG_API}?q=${encodeURIComponent(`name:"${q}"`)}&pageSize=20`, { cache: "no-store" });
          out._qStatus = r.status;
          if (r.ok) arr = ((await r.json())?.data ?? []) as any[];
        } catch (e) {
          out._qErr = String(e);
        }
        out._q = arr.slice(0, 8).map((c) => `${c?.set?.id}/${c?.number}|${c?.name}|${c?.images?.small ?? "NOIMG"}`);
      }
      return NextResponse.json(out);
    }

    // ---- name pass: last resort, exact card-name lookup across the whole catalogue
    if (params.get("name")) {
      const lim = Math.min(200, Math.max(1, parseInt(params.get("lim") ?? "40", 10) || 40));
      const seen = new Set<string>();
      const dead = [...(await readFix("dead2")), ...(await readFix("dead3"))]
        .filter((d) => !NO_NAME_MATCH.has(d.set_id) && !seen.has(`${d.set_id}|${d.url_id}`) && seen.add(`${d.set_id}|${d.url_id}`))
        .slice(0, lim);
      const cardCache = new Map<string, any[] | null>();
      async function byName(name: string) {
        const key = name.toLowerCase();
        if (cardCache.has(key)) return cardCache.get(key) ?? null;
        let arr: any[] | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(`${PTCG_API}?q=${encodeURIComponent(`name:"${name}"`)}&pageSize=100`, { cache: "no-store" });
            if (r.ok) {
              arr = ((await r.json())?.data ?? []) as any[];
              break;
            }
            if (r.status === 429 || r.status >= 500) {
              await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
              continue;
            }
            break;
          } catch {
            await new Promise((res) => setTimeout(res, 1200 * (attempt + 1)));
          }
        }
        cardCache.set(key, arr);
        return arr;
      }
      const recs: Rec[] = [];
      const buf: Rec[] = [];
      for (const d of dead) {
        const nm = (nameOf.get(`${d.set_id}|${d.url_id}`) ?? "").trim();
        let pick: { small: string; large: string; via: string } | null = null;
        if (nm) {
          const cands = (await byName(nm)) ?? [];
          const scored = cands
            .filter((c) => String(c?.name ?? "").trim().toLowerCase() === nm.toLowerCase() && c?.images?.small)
            .sort((a, b) => String(b?.set?.releaseDate ?? "").localeCompare(String(a?.set?.releaseDate ?? "")));
          for (const c of scored.slice(0, 6)) {
            if (await alive(c.images.small)) {
              pick = { small: c.images.small, large: c.images.large ?? c.images.small, via: `api:${c.set?.id}/${c.number}` };
              break;
            }
          }
        }
        const rec: Rec = pick
          ? { set_id: d.set_id, url_id: d.url_id, status: "name", new_small: pick.small, new_large: pick.large, source: pick.via }
          : { set_id: d.set_id, url_id: d.url_id, status: "dead3", new_small: null, new_large: null, source: null };
        recs.push(rec);
        await flush(rec, buf);
      }
      await writeRecs(buf);
      return NextResponse.json({
        scanned: dead.length,
        name: recs.filter((r) => r.status === "name").length,
        stillDead: recs.filter((r) => r.status === "dead3").length,
        stillDeadSets: [...new Set(recs.filter((r) => r.status === "dead3").map((r) => r.set_id))],
      });
    }

    // ---- verify pass: re-probe rows that already have a replacement url
    if (params.get("verify")) {
      const lim = Math.min(900, Math.max(1, parseInt(params.get("lim") ?? "400", 10) || 400));
      const targets = rows.filter((r) => {
        const s = r.image_small ?? "";
        return s && !s.startsWith("https://assets.tcgdex.net/");
      });
      const todo = targets.slice(0, lim);
      const res = await mapPool(todo, 16, async (r) => ({ ok: await alive(r.image_small!), small: r.image_small! }));
      const bad = res.filter((x) => !x.ok);
      return NextResponse.json({ mirrorRows: targets.length, scanned: todo.length, ok: res.length - bad.length, bad: bad.length, badSample: bad.slice(0, 10).map((b) => b.small) });
    }

    // ---- summary
    const fixes = await readFix();
    return NextResponse.json({
      langs,
      dbTotal: rows.length,
      manifestOk,
      nonTcgdex,
      suspectTotal: suspect.length,
      fixRows: fixes.length,
      suspectBySet: Object.fromEntries(
        [...suspect.reduce((m, s) => m.set(s.set, (m.get(s.set) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]),
      ),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
