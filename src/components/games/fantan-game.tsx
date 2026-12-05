"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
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

export function FanTanGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const wallet = useArcadeWallet(profile?.id ?? null);
  const { config } = useGameConfig();
  const { rows: dbHistory, reload: reloadHistory } = useRoundHistory("fantan", profile?.id ?? null);
  const [pointsText, setPointsText] = useState("100");
  const [pick, setPick] = useState<number>(1);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<{ beads: number; rem: number } | null>(null);
  const [banner, setBanner] = useState<{ won: boolean; text: string } | null>(null);
  const [demoHistory, setDemoHistory] = useState<ArcadeHistoryRow[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<{ phase: "idle" | "shake" | "count"; beads: number; rem: number; progress: number }>({
    phase: "idle",
    beads: 24,
    rem: 4,
    progress: 1,
  });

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

      // Felt table
      const grad = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.65);
      grad.addColorStop(0, "#14532d");
      grad.addColorStop(1, "#052e16");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Gold border
      ctx.strokeStyle = "rgba(250, 204, 21, 0.35)";
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);

      const st = animRef.current;

      if (st.phase === "idle" || st.phase === "shake") {
        const shakeX = st.phase === "shake" ? Math.sin(tick * 0.9) * 8 : 0;
        const shakeY = st.phase === "shake" ? Math.cos(tick * 1.1) * 4 : 0;

        // Brass bowl
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath();
        ctx.ellipse(w / 2 + shakeX, h / 2 + 34 + shakeY, 68, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        const bowlGrad = ctx.createLinearGradient(w / 2 - 60, h / 2 - 40, w / 2 + 60, h / 2 + 30);
        bowlGrad.addColorStop(0, "#fde047");
        bowlGrad.addColorStop(0.5, "#ca8a04");
        bowlGrad.addColorStop(1, "#713f12");
        ctx.fillStyle = bowlGrad;
        ctx.beginPath();
        ctx.arc(w / 2 + shakeX, h / 2 + 8 + shakeY, 62, Math.PI, 0);
        ctx.closePath();
        ctx.fill();

        // Knob
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(w / 2 + shakeX, h / 2 - 56 + shakeY, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.font = "bold 13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          st.phase === "shake" ? (th ? "กำลังเขย่าถ้วย..." : "Shaking bowl...") : th ? "วางเดิมพัน 1–4 แล้วกดเปิดถ้วย" : "Pick 1–4 and open the bowl",
          w / 2,
          h - 28
        );
      } else {
        // Counted beads in groups of 4
        const totalGroups = Math.floor((st.beads - st.rem) / 4);
        const cols = 4;
        for (let g = 0; g < totalGroups; g++) {
          const gx = 75 + (g % cols) * 110;
          const gy = 65 + Math.floor(g / cols) * 65;
          for (let b = 0; b < 4; b++) {
            const bx = gx + (b % 2) * 18;
            const by = gy + Math.floor(b / 2) * 18;
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.beginPath();
            ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "rgba(0,0,0,0.25)";
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // Remainder beads highlighted in gold
        const rx = w - 125;
        const ry = h / 2 - 10;
        ctx.fillStyle = "rgba(250, 204, 21, 0.14)";
        ctx.strokeStyle = "#facc15";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(rx - 40, ry - 40, 80, 80, 14);
        ctx.fill();
        ctx.stroke();

        for (let r = 0; r < st.rem; r++) {
          const bx = rx - 14 + (r % 2) * 28;
          const by = ry - 14 + Math.floor(r / 2) * 28;
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(bx, by, 9, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = "#fde047";
        ctx.font = "bold 14px monospace";
        ctx.textAlign = "center";
        ctx.fillText(th ? `เศษ ${st.rem} เม็ด` : `Rem: ${st.rem}`, rx, ry + 58);
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [th]);

  const history: ArcadeHistoryRow[] = wallet.demo
    ? demoHistory
    : dbHistory.map((r) => ({
        id: r.created_at,
        label: `#${String((r.detail as { pick?: number })?.pick ?? "?")} → ${String((r.detail as { remainder?: number })?.remainder ?? "?")}`,
        stake: r.stake_value,
        payout: r.payout_points,
        won: r.won,
        at: r.created_at,
      }));

  const stake = Math.max(config.min_points, Math.floor(Number(pointsText) || 0));

  async function play() {
    if (playing) return;
    if (!wallet.demo && stake > wallet.balance) {
      setBanner({ won: false, text: th ? "พอยต์ไม่พอ" : "Insufficient points" });
      return;
    }
    setPlaying(true);
    setBanner(null);
    setResult(null);
    animRef.current = { phase: "shake", beads: 24, rem: 4, progress: 0 };
    sfx.click();

    let beads = 24;
    let rem = 1;
    let won = false;
    let payout = 0;

    if (wallet.demo) {
      beads = 20 + Math.floor(Math.random() * 28);
      rem = ((beads - 1) % 4) + 1;
      won = rem === pick;
      payout = won ? Math.floor(stake * 3.68) : 0;
    } else {
      const { data, error } = await supabase.rpc("tcg_fantan_play", {
        p_points: stake,
        p_pick: pick,
        p_idem: newIdem(),
        p_legal_confirmed: true,
      });
      if (error || !data?.ok) {
        setBanner({ won: false, text: arcadeError(error?.message, th) });
        setPlaying(false);
        animRef.current.phase = "idle";
        return;
      }
      beads = Number(data.beads ?? 24);
      rem = Number(data.remainder ?? 1);
      won = Boolean(data.won);
      payout = Number(data.payout_points ?? 0);
      wallet.setBalance(Number(data.balance ?? wallet.balance));
      void reloadHistory();
    }

    setTimeout(() => {
      animRef.current = { phase: "count", beads, rem, progress: 1 };
      setResult({ beads, rem });
      setPlaying(false);
      if (won) sfx.win();
      else sfx.lose();
      setBanner({
        won,
        text: won
          ? th
            ? `ออก ${rem} เม็ด! ชนะ +${fmt(payout)} พอยต์`
            : `Remainder ${rem}! Won +${fmt(payout)} pts`
          : th
            ? `ออก ${rem} เม็ด (ทาย ${pick})`
            : `Remainder ${rem} (picked ${pick})`,
      });
      if (wallet.demo) {
        setDemoHistory((h) => [
          { id: newIdem(), label: `#${pick} → ${rem}`, stake, payout, won, at: new Date().toISOString() },
          ...h.slice(0, 14),
        ]);
      }
    }, 900);
  }

  return (
    <ArcadeLayout
      title={th ? "กำถั่ว (Fan Tan)" : "Fan Tan"}
      subtitle={th ? "ทายเศษเม็ดถั่ว 1–4 เม็ดสุดท้าย (จ่าย 3.68×)" : "Pick the final remainder 1–4 (pays 3.68×)"}
      icon={<Sparkles className="h-5 w-5 text-emerald-400" />}
      demo={wallet.demo}
      balance={<BalanceLine balance={wallet.balance} demo={wallet.demo} th={th} />}
      history={<ArcadeHistory rows={history} th={th} />}
      controls={
        <Card className="space-y-4 p-4">
          <StakeAmountInput value={pointsText} onChange={setPointsText} min={config.min_points} max={config.fantan_max_stake} balance={wallet.balance} disabled={playing} />
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-white/60">{th ? "เลือกเลขเศษ (1–4)" : "Pick remainder (1–4)"}</div>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={playing}
                  onClick={() => setPick(n)}
                  className={`rounded-xl border py-3 text-lg font-black transition ${
                    pick === n ? "border-gold bg-gold/15 text-gold shadow-[0_0_16px_rgba(250,204,21,0.2)]" : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            disabled={playing}
            onClick={play}
            className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3 text-sm font-bold text-black shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            {playing ? (th ? "กำลังเปิดถ้วย..." : "Opening...") : th ? "เปิดถ้วยกำถั่ว" : "Open Bowl"}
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
          {result && (
            <div className="mt-2 flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-xs text-white/70">
              <span>{th ? `ถั่วทั้งหมด ${result.beads} เม็ด` : `Total beads: ${result.beads}`}</span>
              <span className="font-mono text-gold">{th ? `เศษ ${result.rem}` : `Remainder ${result.rem}`}</span>
            </div>
          )}
        </Card>
      }
    />
  );
}
