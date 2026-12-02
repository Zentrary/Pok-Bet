"use client";

/**
 * Item 1 (detail): everything about one player in one screen — identity and
 * personal data, wallet, lifetime stats, address book, and history tabs
 * (game rounds / financial ledger / top-ups / withdrawals) via
 * tcg_admin_user_detail + tcg_admin_user_history.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/components/page-title";
import { fmt } from "@/lib/utils";
import Link from "next/link";
import { Badge, Card, Stat } from "@/components/ui";
import { ArrowLeft } from "lucide-react";

type Jsonb = Record<string, unknown>;

type Detail = {
  profile: Record<string, string | number | boolean | null> | null;
  email: string | null;
  wallet: { balance_points?: number; lifetime_topped_up?: number } | null;
  stats: Partial<Record<"rounds" | "wagered" | "paid_out" | "topups_thb" | "topup_count" | "withdrawals_thb" | "withdraw_count" | "vault_items", number>>;
  addresses: Jsonb[];
};

type HistoryKind = "rounds" | "ledger" | "topups" | "withdrawals";
const STEP = 50;

function when(v: unknown): string {
  const d = new Date(String(v ?? ""));
  return Number.isNaN(d.getTime()) ? String(v ?? "") : d.toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" });
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-white/[0.05] py-1.5 text-xs last:border-0">
      <span className="shrink-0 text-white/40">{label}</span>
      <span className="break-all text-right text-white/80">{value || "—"}</span>
    </div>
  );
}

export default function AdminUserDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params.id;
  const { lang } = useI18n();
  const { push } = useToast();
  const th = lang === "th";
  const [detail, setDetail] = useState<Detail | null>(null);
  // CHANGED: tab shows the member being edited, not a generic "Member".
  usePageTitle(detail?.profile ? `@${String(detail.profile.username ?? "")}` : null);
  const [notFound, setNotFound] = useState(false);
  const [kind, setKind] = useState<HistoryKind>("rounds");
  const [rows, setRows] = useState<Jsonb[]>([]);
  const [limit, setLimit] = useState(STEP);
  const [loadingRows, setLoadingRows] = useState(false);

  const TABS: { key: HistoryKind; label: string }[] = [
    { key: "rounds", label: th ? "ประวัติการเล่น" : "Game rounds" },
    { key: "ledger", label: th ? "ประวัติการเงิน" : "Wallet ledger" },
    { key: "topups", label: th ? "ประวัติเติมเงิน" : "Top-ups" },
    { key: "withdrawals", label: th ? "ประวัติถอนเงิน" : "Withdrawals" },
  ];

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("tcg_admin_user_detail", { p_user: userId });
      if (error) {
        if (error.message.includes("USER_NOT_FOUND")) setNotFound(true);
        else push(error.message, "error");
        return;
      }
      setDetail(data as Detail);
    })();
  }, [userId, push]);

  const loadRows = useCallback(async (k: HistoryKind, lim: number) => {
    setLoadingRows(true);
    const { data, error } = await supabase.rpc("tcg_admin_user_history", { p_user: userId, p_kind: k, p_limit: lim });
    setLoadingRows(false);
    if (error) {
      push(error.message, "error");
      return;
    }
    setRows((data as Jsonb[]) ?? []);
  }, [userId, push]);

  useEffect(() => {
    const timer = setTimeout(() => void loadRows(kind, STEP), 0);
    return () => clearTimeout(timer);
  }, [kind, loadRows]);

  if (notFound) {
    return (
      <div>
        <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white/80">
          <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับไปรายชื่อสมาชิก" : "Back to members"}
        </Link>
        <p className="mt-6 text-sm text-white/50">{th ? "ไม่พบผู้เล่นนี้" : "Player not found"}</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div>
        <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white/80">
          <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับไปรายชื่อสมาชิก" : "Back to members"}
        </Link>
        <p className="mt-6 text-sm text-white/40">{th ? "กำลังโหลดข้อมูลผู้เล่น…" : "Loading player…"}</p>
      </div>
    );
  }

  const p = detail.profile ?? {};
  const w = detail.wallet ?? {};
  const s = detail.stats ?? {};
  const name = [p.first_name, p.last_name].filter(Boolean).join(" ");

  return (
    <div>
      <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-white/80">
        <ArrowLeft className="h-3.5 w-3.5" /> {th ? "กลับไปรายชื่อสมาชิก" : "Back to members"}
      </Link>

      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <h1 className="font-display text-2xl font-extrabold">@{String(p.username ?? "")}</h1>
        <Badge className="border-gold/30 bg-gold/10 text-gold">{String(p.role ?? "customer")}</Badge>
        <Badge className={p.status === "active" ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300" : "border-red-400/30 bg-red-500/10 text-red-300"}>
          {String(p.status ?? "")}
        </Badge>
      </div>
      <p className="mt-1 text-xs text-white/35">{detail.email ?? ""}</p>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={th ? "พอยต์คงเหลือ" : "Balance"} value={`${fmt(w.balance_points ?? 0)} pts`} accent="text-gold" />
        <Stat label={th ? "เติมสะสมตลอดชีพ" : "Lifetime topped up"} value={`฿${fmt(w.lifetime_topped_up ?? 0)}`} />
        <Stat label={th ? "จำนวนรอบที่เล่น" : "Game rounds"} value={fmt(s.rounds ?? 0)} />
        <Stat label={th ? "การ์ดในคลัง" : "Cards in vault"} value={fmt(s.vault_items ?? 0)} />
        <Stat label={th ? "ลงเดิมพันรวม" : "Total wagered"} value={`${fmt(s.wagered ?? 0)} pts`} />
        <Stat label={th ? "จ่ายคืนรวม" : "Total paid out"} value={`${fmt(s.paid_out ?? 0)} pts`} />
        <Stat label={th ? "เติมเงินอนุมัติแล้ว" : "Approved top-ups"} value={`฿${fmt(s.topups_thb ?? 0)}`} hint={th ? `${fmt(s.topup_count ?? 0)} รายการ` : `${fmt(s.topup_count ?? 0)} requests`} />
        <Stat label={th ? "ถอนเงินแล้ว" : "Withdrawn"} value={`฿${fmt(s.withdrawals_thb ?? 0)}`} hint={th ? `${fmt(s.withdraw_count ?? 0)} รายการ` : `${fmt(s.withdraw_count ?? 0)} requests`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="font-display text-sm font-bold">{th ? "ข้อมูลส่วนตัว" : "Personal data"}</h2>
          <div className="mt-2">
            <Row label={th ? "ชื่อ-นามสกุล" : "Full name"} value={name} />
            <Row label={th ? "ชื่อเล่น" : "Nickname"} value={String(p.nickname ?? "")} />
            <Row label={th ? "ชื่อที่แสดง" : "Display name"} value={String(p.display_name ?? "")} />
            <Row label={th ? "เบอร์โทร" : "Phone"} value={String(p.phone ?? "")} />
            <Row label={th ? "อายุ" : "Age"} value={p.age == null ? "" : String(p.age)} />
            <Row label={th ? "ยืนยัน 18+" : "18+ confirmed"} value={p.adult_confirmed ? (th ? "ยืนยันแล้ว" : "Yes") : (th ? "ยังไม่ยืนยัน" : "No")} />
            <Row label={th ? "สมัครเมื่อ" : "Joined"} value={when(p.created_at)} />
          </div>
        </Card>

        <Card className="p-4">
          <h2 className="font-display text-sm font-bold">{th ? "ที่อยู่จัดส่ง" : "Shipping addresses"}</h2>
          {(detail.addresses ?? []).length === 0 ? (
            <p className="mt-2 text-xs text-white/35">{th ? "ยังไม่มีที่อยู่บันทึกไว้" : "No saved addresses"}</p>
          ) : (
            <div className="mt-2 space-y-3">
              {(detail.addresses ?? []).map((a, i) => (
                <div key={i} className="rounded-xl border border-white/[0.07] bg-black/20 p-3 text-xs leading-5 text-white/70">
                  <div className="flex items-center gap-2 font-semibold text-white/85">
                    {String(a.recipient ?? "")}
                    {!!a.is_default && <Badge className="border-gold/30 bg-gold/10 text-[9px] text-gold">{th ? "ที่อยู่หลัก" : "default"}</Badge>}
                  </div>
                  <div>{String(a.phone ?? "")}</div>
                  <div>
                    {[a.line1, a.subdistrict, a.district, a.province, a.postcode].filter((x) => x != null && String(x) !== "").map(String).join(" ")}
                  </div>
                  {a.label != null && String(a.label) !== "" && <div className="text-white/40">{String(a.label)}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-4 p-4">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setKind(tab.key); setLimit(STEP); }}
              className={`h-9 w-full whitespace-nowrap rounded-[10px] border px-3 text-xs font-semibold transition ${kind === tab.key ? "border-violet-400/50 bg-violet-500/15 text-white" : "border-white/10 bg-black/25 text-white/50 hover:border-white/25"}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-3 overflow-x-auto">
          <HistoryRows kind={kind} rows={rows} th={th} loading={loadingRows} />
        </div>

        {rows.length >= limit && (
          <button
            type="button"
            disabled={loadingRows}
            onClick={() => { const next = limit + STEP; setLimit(next); void loadRows(kind, next); }}
            className="mt-3 w-full rounded-[10px] border border-white/10 bg-black/25 py-2 text-xs font-semibold text-white/60 transition hover:border-white/25"
          >
            {th ? "โหลดเพิ่ม" : "Load more"}
          </button>
        )}
      </Card>
    </div>
  );
}

function HistoryRows({ kind, rows, th, loading }: { kind: HistoryKind; rows: Jsonb[]; th: boolean; loading: boolean }) {
  if (loading && rows.length === 0) return <p className="py-3 text-xs text-white/35">{th ? "กำลังโหลด…" : "Loading…"}</p>;
  if (rows.length === 0) return <p className="py-3 text-xs text-white/35">{th ? "ไม่มีรายการ" : "No records"}</p>;

  const head = (cells: string[]) => (
    <thead className="border-b border-white/10 text-[10px] uppercase tracking-wide text-white/35">
      <tr>{cells.map((c) => <th key={c} className="px-2 py-1.5 text-left font-medium">{c}</th>)}</tr>
    </thead>
  );

  if (kind === "rounds") {
    return (
      <table className="w-full min-w-[600px] text-left text-xs">
        {head([th ? "เวลา" : "Time", th ? "เกม" : "Game", th ? "เดิมพัน" : "Stake", th ? "จ่ายคืน" : "Paid out", th ? "ผล" : "Result"])}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-white/5">
              <td className="px-2 py-1.5 whitespace-nowrap text-white/50">{when(r.created_at)}</td>
              <td className="px-2 py-1.5 font-mono text-white/70">{String(r.game ?? "")}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(Number(r.stake_value ?? 0))}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(Number(r.payout_value ?? 0))}</td>
              <td className="px-2 py-1.5">
                <Badge className={r.won ? "border-emerald-400/30 bg-emerald-500/10 text-[10px] text-emerald-300" : "border-red-400/30 bg-red-500/10 text-[10px] text-red-300"}>
                  {r.won ? (th ? "ชนะ" : "Won") : (th ? "แพ้" : "Lost")}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  if (kind === "ledger") {
    return (
      <table className="w-full min-w-[640px] text-left text-xs">
        {head([th ? "เวลา" : "Time", th ? "ประเภท" : "Kind", th ? "เปลี่ยน (pts)" : "Change (pts)", th ? "คงเหลือ" : "Balance", th ? "หมายเหตุ" : "Note"])}
        <tbody>
          {rows.map((r, i) => {
            const delta = Number(r.delta_points ?? 0);
            return (
              <tr key={i} className="border-b border-white/5">
                <td className="px-2 py-1.5 whitespace-nowrap text-white/50">{when(r.created_at)}</td>
                <td className="px-2 py-1.5 font-mono text-white/70">{String(r.kind ?? "")}</td>
                <td className={`px-2 py-1.5 font-mono ${delta >= 0 ? "text-emerald-300" : "text-red-300"}`}>{delta >= 0 ? "+" : ""}{fmt(delta)}</td>
                <td className="px-2 py-1.5 font-mono">{fmt(Number(r.balance_after ?? 0))}</td>
                <td className="px-2 py-1.5 text-white/50">{String(r.note ?? "")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  if (kind === "topups") {
    return (
      <table className="w-full min-w-[600px] text-left text-xs">
        {head([th ? "เวลา" : "Time", th ? "อ้างอิง" : "Ref", th ? "บาท" : "THB", th ? "พอยต์" : "Points", th ? "สถานะ" : "Status"])}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-white/5">
              <td className="px-2 py-1.5 whitespace-nowrap text-white/50">{when(r.created_at)}</td>
              <td className="px-2 py-1.5 font-mono text-white/70">{String(r.ref_code ?? "")}</td>
              <td className="px-2 py-1.5 font-mono">฿{fmt(Number(r.amount_thb ?? 0))}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(Number(r.points ?? 0))}</td>
              <td className="px-2 py-1.5"><StatusBadge v={String(r.status ?? "")} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <table className="w-full min-w-[760px] text-left text-xs">
      {head([th ? "เวลา" : "Time", th ? "อ้างอิง" : "Ref", th ? "พอยต์ที่ใช้" : "Points", th ? "บาท" : "THB", th ? "ได้รับ" : "Receive", th ? "บัญชี" : "Account", th ? "สถานะ" : "Status"])}
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-white/5">
            <td className="px-2 py-1.5 whitespace-nowrap text-white/50">{when(r.created_at)}</td>
            <td className="px-2 py-1.5 font-mono text-white/70">{String(r.ref_code ?? "")}</td>
            <td className="px-2 py-1.5 font-mono">{fmt(Number(r.points_spent ?? 0))}</td>
            <td className="px-2 py-1.5 font-mono">฿{fmt(Number(r.amount_thb ?? 0))}</td>
            <td className="px-2 py-1.5 font-mono">฿{fmt(Number(r.receive_thb ?? 0))}</td>
            <td className="px-2 py-1.5 text-white/60">{String(r.bank_name ?? "")} {String(r.account_no ?? "")} {String(r.account_name ?? "")}</td>
            <td className="px-2 py-1.5"><StatusBadge v={String(r.status ?? "")} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StatusBadge({ v }: { v: string }) {
  const good = v === "approved" || v === "paid";
  const bad = v === "rejected" || v === "cancelled";
  return (
    <Badge className={good ? "border-emerald-400/30 bg-emerald-500/10 text-[10px] text-emerald-300" : bad ? "border-red-400/30 bg-red-500/10 text-[10px] text-red-300" : "border-amber-300/30 bg-amber-300/10 text-[10px] text-amber-200"}>
      {v}
    </Badge>
  );
}
