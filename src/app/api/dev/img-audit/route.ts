import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

/**
 * TEMPORARY dev-only image repair tool.
 *
 * Card scans live at  https://assets.tcgdex.net/{lang}/{serie}/{set}/{id}/{quality}.webp
 * so a url splits to p[3]=lang p[4]=serie p[5]=set p[6]=id p[7]=quality.ext
 *
 * Modes (each one only loads what it needs)
 *  ?probe=1&urls=  → live HEAD/GET oracle for up to 12 urls
 *  ?name=1&lim=    → resolve rows flagged dead2/dead3 by exact card-name lookup (pokemontcg.io)
 *  ?alias=1&lim=   → resolve dead rows through mirror set codes / TCG Pocket
 *  ?verify=1&lim=  → re-probe rows that already carry a replacement url
 *  ?sweep=1&lim=   → probe every url the tcgdex manifest cannot verify (needs the manifest)
 *  (none)          → summary
 * The whole file is deleted once the catalogue verifies clean.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type SerieMap = Record<string, Record<string, Record<string, string>>>;
type Rec = { set_id: string; url_id: string; status: string; new_small: string | null; new_large: string | null; source: string | null };

const PTCG_API = "https://api.pokemontcg.io/v2/cards";
const POCKET_BASE = "https://raw.githubusercontent.com/PocketDecks/pokemon-tcg-pocket-cards/refs/heads/main/images/webp/cards";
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
/** bespoke art (fan/creator cards, alternate-art variants): never substitute another scan */
const NO_NAME_MATCH = new Set(["ex5.5", "xya"]);

const aliveCache = new Map<string, boolean>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** hosts that answer 200 with a placeholder image instead of 404 */
const SOFT404_HOSTS = ["images.scrydex.com"];
const PLACEHOLDER_BYTES = 45551;
const PLACEHOLDER_SHA = "01f03f71564c";

async function sha6(buf: Uint8Array) {
  try {
    const h = await crypto.subtle.digest("SHA-256", buf as unknown as ArrayBuffer);
    return [...new Uint8Array(h)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

async function alive(url: string): Promise<boolean> {
  const hit = aliveCache.get(url);
  if (hit !== undefined) return hit;
  let ok = false;
  try {
    if (SOFT404_HOSTS.some((h) => url.includes(h))) {
      // soft-404 host: the bytes decide, not the status code
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        ok = buf.length !== PLACEHOLDER_BYTES && (await sha6(buf)) !== PLACEHOLDER_SHA && buf.length > 4000;
      }
    } else {
      const r = await fetch(url, { method: "HEAD", cache: "no-store" });
      if (r.ok) ok = true;
      else if (r.status === 403 || r.status === 405 || r.status === 501 || r.status >= 500) {
        const g = await fetch(url, { method: "GET", cache: "no-store" });
        ok = g.ok;
      }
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

const parse = (u: string) => {
  const p = (u ?? "").split("/");
  return { lang: p[3] ?? "", serie: p[4] ?? "", set: p[5] ?? "", id: p[6] ?? "" };
};

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const lim = Math.min(600, Math.max(1, parseInt(params.get("lim") ?? "60", 10) || 60));

    async function readFix(status?: string) {
      let out: { set_id: string; url_id: string }[] = [];
      for (let off = 0; ; off += 1000) {
        let q = sb.from("tcg_img_fix").select("set_id,url_id").order("set_id").order("url_id").range(off, off + 999);
        if (status) q = q.in("status", status.split("|"));
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        const arr = (data as { set_id: string; url_id: string }[]) ?? [];
        out = out.concat(arr);
        if (arr.length < 1000) break;
      }
      return out;
    }
    async function writeRecs(recs: Rec[]) {
      if (!recs.length) return;
      const { error } = await sb.from("tcg_img_fix").upsert(recs, { onConflict: "set_id,url_id" });
      if (error) throw new Error(error.message);
    }
    /** names of the cards that belong to the given sets, keyed by local id and by url id */
    async function namesFor(sets: string[]) {
      const m = new Map<string, string>();
      const meta = new Map<string, { hp: number | null; cat: string }>();
      const uniq = [...new Set(sets)];
      for (let i = 0; i < uniq.length; i += 15) {
        const slice = uniq.slice(i, i + 15);
        for (let off = 0; ; off += 1000) {
          const { data, error } = await sb
            .from("tcg_cards")
            .select("set_id,local_id,name,image_base,hp,category")
            .in("set_id", slice)
            .order("set_id")
            .order("local_id")
            .range(off, off + 999);
          if (error) throw new Error(error.message);
          const arr =
            (data as { set_id: string; local_id: string; name: string | null; image_base: string | null; hp: number | null; category: string | null }[]) ?? [];
          for (const r of arr) {
            const nm = (r.name ?? "").trim();
            m.set(`${r.set_id}|${r.local_id}`, nm);
            meta.set(`${r.set_id}|${r.local_id}`, { hp: r.hp, cat: (r.category ?? "").toLowerCase() });
            const uid = parse(r.image_base ?? "").id;
            if (uid) {
              m.set(`${r.set_id}|${uid}`, nm);
              meta.set(`${r.set_id}|${uid}`, { hp: r.hp, cat: (r.category ?? "").toLowerCase() });
            }
          }
          if (arr.length < 1000) break;
        }
      }
      return { names: m, meta };
    }

    // ---- probe oracle ----------------------------------------------------
    if (params.get("probe")) {
      const urls = (params.get("urls") ?? "").split(",").filter(Boolean).slice(0, 12);
      const out: Record<string, boolean> = {};
      for (const u of urls) out[u] = await alive(u);
      return NextResponse.json(out);
    }

    // ---- deep probe: ?probe2=1&urls=… → status/type/bytes/sha (defeats soft-404 hosts)
    if (params.get("probe2")) {
      const urls = (params.get("urls") ?? "").split(",").filter(Boolean).slice(0, 12);
      const out: Record<string, unknown> = {};
      for (const u of urls) {
        try {
          const r = await fetch(u, { cache: "no-store" });
          const buf = new Uint8Array(await r.arrayBuffer());
          let sha = "";
          try {
            const h = await crypto.subtle.digest("SHA-256", buf as unknown as ArrayBuffer);
            sha = [...new Uint8Array(h)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
          } catch {
            sha = "nohash";
          }
          out[u] = { status: r.status, type: r.headers.get("content-type"), len: buf.length, sha };
        } catch (e) {
          out[u] = { error: String(e) };
        }
      }
      return NextResponse.json(out);
    }

    // ---- hashfix: re-check stored urls on soft-404 hosts, reset placeholders to dead2
    if (params.get("hashfix")) {
      const host = params.get("host") ?? "scrydex";
      type T = { set_id: string; url_id: string; status: string; new_small: string | null; new_large: string | null; source: string | null };
      let targets: T[] = [];
      for (let off = 0; ; off += 1000) {
        const { data, error } = await sb
          .from("tcg_img_fix")
          .select("set_id,url_id,status,new_small,new_large,source")
          .like("new_small", `*${host}*`)
          .range(off, off + 999);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        const arr = (data as T[]) ?? [];
        targets = targets.concat(arr);
        if (arr.length < 1000) break;
      }
      const checked = await mapPool(targets, 8, async (t) => {
        let len = -1;
        let sha = "";
        try {
          const r = await fetch(t.new_small!, { cache: "no-store" });
          const buf = new Uint8Array(await r.arrayBuffer());
          len = buf.length;
          sha = await sha6(buf);
        } catch {
          /* leave len -1 */
        }
        return { t, len, sha };
      });
      const shaCount = new Map<string, number>();
      for (const c of checked) shaCount.set(c.sha, (shaCount.get(c.sha) ?? 0) + 1);
      const recs: Rec[] = checked.map(({ t, len, sha }) => {
        const placeholder = len === PLACEHOLDER_BYTES || sha === PLACEHOLDER_SHA || (shaCount.get(sha) ?? 0) >= 3 || len < 4000;
        return placeholder
          ? { set_id: t.set_id, url_id: t.url_id, status: "dead2", new_small: null, new_large: null, source: `placeholder:${len}:${sha}` }
          : { set_id: t.set_id, url_id: t.url_id, status: t.status, new_small: t.new_small, new_large: t.new_large, source: `${t.source}#${sha}:${len}` };
      });
      await writeRecs(recs.slice(0, 200));
      for (let i = 200; i < recs.length; i += 200) await writeRecs(recs.slice(i, i + 200));
      return NextResponse.json({
        host,
        checked: checked.length,
        placeholder: recs.filter((r) => r.status === "dead2").length,
        kept: recs.filter((r) => r.status !== "dead2").length,
        shas: Object.fromEntries([...shaCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)),
      });
    }

    // ---- scry pass: ?scry=1&lim=… → scrydex serves scans under the very same
    // {set}-{localId} keys this DB uses, so every still-dead row gets an exact-match try.
    if (params.get("scry")) {
      const todo = (await readFix("dead|dead2|dead3")).slice(0, lim);
      // map set|urlId → the card's own local id
      const localOf = new Map<string, string>();
      const uniqSets = [...new Set(todo.map((t) => t.set_id))];
      for (let i = 0; i < uniqSets.length; i += 15) {
        const slice = uniqSets.slice(i, i + 15);
        for (let off = 0; ; off += 1000) {
          const { data, error } = await sb
            .from("tcg_cards")
            .select("set_id,local_id,image_base")
            .in("set_id", slice)
            .order("set_id")
            .order("local_id")
            .range(off, off + 999);
          if (error) return NextResponse.json({ error: error.message }, { status: 500 });
          const arr = (data as { set_id: string; local_id: string; image_base: string | null }[]) ?? [];
          for (const r of arr) {
            localOf.set(`${r.set_id}|${r.local_id}`, r.local_id);
            const uid = parse(r.image_base ?? "").id;
            if (uid) localOf.set(`${r.set_id}|${uid}`, r.local_id);
          }
          if (arr.length < 1000) break;
        }
      }
      const buf: Rec[] = [];
      const recs = await mapPool(todo, 8, async (d): Promise<Rec> => {
        const key = `${d.set_id}|${d.url_id}`;
        const localId = localOf.get(key) ?? d.url_id;
        let safe = localId;
        try {
          safe = decodeURIComponent(localId);
        } catch {
          safe = localId;
        }
        const pre = `https://images.scrydex.com/pokemon/${encodeURIComponent(d.set_id)}-${encodeURIComponent(safe)}`;
        const small = `${pre}/small`;
        const rec: Rec = { set_id: d.set_id, url_id: d.url_id, status: "dead3", new_small: null, new_large: null, source: null };
        if (await alive(small)) {
          const large = `${pre}/large`;
          rec.status = "scry";
          rec.new_small = small;
          rec.new_large = (await alive(large)) ? large : small;
          rec.source = `scrydex/${d.set_id}-${safe}`;
        }
        buf.push(rec);
        if (buf.length >= 20) await writeRecs(buf.splice(0, buf.length));
        return rec;
      });
      await writeRecs(buf);
      return NextResponse.json({
        scanned: todo.length,
        scry: recs.filter((r) => r.status === "scry").length,
        stillDead: recs.filter((r) => r.status !== "scry").length,
        stillDeadSets: [...new Set(recs.filter((r) => r.status !== "scry").map((r) => r.set_id))],
      });
    }

    // ---- mirror card lists (pokemontcg.io), cached per set code -----------
    type Mirror = { byNum: Map<string, { small: string; large: string }>; byName: Map<string, { small: string; large: string }>; n: number };
    const mirrorCache = new Map<string, Mirror | null>();
    async function mirror(code: string): Promise<Mirror | null> {
      if (mirrorCache.has(code)) return mirrorCache.get(code) ?? null;
      const byNum = new Map<string, { small: string; large: string }>();
      const byName = new Map<string, { small: string; large: string }>();
      let got = 0;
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

    // ---- name pass: exact card-name lookup across the whole catalogue -----
    if (params.get("name")) {
      const todo = (await readFix("dead2|dead3")).filter((d) => !NO_NAME_MATCH.has(d.set_id)).slice(0, lim);
      const { names: nameOf, meta } = await namesFor(todo.map((t) => t.set_id));
      const cardCache = new Map<string, any[] | null>();
      async function byName(name: string) {
        const key = name.toLowerCase();
        if (cardCache.has(key)) return cardCache.get(key) ?? null;
        let arr: any[] | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(
              `${PTCG_API}?q=${encodeURIComponent(`name:"${name}"`)}&pageSize=25&orderBy=-set.releaseDate`,
              { cache: "no-store" },
            );
            if (r.ok) {
              arr = ((await r.json())?.data ?? []) as any[];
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
        cardCache.set(key, arr);
        return arr;
      }
      const buf: Rec[] = [];
      const recs = await mapPool(todo, 8, async (d): Promise<Rec> => {
        const key = `${d.set_id}|${d.url_id}`;
        const nm = (nameOf.get(key) ?? "").trim();
        const want = meta.get(key);
        let pick: { small: string; large: string; via: string } | null = null;
        if (nm) {
          const cands = (await byName(nm)) ?? [];
          const scored = cands
            .filter((c) => String(c?.name ?? "").trim().toLowerCase() === nm.toLowerCase() && c?.images?.small)
            .map((c) => {
              const cat = String(c?.supertype ?? "").toLowerCase();
              const score = (want?.hp != null && Number(c?.hp) === want.hp ? 2 : 0) + (want?.cat && cat.includes(want.cat.slice(0, 4)) ? 1 : 0);
              return { c, score };
            })
            .sort((a, b) => b.score - a.score || String(b.c?.set?.releaseDate ?? "").localeCompare(String(a.c?.set?.releaseDate ?? "")));
          const best = scored[0]?.c;
          if (best) pick = { small: best.images.small, large: best.images.large ?? best.images.small, via: `api:${best.set?.id}/${best.number}` };
        }
        const rec: Rec = pick
          ? { set_id: d.set_id, url_id: d.url_id, status: "name", new_small: pick.small, new_large: pick.large, source: pick.via }
          : { set_id: d.set_id, url_id: d.url_id, status: "dead3", new_small: null, new_large: null, source: nm || null };
        buf.push(rec);
        if (buf.length >= 20) await writeRecs(buf.splice(0, buf.length));
        return rec;
      });
      await writeRecs(buf);
      return NextResponse.json({
        scanned: todo.length,
        name: recs.filter((r) => r.status === "name").length,
        stillDead: recs.filter((r) => r.status === "dead3").length,
        sets: [...new Set(todo.map((t) => t.set_id))],
      });
    }

    // ---- alias pass ------------------------------------------------------
    if (params.get("alias")) {
      const dead = await readFix(params.get("retry") ? "dead|dead2" : "dead");
      const todo = dead.slice(0, lim);
      const { names: nameOf } = await namesFor(todo.map((t) => t.set_id));
      const recs: Rec[] = [];
      const buf: Rec[] = [];
      const mirrorStats: Record<string, number> = {};
      for (const d of todo) {
        const nm = (nameOf.get(`${d.set_id}|${d.url_id}`) ?? "").toLowerCase();
        let pick: { small: string; large: string; via: string } | null = null;
        const pocket = POCKET[d.set_id];
        if (pocket && /^[A-Za-z0-9]+$/.test(d.url_id)) {
          const u = `${POCKET_BASE}/${pocket}/${d.url_id}.webp`;
          if (await alive(u)) pick = { small: u, large: u, via: `pocket/${pocket}/${d.url_id}` };
        }
        if (!pick) {
          for (const code of [...new Set([...(ALIAS[d.set_id] ?? []), d.set_id])]) {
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
        buf.push(rec);
        if (buf.length >= 10) await writeRecs(buf.splice(0, buf.length));
      }
      await writeRecs(buf);
      return NextResponse.json({
        remaining: dead.length,
        scanned: todo.length,
        alias: recs.filter((r) => r.status === "alias").length,
        stillDead: recs.filter((r) => r.status === "dead2").length,
        mirrors: mirrorStats,
      });
    }

    // ---- verify pass: re-probe rows already carrying a replacement url ----
    if (params.get("verify")) {
      let targets: { set_id: string; local_id: string; image_small: string | null; image_base: string | null }[] = [];
      for (let off = 0; ; off += 1000) {
        const { data, error } = await sb
          .from("tcg_cards")
          .select("set_id,local_id,image_small,image_base")
          .not("image_small", "like", "https://assets.tcgdex.net/%")
          .order("set_id")
          .order("local_id")
          .range(off, off + 999);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        const arr = (data as typeof targets) ?? [];
        targets = targets.concat(arr);
        if (arr.length < 1000) break;
      }
      const todo = targets.slice(0, lim);
      const res = await mapPool(todo, 16, async (r) => ({ ok: await alive(r.image_small!), small: r.image_small!, set: r.set_id }));
      const bad = res.filter((x) => !x.ok);
      return NextResponse.json({
        mirrorRows: targets.length,
        scanned: todo.length,
        ok: res.length - bad.length,
        bad: bad.length,
        badSample: bad.slice(0, 12).map((b) => `${b.set} → ${b.small}`),
      });
    }

    // ---- diagnostics: ?diag=1&codes=mcd11,me55c&q=Charizard --------------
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

    // ---- manifest-backed modes (sweep + summary) --------------------------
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
    const suspect: { row: Row; u: string; set: string; id: string }[] = [];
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

    if (params.get("sweep")) {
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
            return {
              ...base,
              status: "tcg",
              new_small: `${pre}/low.webp`,
              new_large: (await alive(high)) ? high : `${pre}/low.webp`,
              source: `${loc.lang}/${loc.serie}/${set}/${hit}`,
            };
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
      await writeRecs(recs.slice(0, 200));
      for (let i = 200; i < recs.length; i += 200) await writeRecs(recs.slice(i, i + 200));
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
    return NextResponse.json({ error: String(e), stack: String((e as Error)?.stack ?? "").split("\n").slice(0, 4) }, { status: 500 });
  }
}
