"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Crown, Medal, Trophy } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { Card, Skeleton, Badge, Button } from "@/components/ui";
import { fmt, cn } from "@/lib/utils";

type Row = { rank: number; username: string; cards: number; vault_value: number; secret_count: number; opens: number };

export default function LeaderboardPage() {
  const { lang } = useI18n();
  const { profile } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState<"value" | "cards" | "secret">("value");

  useEffect(() => {
    void supabase.rpc("tcg_leaderboard", { p_limit: 50 }).then(({ data }) => setRows((data as Row[]) ?? []));
  }, []);

  const sorted = [...(rows ?? [])].sort((a, b) =>
    tab === "value" ? b.vault_value - a.vault_value : tab === "cards" ? b.cards - a.cards : b.secret_count - a.secret_count,
  );

  const tabs = [
    { id: "value" as const, th: "มูลค่าคลัง", en: "Vault value" },
    { id: "cards" as const, th: "จำนวนการ์ด", en: "Cards" },
    { id: "secret" as const, th: "Secret / Illustration", en: "Secret hits" },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="text-center">
        <Trophy className="mx-auto h-9 w-9 text-gold" />
        <h1 className="mt-2 font-display text-2xl font-extrabold">{lang === "th" ? "กระดานผู้นำ" : "Leaderboard"}</h1>
        <p className="mt-1 text-sm text-white/45">
          {lang === "th" ? "จัดอันดับนักสะสมจากมูลค่าคลังการ์ดปัจจุบัน" : "Ranked by current vault value."}
        </p>
      </div>

      <div className="mt-5 flex justify-center gap-1.5">
        {tabs.map((x) => (
          <button
            key={x.id}
            onClick={() => setTab(x.id)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
              tab === x.id ? "border-violet/50 bg-violet/15 text-white" : "border-white/10 bg-white/5 text-white/55 hover:text-white",
            )}
          >
            {lang === "th" ? x.th : x.en}
          </button>
        ))}
      </div>

      {rows === null ? (
        <div className="mt-5 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : sorted.length === 0 ? (
        <Card className="mt-6 p-12 text-center text-sm text-white/40">
          {lang === "th" ? "ยังไม่มีข้อมูลจัดอันดับ" : "No rankings yet."}
          <div className="mt-4"><Link href="/packs"><Button variant="gold">{lang === "th" ? "ไปเปิดซอง" : "Open a pack"}</Button></Link></div>
        </Card>
      ) : (
        <div className="mt-5 space-y-2">
          {sorted.map((r, idx) => {
            const me = profile?.username === r.username;
            return (
              <Card key={r.username} className={cn("flex items-center gap-3 p-3.5", me && "border-gold/40 bg-gold/[0.06]")}>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/8 font-display text-sm font-bold">
                  {idx === 0 ? <Crown className="h-4 w-4 text-gold" /> : idx === 1 ? <Medal className="h-4 w-4 text-white/70" /> : idx === 2 ? <Medal className="h-4 w-4 text-amber-700" /> : idx + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                    @{r.username}
                    {me && <Badge className="border-gold/40 bg-gold/15 px-1.5 py-0 text-[9px] text-gold">{lang === "th" ? "คุณ" : "you"}</Badge>}
                  </div>
                  <div className="text-[11px] text-white/40">
                    {r.cards} {lang === "th" ? "ใบ" : "cards"} · {r.opens} {lang === "th" ? "ซองที่เปิด" : "packs opened"} · {r.secret_count} secret+
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-display text-sm font-bold text-gold">{fmt(r.vault_value)}</div>
                  <div className="text-[10px] text-white/30">
                    {tab === "cards" ? `${r.cards} ${lang === "th" ? "ใบ" : "cards"}` : tab === "secret" ? `${r.secret_count} ${lang === "th" ? "ใบ" : "hits"}` : lang === "th" ? "พอยต์" : "pts"}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
