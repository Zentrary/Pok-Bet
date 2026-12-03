"use client";

import Link from "next/link";
import { useId, useEffect, useRef, useState, type CSSProperties } from "react";
import { Crosshair, Sparkles, Waves } from "lucide-react";
import { ArcadeHistory, ArcadeLayout, BalanceLine, MobilePlayBar, ResultBanner, arcadeError, useArcadeWallet } from "@/components/arcade-ui";
import { useAuth, useToast } from "@/components/providers";
import { StakeAmountInput } from "@/components/stake-amount-input";
import { Button, Card } from "@/components/ui";
import {
  FISH_BY_ID,
  FISH_SPECIES,
  expectedReturn,
  fishName,
  fishRarityLabel,
  pickFishSpecies,
  resolveFishShot,
  type FishRarity,
  type FishSpecies,
} from "@/lib/fishing";
import { useDemoWallet, usePlayMode } from "@/lib/demo";
import { useI18n } from "@/lib/i18n";
import { sfx } from "@/lib/sound";
import { supabase } from "@/lib/supabase";
import { useCasinoConfig } from "@/lib/use-casino-config";
import { useRoundHistory, type RoundRow } from "@/lib/use-game-config";
import { cn, fmt, uid } from "@/lib/utils";

type AquariumFish = {
  key: number;
  speciesId: string;
  x: number;
  y: number;
  baseY: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  amp: number;
  caught?: boolean;
};

type Shot = {
  key: number;
  x: number;
  y: number;
  speciesId: string;
  resolved: boolean;
  hit?: boolean;
  payout?: number;
  multiplier?: number;
};

type PendingShot = { idem: string; speciesId: string; stake: number };

type SessionStats = { shots: number; hits: number; wagered: number; returned: number };

const W = 960;
const H = 540;
const POPULATION = 12;
const RARITY_COLOR: Record<FishRarity, string> = {
  common: "#a7b0c0",
  uncommon: "#34d399",
  rare: "#60a5fa",
  epic: "#c084fc",
  legendary: "#fbbf24",
};

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function makeFish(key: number, speciesId?: string, x?: number): AquariumFish {
  const species = speciesId ? FISH_BY_ID[speciesId] : pickFishSpecies();
  const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
  const baseY = 65 + Math.random() * 320;
  return {
    key,
    speciesId: species.id,
    x: x ?? (dir === 1 ? -120 : W + 120),
    y: baseY,
    baseY,
    dir,
    speed: species.speed * (0.85 + Math.random() * 0.3),
    phase: Math.random() * Math.PI * 2,
    amp: 5 + Math.random() * 13,
  };
}

function initialFish(): AquariumFish[] {
  // One of every species on first paint, then the weighted cosmetic spawner.
  const order = ["sardine", "clown", "puffer", "turtle", "ray", "shark", "whale", "dragon", "sardine", "clown", "puffer", "turtle"];
  return order.map((id, index) => {
    const species = FISH_BY_ID[id];
    const dir: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const baseY = 70 + ((index * 61) % 300);
    return {
      key: index + 1,
      speciesId: id,
      x: 90 + ((index * 157) % 780),
      y: baseY,
      baseY,
      dir,
      speed: species.speed * (0.9 + (index % 4) * 0.06),
      phase: index * 0.83,
      amp: 6 + (index % 4) * 3,
    };
  });
}

function advanceFish(fish: AquariumFish[], dt: number, now: number, reduced: boolean) {
  const next: AquariumFish[] = [];
  for (const item of fish) {
    if (item.caught) continue;
    const x = reduced ? item.x : item.x + item.dir * item.speed * dt * 0.82;
    if (x < -240 || x > W + 240) continue;
    const y = reduced ? item.baseY : item.baseY + Math.sin(now / 1100 + item.phase) * item.amp;
    next.push({ ...item, x, y });
  }
  return next;
}

function FishArt({ species }: { species: FishSpecies }) {
  const rawId = useId();
  const gid = `fg${rawId.replace(/:/g, "")}`;
  const body = `url(#${gid})`;
  const common = {
    stroke: "rgba(0,0,0,0.22)",
    strokeWidth: 1.2,
    strokeLinejoin: "round" as const,
  };

  return (
    <svg viewBox="0 0 120 70" className="h-full w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={species.color} />
          <stop offset="100%" stopColor={species.accent} />
        </linearGradient>
      </defs>
      {species.id === "ray" ? (
        <>
          <path d="M18 36 Q48 2 108 27 L114 35 L103 43 Q51 70 18 38 Z" fill={body} {...common} />
          <path d="M20 37 Q2 42 0 60" fill="none" stroke={species.accent} strokeWidth="3" strokeLinecap="round" />
          <path d="M44 20 Q58 35 45 51" fill="none" stroke="#ffffff55" strokeWidth="2" />
          <circle cx="91" cy="29" r="3.2" fill="#081018" />
          <circle cx="92" cy="28" r="1" fill="white" />
        </>
      ) : species.id === "turtle" ? (
        <>
          <ellipse cx="30" cy="20" rx="16" ry="8" fill={body} transform="rotate(-28 30 20)" {...common} />
          <ellipse cx="31" cy="51" rx="16" ry="8" fill={body} transform="rotate(28 31 51)" {...common} />
          <ellipse cx="84" cy="18" rx="15" ry="7" fill={body} transform="rotate(26 84 18)" {...common} />
          <ellipse cx="84" cy="53" rx="15" ry="7" fill={body} transform="rotate(-26 84 53)" {...common} />
          <ellipse cx="59" cy="35" rx="40" ry="27" fill={body} {...common} />
          <ellipse cx="59" cy="35" rx="31" ry="20" fill="none" stroke="#bbf7d088" strokeWidth="2" strokeDasharray="5 4" />
          <circle cx="103" cy="35" r="12" fill={body} {...common} />
          <circle cx="107" cy="31" r="2.8" fill="#081018" />
          <path d="M18 35 L4 23 Q8 36 4 49 Z" fill={body} {...common} />
        </>
      ) : (
        <>
          <path d={species.id === "puffer" ? "M25 35 L5 19 Q10 35 5 52 Z" : "M25 35 L3 10 Q10 35 3 61 Z"} fill={body} {...common} />
          <ellipse
            cx={species.id === "shark" || species.id === "whale" || species.id === "dragon" ? 62 : 60}
            cy="35"
            rx={species.id === "puffer" ? 34 : species.id === "sardine" ? 47 : species.id === "shark" || species.id === "dragon" ? 48 : 42}
            ry={species.id === "puffer" ? 29 : species.id === "sardine" ? 16 : species.id === "whale" ? 27 : 24}
            fill={body}
            {...common}
          />
          {species.id === "shark" && (
            <>
              <path d="M50 13 L65 0 L74 15 Z" fill={body} {...common} />
              <path d="M52 55 L67 68 L76 53 Z" fill={body} {...common} />
              <path d="M76 44 L85 49 L92 43 L98 49 L105 43" fill="none" stroke="white" strokeWidth="2" />
            </>
          )}
          {species.id === "clown" && (
            <>
              <path d="M42 13 Q34 35 42 57" fill="none" stroke="#fff7ed" strokeWidth="7" />
              <path d="M70 12 Q62 35 70 58" fill="none" stroke="#fff7ed" strokeWidth="6" />
            </>
          )}
          {species.id === "puffer" && (
            <>
              {Array.from({ length: 10 }, (_, i) => {
                const angle = (i / 10) * Math.PI * 2;
                const x1 = 60 + Math.cos(angle) * 31;
                const y1 = 35 + Math.sin(angle) * 27;
                const x2 = 60 + Math.cos(angle) * 40;
                const y2 = 35 + Math.sin(angle) * 36;
                return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={species.accent} strokeWidth="2.5" strokeLinecap="round" />;
              })}
              <circle cx="49" cy="28" r="3" fill="#713f1266" />
              <circle cx="70" cy="45" r="3.5" fill="#713f1266" />
            </>
          )}
          {species.id === "whale" && (
            <>
              <path d="M49 14 Q44 2 54 0 Q61 8 59 15" fill="none" stroke="#bae6fd" strokeWidth="3" strokeLinecap="round" />
              <path d="M52 56 L66 68 L76 54 Z" fill={body} {...common} />
              <path d="M36 44 Q62 58 90 44" fill="none" stroke="#fff3bf88" strokeWidth="2" />
            </>
          )}
          {species.id === "dragon" && (
            <>
              <path d="M75 13 L81 0 L88 14 M51 13 L60 1 L67 15" fill={body} {...common} />
              <path d="M44 52 Q58 69 76 53 M31 45 Q45 62 55 49" fill="none" stroke={species.accent} strokeWidth="5" strokeLinecap="round" />
              <path d="M96 39 Q111 43 114 54 M95 44 Q108 38 115 29" fill="none" stroke="#fb7185" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M44 18 L53 8 L59 20 L71 8 L78 19" fill={species.accent} opacity="0.85" />
            </>
          )}
          {species.id === "sardine" && <path d="M29 31 Q61 25 97 31" fill="none" stroke="#e0f2fe" strokeWidth="3" opacity="0.8" />}
          <path d={species.id === "whale" ? "M54 56 L61 66 L73 55 Z" : "M51 55 L61 66 L73 53 Z"} fill={body} opacity="0.85" />
          <circle cx={species.id === "shark" || species.id === "dragon" ? 94 : 89} cy={species.id === "sardine" ? 29 : 27} r={species.id === "whale" ? 3.8 : 3.2} fill="#071019" />
          <circle cx={species.id === "shark" || species.id === "dragon" ? 95 : 90} cy={species.id === "sardine" ? 28 : 26} r="1.1" fill="white" />
          {species.id !== "shark" && species.id !== "dragon" && (
            <path d={`M${species.id === "puffer" ? 91 : 96} 41 Q101 45 106 40`} fill="none" stroke="#082f4988" strokeWidth="1.8" strokeLinecap="round" />
          )}
        </>
      )}
    </svg>
  );
}

function AquariumFishButton({
  fish,
  species,
  th,
  disabled,
  onFire,
}: {
  fish: AquariumFish;
  species: FishSpecies;
  th: boolean;
  disabled: boolean;
  onFire: (fish: AquariumFish) => void;
}) {
  const catchPct = species.chanceBp / 100;
  return (
    <button
      type="button"
      data-fish={species.id}
      aria-label={`${fishName(species, th)} · ${species.multiplier}× · ${th ? "โอกาสจับ" : "catch"} ${catchPct}%`}
      disabled={disabled}
      onClick={() => onFire(fish)}
      className={cn(
        "group absolute cursor-crosshair rounded-full outline-none transition-[filter,opacity] duration-200",
        "hover:brightness-125 focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-default disabled:brightness-75",
        fish.caught && "pointer-events-none opacity-0",
      )}
      style={{
        left: `${(fish.x / W) * 100}%`,
        top: `${(fish.y / H) * 100}%`,
        width: `${(species.size / W) * 100}%`,
        transform: `translate(-50%, -50%) scaleX(${fish.dir})`,
      }}
    >
      <span className="block aspect-[120/70] w-full drop-shadow-[0_8px_10px_rgba(0,0,0,0.45)]">
        <FishArt species={species} />
      </span>
      <span
        className="pointer-events-none absolute left-1/2 top-[-1.15rem] whitespace-nowrap rounded-full border bg-[#04121ddd] px-1.5 py-0.5 font-mono text-[8px] font-black leading-none opacity-80 shadow-sm transition group-hover:opacity-100"
        style={{ borderColor: `${RARITY_COLOR[species.rarity]}66`, color: RARITY_COLOR[species.rarity], transform: `translateX(-50%) scaleX(${fish.dir})` }}
      >
        {species.multiplier}× · {catchPct}%
      </span>
    </button>
  );
}

export function FishingGame() {
  const { lang } = useI18n();
  const th = lang === "th";
  const { profile } = useAuth();
  const { push } = useToast();
  const { config, loading: configLoading } = useCasinoConfig();
  const { demo } = usePlayMode();
  const demoWallet = useDemoWallet();
  const { wallet, setWallet } = useArcadeWallet(profile?.id ?? null);
  const { rows: realHistory, reload: reloadHistory } = useRoundHistory("fish", profile?.id ?? null);

  const [fishes, setFishes] = useState<AquariumFish[]>([]);
  const [pointsText, setPointsText] = useState("10");
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [aim, setAim] = useState({ x: W / 2, y: 180 });
  const [banner, setBanner] = useState<{ won: boolean; text: string; sub?: string } | null>(null);
  const [demoRounds, setDemoRounds] = useState<RoundRow[]>([]);
  const [session, setSession] = useState<SessionStats>({ shots: 0, hits: 0, wagered: 0, returned: 0 });
  const [reduced, setReduced] = useState(false);
  const [retryPending, setRetryPending] = useState(false);

  const fishesRef = useRef<AquariumFish[]>([]);
  const keyRef = useRef(100);
  const firingRef = useRef(false);
  const pendingRef = useRef<PendingShot | null>(null);
  const cleanupRef = useRef<number[]>([]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    queueMicrotask(apply);
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    fishesRef.current = initialFish();
    keyRef.current = fishesRef.current.length + 1;
    queueMicrotask(() => setFishes(fishesRef.current));
    let raf = 0;
    let last = performance.now();
    let painted = 0;
    let nextSpawn = last + 700;
    const frame = (now: number) => {
      const dt = Math.min(0.06, (now - last) / 1000);
      last = now;
      if (now - painted >= 33) {
        painted = now;
        let next = advanceFish(fishesRef.current, dt, now, reduced);
        if (next.length < POPULATION && now >= nextSpawn) {
          next = [...next, makeFish(keyRef.current++)];
          nextSpawn = now + 450 + Math.random() * 700;
        }
        fishesRef.current = next;
        setFishes(next);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

  useEffect(() => {
    const timers = cleanupRef.current;
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    pendingRef.current = null;
    queueMicrotask(() => setRetryPending(false));
  }, [demo]);

  const stake = Math.max(0, Math.floor(Number(pointsText) || 0));
  const balance = demo ? demoWallet.balance : wallet;
  const minStake = config.fish_min_stake;
  const maxStake = config.fish_max_stake;
  const speciesFor = (id: string): FishSpecies => {
    const base = FISH_BY_ID[id] ?? FISH_SPECIES[0];
    const tuned = config.fish_species[id];
    return tuned ? { ...base, multiplier: tuned.multiplier, chanceBp: tuned.chance_bp } : base;
  };
  const effectiveSpecies = FISH_SPECIES.map((fish) => speciesFor(fish.id));
  const rtpValues = effectiveSpecies.map((fish) => expectedReturn(fish) * 100);
  const rtpMin = Math.min(...rtpValues);
  const rtpMax = Math.max(...rtpValues);
  const rtpLabel = rtpMin === rtpMax ? `${rtpMin.toFixed(1)}%` : `${rtpMin.toFixed(1)}–${rtpMax.toFixed(1)}%`;
  const validStake = stake >= minStake && stake <= maxStake && stake <= (balance ?? Number.MAX_SAFE_INTEGER);
  const canPlay = config.fish_enabled && !configLoading && !busy && validStake && (demo || Boolean(profile));

  const history = demo ? demoRounds : realHistory;
  const netSession = session.returned - session.wagered;

  const recordDemo = (species: FishSpecies, shotStake: number, payout: number, hit: boolean) => {
    setDemoRounds((rows) =>
      [
        {
          created_at: new Date().toISOString(),
          won: hit,
          stake_value: shotStake,
          payout_value: payout,
          detail: { species: species.id, hit, multiplier: hit ? species.multiplier : 0 },
        } as RoundRow,
        ...rows,
      ].slice(0, 8),
    );
  };

  const finishShot = (species: FishSpecies, shotStake: number, hit: boolean, payout: number, targetKey: number, serverBalance?: number) => {
    pendingRef.current = null;
    setRetryPending(false);
    setShot((current) =>
      current ? { ...current, resolved: true, hit, payout, multiplier: hit ? species.multiplier : 0 } : current,
    );
    if (hit) {
      sfx.catch();
      fishesRef.current = fishesRef.current.map((fish) =>
        fish.key === targetKey ? { ...fish, caught: true } : fish,
      );
      setFishes(fishesRef.current);
      sfx.win(species.multiplier >= 25);
    } else {
      sfx.splash();
      sfx.lose();
    }
    const net = payout - shotStake;
    setBanner({
      won: hit,
      text: hit ? `${fishName(species, th)} · ${species.multiplier}×` : th ? "พลาดเป้า" : "Missed",
      sub: `${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))} ${th ? "พอยต์" : "points"}`,
    });
    setSession((current) => ({
      shots: current.shots + 1,
      hits: current.hits + (hit ? 1 : 0),
      wagered: current.wagered + shotStake,
      returned: current.returned + payout,
    }));
    if (demo) {
      if (payout > 0) demoWallet.gain(payout);
      recordDemo(species, shotStake, payout, hit);
    } else {
      if (typeof serverBalance === "number" && Number.isFinite(serverBalance)) setWallet(serverBalance);
      void reloadHistory();
    }
    const id = window.setTimeout(() => {
      setShot(null);
      setBusy(false);
      firingRef.current = false;
    }, hit ? 1100 : 850);
    cleanupRef.current.push(id);
  };

  const fire = async (target: AquariumFish) => {
    if (firingRef.current || !canPlay) return;
    const pending = pendingRef.current;
    const species = speciesFor(pending ? pending.speciesId : target.speciesId);
    const shotStake = pending?.stake ?? stake;
    const idem = pending?.idem ?? uid();
    if (!pending) pendingRef.current = { idem, speciesId: species.id, stake: shotStake };

    firingRef.current = true;
    setBusy(true);
    setBanner(null);
    setAim({ x: target.x, y: target.y });
    setShot({ key: Date.now(), x: target.x, y: target.y, speciesId: species.id, resolved: false });
    sfx.shot();

    if (demo) {
      const result = resolveFishShot(species, shotStake);
      demoWallet.spend(shotStake);
      await wait(reduced ? 0 : 500);
      finishShot(species, shotStake, result.hit, result.payout, target.key);
      return;
    }

    const started = Date.now();
    let response = await supabase.rpc("tcg_fish_play", {
      p_species: species.id,
      p_stake: shotStake,
      p_idem: idem,
      p_legal_confirmed: true,
    });
    // A retry carries the same idempotency key: if the first call committed but
    // its response was lost, the server returns the original shot, never a second debit.
    if (response.error) {
      await wait(350);
      response = await supabase.rpc("tcg_fish_play", {
        p_species: species.id,
        p_stake: shotStake,
        p_idem: idem,
        p_legal_confirmed: true,
      });
    }
    const elapsed = Date.now() - started;
    if (!reduced && elapsed < 500) await wait(500 - elapsed);

    if (response.error) {
      const message = response.error.message ?? "";
      const known =
        /INSUFFICIENT|POINTS_BELOW|STAKE_ABOVE|GAME_DISABLED|DAILY_LIMIT|AGE_|ACCOUNT_|AUTH_|INVALID_|LEGAL_|IDEMPOTENCY_/.test(message);
      if (known) {
        pendingRef.current = null;
        setRetryPending(false);
      } else {
        setRetryPending(true);
      }
      setShot(null);
      setBusy(false);
      firingRef.current = false;
      push(
        known
          ? arcadeError(response.error, th)
          : th
            ? "การเชื่อมต่อขาดหาย แตะปลาเพื่อยืนยันนัดเดิมอีกครั้ง"
            : "Connection interrupted — tap a fish to confirm the same shot.",
        "error",
      );
      sfx.error();
      return;
    }

    const data = response.data as {
      hit?: boolean;
      payout_points?: number;
      balance?: number;
      species?: string;
      multiplier?: number;
    };
    finishShot(species, shotStake, Boolean(data.hit), Number(data.payout_points ?? 0), target.key, Number(data.balance));
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (firingRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setAim({
      x: ((event.clientX - rect.left) / rect.width) * W,
      y: ((event.clientY - rect.top) / rect.height) * H,
    });
  };

  const cannonAngle = (Math.atan2(aim.y - 500, aim.x - W / 2) * 180) / Math.PI + 90;
  const shotSpecies = shot ? FISH_BY_ID[shot.speciesId] : null;
  const canShoot = canPlay && !busy;
  const fireNearest = () => {
    if (!canShoot) return;
    const candidates = fishesRef.current.filter((fish) => !fish.caught);
    const target = candidates.reduce<AquariumFish | null>((closest, fish) => {
      if (!closest) return fish;
      const currentDistance = (fish.x - aim.x) ** 2 + (fish.y - aim.y) ** 2;
      const closestDistance = (closest.x - aim.x) ** 2 + (closest.y - aim.y) ** 2;
      return currentDistance < closestDistance ? fish : closest;
    }, null);
    if (target) void fire(target);
  };

  return (
    <ArcadeLayout
      title={th ? "ยิงปลา" : "Fish Hunter"}
      sub={
        th
          ? "แตะปลาเพื่อเลือกเป้า · ผลจับสุ่มตามเปอร์เซ็นต์ของปลา ไม่ใช่ข้อผิดพลาดจากการแตะ"
          : "Tap a fish to choose a target · catches are random at the fish’s shown odds, not pointer errors"
      }
      stage={
        <div
          className="relative h-[430px] w-full overflow-hidden sm:h-[520px] lg:h-[570px]"
          onPointerMove={onPointerMove}
          style={{
            background:
              "linear-gradient(180deg, rgba(3,32,56,0.28) 0%, rgba(2,20,39,0.55) 55%, rgba(1,8,20,0.9) 100%), url('/games/fishing-reef.jpg') center/cover no-repeat, linear-gradient(180deg,#075985,#082f49 60%,#020617)",
          }}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_-10%,rgba(125,211,252,0.3),transparent_58%)]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#d6b25e22] to-transparent" />
          <div className="pointer-events-none absolute inset-0 opacity-50">
            {Array.from({ length: 14 }, (_, i) => (
              <span
                key={i}
                className="fish-bubble absolute rounded-full border border-cyan-100/30 bg-cyan-100/10"
                style={{
                  left: `${(i * 71) % 100}%`,
                  bottom: `${(i * 37) % 70}%`,
                  width: `${4 + (i % 4) * 3}px`,
                  height: `${4 + (i % 4) * 3}px`,
                  animationDelay: `${(i % 7) * 0.7}s`,
                  animationDuration: `${6 + (i % 5)}s`,
                }}
              />
            ))}
          </div>

          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full border border-cyan-100/15 bg-[#02142699] px-3 py-1.5 text-[10px] font-semibold text-cyan-50/70 backdrop-blur-sm sm:left-4 sm:top-4">
            <Crosshair className="h-3.5 w-3.5 text-cyan-300" />
            {th ? "แตะปลาเพื่อยิง" : "Tap a fish to fire"}
            <span className="text-white/25">·</span>
            <span className="font-mono text-cyan-200">{fmt(stake)}</span>
            <span>{th ? "พอยต์/นัด" : "per shot"}</span>
          </div>

          <ResultBanner won={banner ? banner.won : null} text={banner?.text ?? ""} sub={banner?.sub} />

          {fishes.map((fish) => (
            <AquariumFishButton
              key={fish.key}
              fish={fish}
              species={speciesFor(fish.speciesId)}
              th={th}
              disabled={!canShoot}
              onFire={fire}
            />
          ))}

          {shot && (
            <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
              <line
                key={`line-${shot.key}`}
                x1={W / 2}
                y1={493}
                x2={shot.x}
                y2={shot.y}
                stroke={shot.resolved ? (shot.hit ? "#fde68a" : "#94a3b8") : "#a5f3fc"}
                strokeWidth="3"
                strokeLinecap="round"
                className="fish-shot-line"
              />
              <circle
                key={`net-${shot.key}`}
                cx={shot.x}
                cy={shot.y}
                r="38"
                fill="none"
                stroke={shot.resolved ? (shot.hit ? "#fbbf24" : "#94a3b8") : "#cffafe"}
                strokeWidth="3"
                strokeDasharray="6 5"
                className={shot.resolved ? "fish-net-open" : "fish-net"}
              />
            </svg>
          )}

          {shot?.resolved && (
            <div
              className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 text-center"
              style={{ left: `${(shot.x / W) * 100}%`, top: `${(shot.y / H) * 100}%` }}
            >
              {shot.hit && (
                <div className="relative">
                  {Array.from({ length: 10 }, (_, i) => {
                    const angle = (i / 10) * Math.PI * 2;
                    return (
                      <span
                        key={i}
                        className="spark absolute left-1/2 top-1/2 h-2.5 w-2.5"
                        style={{ "--dx": `${Math.cos(angle) * 70}px`, "--dy": `${Math.sin(angle) * 70}px` } as CSSProperties}
                      />
                    );
                  })}
                </div>
              )}
              <div
                className={cn(
                  "fish-result-pop whitespace-nowrap font-display text-lg font-black drop-shadow-[0_3px_8px_#000] sm:text-2xl",
                  shot.hit ? "text-amber-200" : "text-slate-200",
                )}
              >
                {shot.hit ? `+${fmt(shot.payout ?? 0)}` : `${th ? "พลาด" : "MISS"} · ${shotSpecies ? shotSpecies.chanceBp / 100 : ""}%`}
              </div>
              {shot.hit && shotSpecies && (
                <div className="mt-0.5 text-[10px] font-bold text-white drop-shadow-[0_2px_4px_#000]">
                  {fishName(shotSpecies, th)} · {shot.multiplier}×
                </div>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute bottom-2 left-1/2 z-10 h-[76px] w-[76px] -translate-x-1/2">
            <div
              className="absolute inset-0 origin-[50%_78%] transition-transform duration-100"
              style={{ transform: `rotate(${cannonAngle}deg)` }}
            >
              <svg viewBox="0 0 80 80" className="h-full w-full drop-shadow-[0_5px_8px_rgba(0,0,0,0.6)]" aria-hidden>
                <defs>
                  <linearGradient id="cannon-metal" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="50%" stopColor="#94a3b8" />
                    <stop offset="100%" stopColor="#1e293b" />
                  </linearGradient>
                </defs>
                <path d="M32 50 L34 13 Q40 3 46 13 L48 50 Z" fill="url(#cannon-metal)" stroke="#0f172a" strokeWidth="2" />
                <ellipse cx="40" cy="13" rx="7" ry="4" fill="#0f172a" stroke="#67e8f9" strokeWidth="1.5" />
                <circle cx="40" cy="55" r="18" fill="url(#cannon-metal)" stroke="#0f172a" strokeWidth="2" />
                <circle cx="40" cy="55" r="7" fill="#0e7490" stroke="#a5f3fc" strokeWidth="1.5" />
              </svg>
            </div>
          </div>

          {!config.fish_enabled && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 text-sm font-bold text-white">
              {th ? "เกมปิดชั่วคราว" : "Game temporarily closed"}
            </div>
          )}
        </div>
      }
      panel={
        <>
          <Card className="flex flex-col gap-3 p-4">
            <BalanceLine balance={balance} demo={demo} th={th} />
            <StakeAmountInput
              value={pointsText}
              onChange={setPointsText}
              disabled={busy}
              th={th}
              accent="#22d3ee"
              min={minStake}
              max={Math.min(maxStake, balance ?? maxStake)}
              presets={[1, 5, 10, 25, 50, 100]}
              label={th ? "ค่ากระสุนต่อนัด" : "Cost per shot"}
            />
            <div className="rounded-xl border border-cyan-200/10 bg-cyan-400/[0.05] p-3 text-[11px] leading-relaxed text-cyan-50/55">
              <div className="flex items-center gap-1.5 font-semibold text-cyan-100/80">
                <Crosshair className="h-3.5 w-3.5" />
                {th ? "วิธีเล่น" : "How to play"}
              </div>
              <p className="mt-1">
                {th
                  ? "เลือกค่ากระสุน แล้วยิงปลาที่ต้องการ หากจับได้รับเดิมพัน × ตัวคูณ หากพลาดเสียค่านัด ยิ่งตัวคูณสูงยิ่งจับยาก"
                  : "Choose a shot cost and tap a fish. A catch returns stake × multiplier; a miss loses the shot. Higher multipliers are harder to catch."}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">
                <span>{th ? "ปลาและอัตราจ่าย" : "Fish paytable"}</span>
                <span className="font-mono text-[9px] text-white/30">RTP {rtpLabel}</span>
              </div>
              <div className="space-y-0.5">
                {effectiveSpecies.map((fish) => (
                  <div key={fish.id} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[10px]">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: RARITY_COLOR[fish.rarity], boxShadow: `0 0 8px ${RARITY_COLOR[fish.rarity]}88` }} />
                    <span className="min-w-0 flex-1 truncate text-white/70">{fishName(fish, th)}</span>
                    <span className="hidden text-[9px] text-white/30 sm:inline">{fishRarityLabel(fish.rarity, th)}</span>
                    <span className="w-10 text-right font-mono text-white/45">{fish.chanceBp / 100}%</span>
                    <span className="w-9 text-right font-mono font-black" style={{ color: RARITY_COLOR[fish.rarity] }}>{fish.multiplier}×</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-2.5 text-center">
              <div>
                <div className="font-mono text-sm font-black text-white">{session.shots}</div>
                <div className="text-[9px] uppercase tracking-wide text-white/35">{th ? "นัด" : "Shots"}</div>
              </div>
              <div>
                <div className="font-mono text-sm font-black text-cyan-200">{session.hits}</div>
                <div className="text-[9px] uppercase tracking-wide text-white/35">{th ? "จับได้" : "Catches"}</div>
              </div>
              <div>
                <div className={cn("font-mono text-sm font-black", netSession >= 0 ? "text-emerald-300" : "text-red-300")}>
                  {netSession >= 0 ? "+" : "−"}{fmt(Math.abs(netSession))}
                </div>
                <div className="text-[9px] uppercase tracking-wide text-white/35">{th ? "สุทธิรอบนี้" : "Session net"}</div>
              </div>
            </div>

            {retryPending && !busy && (
              <p className="text-center text-[11px] text-amber-300/85">
                {th ? "แตะปลาเพื่อยืนยันนัดเดิม ไม่มีการหักพอยต์ซ้ำ" : "Tap a fish to confirm the same shot — no double debit."}
              </p>
            )}
            {!demo && !profile && (
              <p className="text-center text-xs text-white/45">
                <Link href="/login" className="font-semibold text-gold hover:underline">
                  {th ? "เข้าสู่ระบบ" : "Sign in"}
                </Link>{" "}
                {th ? "เพื่อเล่นด้วยพอยต์จริง" : "to play with real points"}
              </p>
            )}
            {demo && (
              <Button variant="ghost" size="sm" onClick={() => demoWallet.refill()}>
                <Sparkles className="h-3.5 w-3.5" /> {th ? "เติมพอยต์ทดลอง" : "Refill demo points"}
              </Button>
            )}
            <div className="flex items-center justify-center gap-1.5 text-[9px] text-white/30">
              <Waves className="h-3 w-3" />
              {th ? "ผลการจับทุกนัดตัดสินบนเซิร์ฟเวอร์" : "Every catch is decided server-side"}
            </div>
          </Card>

          <ArcadeHistory
            rows={history}
            th={th}
            detail={(row) => {
              const detail = row.detail as { species?: string; hit?: boolean; multiplier?: number } | null;
              const species = detail?.species ? FISH_BY_ID[detail.species] : null;
              const net = Number(row.payout_value) - Number(row.stake_value);
              return `${species ? fishName(species, th) : th ? "ยิงปลา" : "Fish shot"}${detail?.hit ? ` · ${detail.multiplier ?? 0}×` : th ? " · พลาด" : " · miss"} · ${net >= 0 ? "+" : "−"}${fmt(Math.abs(net))}`;
            }}
          />
        </>
      }
      mobileBar={
        <MobilePlayBar
          label={shot ? (th ? "กระสุนนัดล่าสุด" : "Last shot") : th ? "ค่ากระสุน" : "Shot cost"}
          value={fmt(stake)}
          actionLabel={busy ? (th ? "กำลังยิง…" : "Firing…") : th ? "ยิงปลาใกล้เป้า" : "Fire at nearest fish"}
          onAction={fireNearest}
          disabled={!canShoot}
          loading={busy}
        />
      }
    />
  );
}
