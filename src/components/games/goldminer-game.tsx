"use client";

import { useEffect, useRef, useState } from "react";
import { Pickaxe } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, ResultBanner, arcadeError, newIdem, useArcadeWallet, type ArcadeHistoryRow } from "@/components/arcade-ui";
import { ResultSummary } from "@/components/result-banner";
import { Card } from "@/components/ui";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { useAuth } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useGameConfig, useRoundHistory } from "@/lib/use-game-config";
import { fmt } from "@/lib/utils";

const ORES = [
  { mult: 8, label: "💎 เพชร (8×)", en: "💎 Diamond (8×)", color: "#38bdf8", size: 18 },
  { mult: 3, label: "🪙 ทองคำ (3×)", en: "🪙 Gold (3×)", color: "#facc15", size: 24 },
  { mult: 1.8, label: "🥉 ทองแดง (1.8×)", en: "🥉 Bronze (1.8×)", color: "#fb923c", size: 20 },
  { mult: 1, label: "💰 เหรียญ (1×)", en: "💰 Coin (1×)", color: "#fde047", size: 15 },
  { mult: 0, label: "🪨 ก้อนหิน (0×)", en: "🪨 Rock (0×)", color: "#71717a", size: 22 },
];

export function GoldMinerGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("goldminer", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [mining, setMining] = useState(false);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hookRef = useRef<{ angle: number; dir: number; len: number; state: "swing" | "extend" | "retract"; caughtMult: number | null }>({
    angle: 0,
    dir: 1,
    len: 42,
    state: "swing",
    caughtMult: null,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const nodes = [
      { x: 110, y: 190, mult: 3 },
      { x: 200, y: 230, mult: 0 },
      { x: 290, y: 210, mult: 8 },
      { x: 380, y: 235, mult: 1.8 },
      { x: 470, y: 185, mult: 1 },
      { x: 150, y: 150, mult: 1 },
      { x: 430, y: 145, mult: 0 },
    ];

    let raf = 0;
    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      const hk = hookRef.current;

      // Sky & underground
      ctx.fillStyle = "#1c1917";
      ctx.fillRect(0, 0, w, 64);
      const earth = ctx.createLinearGradient(0, 64, 0, h);
      earth.addColorStop(0, "#451a03");
      earth.addColorStop(1, "#1c0a00");
      ctx.fillStyle = earth;
      ctx.fillRect(0, 64, w, h - 64);

      // Miner platform
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(w / 2 - 26, 36, 52, 28);
      ctx.fillStyle = "#fef08a";
      ctx.font = "20px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("👷", w / 2, 56);

      // Draw ores
      for (const n of nodes) {
        const ore = ORES.find((o) => o.mult === n.mult) ?? ORES[4];
        ctx.fillStyle = ore.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, ore.size * 0.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.4)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Hook physics
      if (hk.state === "swing") {
        hk.angle += 0.025 * hk.dir;
        if (hk.angle > 1.05 || hk.angle < -1.05) hk.dir *= -1;
      } else if (hk.state === "extend") {
        hk.len += 6;
        if (hk.len >= 185) hk.state = "retract";
      } else if (hk.state === "retract") {
        hk.len -= 5;
        if (hk.len <= 42) {
          hk.len = 42;
          hk.state = "swing";
          hk.caughtMult = null;
        }
      }

      const ox = w / 2;
      const oy = 62;
      const hx = ox + Math.sin(hk.angle) * hk.len;
      const hy = oy + Math.cos(hk.angle) * hk.len;

      ctx.strokeStyle = "#d4d4d8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(hx, hy, 6, 0, Math.PI * 2);
      ctx.fill();

      if (hk.caughtMult !== null && hk.state === "retract") {
        const ore = ORES.find((o) => o.mult === hk.caughtMult) ?? ORES[4];
        ctx.fillStyle = ore.color;
        ctx.beginPath();
        ctx.arc(hx, hy + 10, 13, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        label: `${String((r.detail as { multiplier?: number })?.multiplier ?? 0)}×`,
        stake: r.stake_value,
        payout: r.payout_points,
        won: r.won,
        at: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));

  async function mine() {
    if (mining) return;
    if (!wallet.demo && stake > wallet.balance) {
      setBanner({ won: false, text: th ? "พอยต์ไม่พอ" : "Insufficient points" });
      return;
    }
    setMining(true);
    setBanner(null);
    sfx.click();
    hookRef.current.state = "extend";

    let mult = 0;
    let payout = 0;
    let won = false;

    if (wallet.demo) {
      const r = Math.random() * 10000;
      mult = r <= 100 ? 8 : r <= 500 ? 3 : r <= 1900 ? 1.8 : r <= 5400 ? 1 : 0;
      payout = Math.floor(stake * mult);
      won = payout > 0;
    } else {
      const { data, error } = await supabase.rpc("tcg_goldminer_play", {
        p_points: stake,
        p_idem: newIdem(),
        p_legal_confirmed: true,
      });
      if (error || !data?.ok) {
        setBanner({ won: false, text: arcadeError(error?.message, th) });
        setMining(false);
        hookRef.current.state = "swing";
        return;
      }
      mult = Number(data.multiplier ?? 0);
      payout = Number(data.payout_points ?? 0);
      won = Boolean(data.won);
      wallet.setBalance(Number(data.balance ?? wallet.balance));
      void reloadHistory();
    }

    hookRef.current.caughtMult = mult;
    setTimeout(() => {
      setMining(false);
      if (won) sfx.win();
      else sfx.lose();
      const ore = ORES.find((o) => o.mult === mult) ?? ORES[4];
      setBanner({
        won,
        text: won
          ? th
            ? `ขุดได้ ${ore.label}! +${fmt(payout)} พอยต์`
            : `Mined ${ore.en}! +${fmt(payout)} pts`
          : th
            ? `ขุดได้แค่ก้อนหิน (0×)`
            : `Only a rock (0×)`,
      });
      if (wallet.demo) {
        setDemoHistory((h) => [
          { id: newIdem(), label: `${mult}×`, stake, payout, won, at: new Date().toISOString() },
          ...h.slice(0, 14),
        ]);
      }
    }, 950);
  }

  return (
    <ArcadeLayout
      title={th ? "นักขุดทอง" : "Gold Miner"}
      subtitle={th ? "ปล่อยตะขอขุดแร่ใต้ดิน ลุ้นเพชร 8×" : "Drop the hook to mine gems up to 8×"}
      icon={<Pickaxe className="h-5 w-5 text-amber-400" />}
      demo={wallet.demo}
      balance={<BalanceLine balance={wallet.balance} demo={wallet.demo} th={th} />}
      history={<ArcadeHistory rows={history} th={th} />}
      controls={
        <Card className="space-y-4 p-4">
          <StakeAmountInput value={pointsText} onChange={setPointsText} min={config.min_points} max={config.goldminer_max_stake} balance={wallet.balance} disabled={mining} />
          <button
            type="button"
            disabled={mining}
            onClick={mine}
            className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 py-3 text-sm font-bold text-black shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            {mining ? (th ? "กำลังดึงตะขอ..." : "Reeling...") : th ? "ปล่อยตะขอขุด!" : "Drop Hook!"}
          </button>
          {banner && (
            <ResultBanner won={banner.won}>
              <ResultSummary won={banner.won} title={banner.text} />
            </ResultBanner>
          )}
        </Card>
      }
      stage={
        <Card className="overflow-hidden border-white/10 bg-black/50 p-3">
          <canvas ref={canvasRef} width={580} height={280} className="w-full rounded-xl border border-white/10" />
        </Card>
      }
    />
  );
}
