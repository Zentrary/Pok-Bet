"use client";
import { useDeferredEffect } from "@/lib/use-deferred-effect";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Filter,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Button, Card, Input, Select, Skeleton, Badge } from "@/components/ui";
import { fmt, cn , fmtDateTime } from "@/lib/utils";

type Ledger = {
  id: number;
  delta_points: number;
  balance_before: number;
  balance_after: number;
  kind: string;
  ref_type: string | null;
  ref_id: string | null;
  note: string | null;
  created_at: string;
};

const KINDS: { id: string; th: string; en: string }[] = [
  { id: "topup", th: "เติมพอยต์", en: "Top-up" },
  { id: "bonus", th: "โบนัส", en: "Bonus" },
  { id: "coupon", th: "คูปอง", en: "Coupon" },
  { id: "pack_open", th: "เปิดซอง", en: "Pack open" },
  // CHANGED: casino pack ledger labels, so point history stays readable in both languages.
  { id: "roulette", th: "รูเล็ต", en: "Roulette" },
  { id: "sicbo", th: "สิกโบ", en: "Sic Bo" },
  { id: "updown", th: "เซเว่น อัป–ดาวน์", en: "7 Up 7 Down" },
  { id: "pokdeng", th: "ป๊อกเด้ง", en: "Pok Deng" },
  { id: "videopoker", th: "วิดีโอโป๊กเกอร์", en: "Video Poker" },
  { id: "bingo", th: "บิงโก 75", en: "Bingo 75" },
  { id: "fish", th: "ยิงปลา", en: "Fish Hunter" },
  { id: "buyback", th: "ขายคืน", en: "Buyback" },
  { id: "shipping_fee", th: "ค่าจัดส่ง", en: "Shipping fee" },
  { id: "withdrawal_hold", th: "พักยอดรอถอน", en: "Withdrawal hold" },
  { id: "withdrawal_refund", th: "คืนยอดถอน", en: "Withdrawal refund" },
  { id: "refund", th: "คืนเงิน", en: "Refund" },
  { id: "admin_adjust", th: "แอดมินปรับยอด", en: "Admin adjust" },
];

const PAGE_SIZE = 25;

export default function HistoryPage() {
  const { lang } = useI18n();
  const { profile, balance, loading } = useAuth();
  const th = lang === "th";

  const [rows, setRows] = useState<Ledger[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState("all");
  const [dir, setDir] = useState("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [asc, setAsc] = useState(false);
  const [sum, setSum] = useState<{ in_all: number; out_all: number; tx_count: number; in_30d: number; out_30d: number } | null>(null);

  const label = useMemo(() => new Map(KINDS.map((k) => [k.id, k])), []);

  useEffect(() => {
    if (!profile) return;
    void supabase.rpc("tcg_wallet_dashboard").then(({ data }) => {
      const d = data as { in_all: number; out_all: number; tx_count: number; in_30d: number; out_30d: number } | null;
      if (d) setSum({ in_all: Number(d.in_all) || 0, out_all: Number(d.out_all) || 0, tx_count: Number(d.tx_count) || 0, in_30d: Number(d.in_30d) || 0, out_30d: Number(d.out_30d) || 0 });
    });
  }, [profile]);

  const load = useCallback(async () => {
    if (!profile) return;
    setRows(null);
    let query = supabase
      .from("tcg_ledger")
      .select("id,delta_points,balance_before,balance_after,kind,ref_type,ref_id,note,created_at", { count: "exact" })
      .eq("user_id", profile.id)
      .order("created_at", { ascending: asc })
      .order("id", { ascending: asc })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (kind !== "all") query = query.eq("kind", kind);
    if (dir === "in") query = query.gt("delta_points", 0);
    if (dir === "out") query = query.lt("delta_points", 0);
    if (q.trim()) query = query.ilike("note", `%${q.trim()}%`);
    if (from) query = query.gte("created_at", `${from}T00:00:00`);
    if (to) query = query.lte("created_at", `${to}T23:59:59`);
    const { data, count } = await query;
    setRows((data as Ledger[]) ?? []);
    setTotal(count ?? 0);
  }, [profile, page, kind, dir, q, from, to, asc]);

  useDeferredEffect(() => load(), [load]);

  /** every filter change restarts from the first page (no stale-page fetch) */
  const setKindF = (v: string) => { setPage(0); setKind(v); };
  const setDirF = (v: string) => { setPage(0); setDir(v); };
  const setQF = (v: string) => { setPage(0); setQ(v); };
  const setFromF = (v: string) => { setPage(0); setFrom(v); };
  const setToF = (v: string) => { setPage(0); setTo(v); };
  const clearAll = () => { setPage(0); setKind("all"); setDir("all"); setQ(""); setFrom(""); setTo(""); };

  if (!loading && !profile)
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-white/20" />
        <p className="mt-3 text-sm text-white/50">{th ? "กรุณาเข้าสู่ระบบ" : "Please sign in"}</p>
        <Link href="/login" className="mt-5 inline-block"><Button>{th ? "เข้าสู่ระบบ" : "Sign in"}</Button></Link>
      </div>
    );

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = kind !== "all" || dir !== "all" || !!q.trim() || !!from || !!to;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 pb-24 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/account" className="text-[11px] text-white/35 hover:text-white/70">
            ← {th ? "กระเป๋าพอยต์" : "Wallet"}
          </Link>
          <h1 className="mt-1 font-display text-2xl font-extrabold">{th ? "ประวัติพอยต์" : "Point history"}</h1>
          <p className="mt-1 text-xs text-white/40">
            {th ? "ทุกรายการที่กระเป๋าของคุณเคยเคลื่อนไหว ย้อนดูได้ไม่จำกัด" : "Every movement of your wallet, page back as far as you like."}
          </p>
        </div>
        <Badge className="border-gold/25 bg-gold/10 text-gold"><Coins className="h-3 w-3" /> {fmt(balance)}</Badge>
      </div>

      {/* mini dashboard */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40"><Wallet className="h-3.5 w-3.5 text-gold" /> {th ? "ยอดคงเหลือ" : "Balance"}</div>
          <div className="mt-1 font-display text-xl font-extrabold text-gold">{fmt(balance)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40"><ArrowDownLeft className="h-3.5 w-3.5 text-emerald-400" /> {th ? "ได้มาทั้งหมด" : "Total in"}</div>
          <div className="mt-1 font-display text-xl font-extrabold text-emerald-400">+{fmt(sum?.in_all ?? 0)}</div>
          <div className="text-[10px] text-white/30">{th ? "30 วัน" : "30d"} +{fmt(sum?.in_30d ?? 0)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40"><ArrowUpRight className="h-3.5 w-3.5 text-red-300" /> {th ? "ใช้ไปทั้งหมด" : "Total out"}</div>
          <div className="mt-1 font-display text-xl font-extrabold text-red-300">-{fmt(sum?.out_all ?? 0)}</div>
          <div className="text-[10px] text-white/30">{th ? "30 วัน" : "30d"} -{fmt(sum?.out_30d ?? 0)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/40"><Filter className="h-3.5 w-3.5" /> {th ? "รายการทั้งหมด" : "Entries"}</div>
          <div className="mt-1 font-display text-xl font-extrabold">{fmt(sum?.tx_count ?? 0)}</div>
          <div className="text-[10px] text-white/30">{th ? `กำลังดู ${fmt(total)} รายการ` : `${fmt(total)} matching`}</div>
        </Card>
      </div>

      {/* filters */}
      <Card className="mt-4 p-3.5">
        <div className="grid gap-2 sm:grid-cols-[1fr_150px_120px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/25" />
            <Input className="pl-9" value={q} onChange={(e) => setQF(e.target.value)} placeholder={th ? "ค้นหาจากรายละเอียดรายการ" : "Search note"} />
          </div>
          <Select value={kind} onChange={(e) => setKindF(e.target.value)}>
            <option value="all">{th ? "ทุกประเภท" : "All types"}</option>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>{th ? k.th : k.en}</option>
            ))}
          </Select>
          <Select value={dir} onChange={(e) => setDirF(e.target.value)}>
            <option value="all">{th ? "เข้า+ออก" : "In & out"}</option>
            <option value="in">{th ? "ได้อย่างเดียว" : "Money in"}</option>
            <option value="out">{th ? "ใช้อย่างเดียว" : "Money out"}</option>
          </Select>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <label className="flex flex-col gap-1 text-[11px] text-white/45 sm:flex-row sm:items-center sm:gap-1.5">
            {th ? "จากวันที่" : "From"}
            <Input type="date" className="h-9 w-full text-xs sm:w-40" value={from} onChange={(e) => setFromF(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-white/45 sm:flex-row sm:items-center sm:gap-1.5">
            {th ? "ถึงวันที่" : "To"}
            <Input type="date" className="h-9 w-full text-xs sm:w-40" value={to} onChange={(e) => setToF(e.target.value)} />
          </label>
          <Button variant="ghost" size="sm" className="col-span-2 min-h-10 sm:col-span-1" onClick={() => setAsc((v) => !v)}>
            <ArrowUpDown className="h-3.5 w-3.5" /> {asc ? (th ? "เก่าสุดก่อน" : "Oldest first") : (th ? "ล่าสุดก่อน" : "Newest first")}
          </Button>
          {filtered && (
            <Button variant="ghost" size="sm" className="col-span-2 min-h-10 sm:col-span-1" onClick={clearAll}>
              {th ? "ล้างตัวกรอง" : "Clear filters"}
            </Button>
          )}
        </div>
      </Card>

      {/* rows */}
      {rows === null ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : rows.length === 0 ? (
        <Card className="mt-4 p-12 text-center">
          <Filter className="mx-auto h-8 w-8 text-white/20" />
          <p className="mt-3 text-sm text-white/40">{th ? "ไม่พบรายการในช่วง/ตัวกรองนี้" : "Nothing matches these filters."}</p>
          {filtered && (
            <Button variant="ghost" className="mt-4" onClick={clearAll}>
              {th ? "ล้างตัวกรอง" : "Clear filters"}
            </Button>
          )}
        </Card>
      ) : (
        <div className="mt-4 space-y-2">
          {rows.map((r) => {
            const k = label.get(r.kind);
            const positive = r.delta_points > 0;
            return (
              <Card key={r.id} className="flex items-center gap-3 p-3.5">
                <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", positive ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/10 text-red-400")}>
                  {positive ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium">{k ? (th ? k.th : k.en) : r.kind}</span>
                    {r.ref_id && (
                      <span className="rounded border border-white/10 px-1.5 py-px font-mono text-[9px] text-white/35">
                        <span className="sm:hidden">{String(r.ref_id).slice(0, 8)}</span>
                        <span className="hidden sm:inline">{String(r.ref_id).slice(0, 18)}</span>
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-white/35">{r.note || "—"}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className={cn("font-display text-sm font-bold", positive ? "text-emerald-400" : "text-red-300")}>
                    {positive ? "+" : ""}{fmt(r.delta_points)}
                  </div>
                  <div className="text-[10px] text-white/30">{th ? "คงเหลือ" : "bal"} {fmt(r.balance_after)}</div>
                  <div className="text-[10px] text-white/25">{fmtDateTime(r.created_at, th ? "th-TH" : "en-GB")}</div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* pagination */}
      {total > PAGE_SIZE && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            <ChevronLeft className="h-4 w-4" /> {th ? "ก่อนหน้า" : "Prev"}
          </Button>
          <span className="px-2 text-xs text-white/45">
            {th ? `หน้า ${page + 1} / ${pages}` : `Page ${page + 1} of ${pages}`}
          </span>
          <Button variant="ghost" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            {th ? "ถัดไป" : "Next"} <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
