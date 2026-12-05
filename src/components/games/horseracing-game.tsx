"use client";

import { useEffect, useRef, useState } from "react";
import { Flag, Trophy } from "lucide-react";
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

const HORSES = [
  { id: 1, name: "Thunder", thName: "สายฟ้า #1", mult: 2.3, color: "#38bdf8", bg: "bg-sky-500", emoji: "🐎" },
  { id: 2, name: "Emerald", thName: "มรกต #2", mult: 2.8, color: "#34d399", bg: "bg-emerald-500", emoji: "🐴" },
  { id: 3, name: "Golden", thName: "ทองคำ #3", mult: 3.8, color: "#fbbf24", bg: "bg-amber-500", emoji: "🦄" },
  { id: 4, name: "Phantom", thName: "เงาทมิฬ #4", mult: 7.0, color: "#e879f9", bg: "bg-fuchsia-500", emoji: "🏇" },
];

type Dust = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Confetti = { x: number; y: number; vx: number; vy: number; color: string; size: number; life: number };

export function HorseRacingGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("horseracing", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState(1);
  const [racing, setRacing] = useState(false);
  const [winner, setWinner] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const posRef = useRef([0, 0, 0, 0]);
  const dustRef = useRef<Dust[]>([]);
  const confettiRef = useRef<Confetti[]>([]);
  const racingRef = useRef(false);
  const pickRef = useRef(pick);
  const winnerRef = useRef<number | null>(null);

  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let tick = 0;

    const render = () => {
      tick += 1;
      const w = canvas.width;
      const h = canvas.height;

      // Sky & Stadium backdrop
      const sky = ctx.createLinearGradient(0, 0, 0, 72);
      sky.addColorStop(0, "#0b1120");
      sky.addColorStop(1, "#1e293b");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, 72);

      // Stadium lights
      for (let i = 0; i < 6; i++) {
        const lx = 60 + i * 115;
        ctx.fillStyle = "rgba(253, 224, 71, 0.14)";
        ctx.beginPath();
        ctx.arc(lx, 18, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(lx, 18, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // White fence
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(0, 62, w, 6);
      for (let x = 10; x < w; x += 28) {
        ctx.fillRect(x, 54, 4, 16);
      }

      // Grass turf
      const trackTop = 70;
      const laneH = (h - trackTop - 16) / 4;
      for (let i = 0; i < 4; i++) {
        const y = trackTop + i * laneH;
        ctx.fillStyle = i % 2 === 0 ? "#14532d" : "#166534";
        ctx.fillRect(0, y, w, laneH);
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(0, y + laneH);
        ctx.lineTo(w, y + laneH);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Distance markers
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.font = "bold 10px monospace";
      [0.25, 0.5, 0.75].forEach((m, idx) => {
        const mx = 44 + m * (w - 110);
        ctx.fillRect(mx, trackTop, 1, h - trackTop - 16);
        ctx.fillText(`${(idx + 1) * 100}m`, mx - 12, trackTop + 12);
      });

      // Finish line (checkered)
      const finishX = w - 58;
      const sq = 8;
      for (let y = trackTop; y < h - 16; y += sq) {
        for (let c = 0; c < 2; c++) {
          ctx.fillStyle = (Math.floor(y / sq) + c) % 2 === 0 ? "#ffffff" : "#09090b";
          ctx.fillRect(finishX + c * sq, y, sq, sq);
        }
      }

      // Update & draw dust
      dustRef.current = dustRef.current.filter((d) => d.life > 0);
      for (const d of dustRef.current) {
        d.x += d.vx;
        d.y += d.vy;
        d.life -= 0.04;
        ctx.fillStyle = `rgba(255,255,255,${Math.max(0, d.life * 0.45)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 3.5 * d.life + 1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw horses
      HORSES.forEach((horse, i) => {
        const yCenter = trackTop + i * laneH + laneH / 2;
        const pct = posRef.current[i] / 100;
        const hx = 36 + pct * (finishX - 44);
        const bob = racingRef.current ? Math.sin(tick * 0.45 + i * 1.3) * 3.5 : 0;

        if (racingRef.current && tick % 2 === 0) {
          dustRef.current.push({
            x: hx - 16,
            y: yCenter + 10,
            vx: -1.6 - Math.random() * 1.2,
            vy: (Math.random() - 0.5) * 0.8,
            life: 1,
            color: horse.color,
          });
        }

        // Selected highlight
        if (pickRef.current === horse.id) {
          ctx.fillStyle = "rgba(250, 204, 21, 0.16)";
          ctx.fillRect(0, trackTop + i * laneH, w, laneH);
        }

        // Shadow
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.ellipse(hx, yCenter + 14, 16, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        // Glow ring
        ctx.strokeStyle = horse.color;
        ctx.lineWidth = winnerRef.current === horse.id ? 3 : 1.5;
        ctx.beginPath();
        ctx.arc(hx, yCenter + bob, 16, 0, Math.PI * 2);
        ctx.stroke();

        // Horse emoji
        ctx.font = "24px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.save();
        ctx.translate(hx, yCenter + bob);
        ctx.scale(-1, 1);
        ctx.fillText(horse.emoji, 0, 0);
        ctx.restore();

        // Lane badge
        ctx.fillStyle = horse.color;
        ctx.font = "bold 11px monospace";
        ctx.textAlign = "left";
        ctx.fillText(`#${horse.id}`, 8, yCenter + 4);
      });

      // Confetti
      confettiRef.current = confettiRef.current.filter((c) => c.life > 0);
      for (const c of confettiRef.current) {
        c.x += c.vx;
        c.y += c.vy;
        c.vy += 0.12;
        c.life -= 0.015;
        ctx.fillStyle = c.color;
        ctx.globalAlpha = Math.max(0, c.life);
        ctx.fillRect(c.x, c.y, c.size, c.size);
        ctx.globalAlpha = 1;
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
        label: `#${String((r.detail as { pick?: number })?.pick ?? "?")} → #${String((r.detail as { winner?: number })?.winner ?? "?")}`,
        stake: r.stake_value,
        payout: r.payout_points,
        won: r.won,
        at: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));

  async function race() {
    if (racing) return;
    if (!wallet.demo && stake > wallet.balance) {
      setBanner({ won: false, text: th ? "พอยต์ไม่พอ" : "Insufficient points" });
      return;
    }
    setRacing(true);
    racingRef.current = true;
    setBanner(null);
    setWinner(null);
    winnerRef.current = null;
    posRef.current = [0, 0, 0, 0];
    sfx.click();

    let winHorse = 1;
    let won = false;
    let payout = 0;

    if (wallet.demo) {
      winHorse = Math.floor(Math.random() * 4) + 1;
      won = winHorse === pick;
      const mult = HORSES.find((h) => h.id === pick)?.mult ?? 2.3;
      payout = won ? Math.floor(stake * mult) : 0;
    } else {
      const { data, error } = await supabase.rpc("tcg_horseracing_play", {
        p_points: stake,
        p_pick: pick,
        p_idem: newIdem(),
        p_legal_confirmed: true,
      });
      if (error || !data?.ok) {
        setBanner({ won: false, text: arcadeError(error?.message, th) });
        setRacing(false);
        racingRef.current = false;
        return;
      }
      winHorse = Number(data.winner ?? 1);
      won = Boolean(data.won);
      payout = Number(data.payout_points ?? 0);
      wallet.setBalance(Number(data.balance ?? wallet.balance));
      void reloadHistory();
    }

    const start = performance.now();
    const duration = 2600;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const next = [0, 1, 2, 3].map((i) => {
        const isWin = i + 1 === winHorse;
        const base = t * 100;
        const jitter = Math.sin(t * 14 + i * 2.1) * 4;
        return isWin ? Math.min(100, base * 1.02 + jitter * (1 - t)) : Math.min(93, base * (0.82 + (i % 3) * 0.04) + jitter);
      });
      posRef.current = next;
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        posRef.current = [0, 1, 2, 3].map((i) => (i + 1 === winHorse ? 100 : 78 + Math.random() * 14));
        setWinner(winHorse);
        winnerRef.current = winHorse;
        setRacing(false);
        racingRef.current = false;

        if (won) {
          sfx.win();
          for (let k = 0; k < 45; k++) {
            confettiRef.current.push({
              x: 560,
              y: 120,
              vx: (Math.random() - 0.5) * 6,
              vy: -Math.random() * 5 - 1,
              color: ["#fbbf24", "#38bdf8", "#34d399", "#e879f9"][k % 4],
              size: 4 + Math.random() * 4,
              life: 1,
            });
          }
        } else {
          sfx.lose();
        }

        const msg = won
          ? th
            ? `ม้า #${winHorse} เข้าเส้นชัย! ชนะ +${fmt(payout)} พอยต์`
            : `Horse #${winHorse} wins! +${fmt(payout)} pts`
          : th
            ? `ม้า #${winHorse} เข้าเส้นชัยก่อน`
            : `Horse #${winHorse} finished first`;
        setBanner({ won, text: msg });
        if (wallet.demo) {
          setDemoHistory((h) => [
            { id: newIdem(), label: `#${pick} → #${winHorse}`, stake, payout, won, at: new Date().toISOString() },
            ...h.slice(0, 14),
          ]);
        }
      }
    };
    requestAnimationFrame(step);
  }

  return (
    <ArcadeLayout
      title={th ? "แข่งม้า" : "Horse Racing"}
      subtitle={th ? "สนามแข่ง 4 เลน — เลือกม้าคู่ใจแล้วลุ้นเข้าเส้นชัย" : "4-lane turf track — pick your champion"}
      icon={<Trophy className="h-5 w-5 text-amber-400" />}
      demo={wallet.demo}
      balance={<BalanceLine balance={wallet.balance} demo={wallet.demo} th={th} />}
      history={<ArcadeHistory rows={history} th={th} />}
      controls={
        <Card className="space-y-4 p-4">
          <StakeAmountInput value={pointsText} onChange={setPointsText} min={config.min_points} max={config.horseracing_max_stake} balance={wallet.balance} disabled={racing} />
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-white/60">{th ? "เลือกม้าเข้าเส้นชัย" : "Pick horse"}</div>
            <div className="grid grid-cols-2 gap-2">
              {HORSES.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  disabled={racing}
                  onClick={() => setPick(h.id)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                    pick === h.id ? "border-gold bg-gold/15 text-gold shadow-[0_0_16px_rgba(250,204,21,0.2)]" : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10"
                  }`}
                >
                  <span>{h.emoji} {th ? h.thName : h.name}</span>
                  <span className="font-mono text-xs">{h.mult}×</span>
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            disabled={racing}
            onClick={race}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-bold text-black shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            <Flag className="h-4 w-4" />
            {racing ? (th ? "กำลังแข่ง..." : "Racing...") : th ? "ปล่อยม้า!" : "Start Race"}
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
          <canvas ref={canvasRef} width={640} height={300} className="w-full rounded-xl border border-white/10" />
          {winner && (
            <div className="mt-2 flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70">
              <span>{th ? `ผู้ชนะรอบนี้: ม้า #${winner}` : `Winner: Horse #${winner}`}</span>
              <span className="font-mono text-gold">{HORSES.find((h) => h.id === winner)?.mult}×</span>
            </div>
          )}
        </Card>
      }
    />
  );
}
