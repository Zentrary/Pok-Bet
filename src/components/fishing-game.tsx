"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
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
import {
  AQUARIUM_CANNON_Y as CANNON_Y,
  AQUARIUM_HEIGHT as H,
  AQUARIUM_WIDTH as W,
  aquariumCannonAngle,
  aquariumPointFromPointer,
  nearestAquariumFish,
} from "@/lib/fishing-display";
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
  resolved: boolean;
  hit?: boolean;
};

type PendingShot = { idem: string; speciesId: string; stake: number };

type SessionStats = { shots: number; hits: number; wagered: number; returned: number };

const POPULATION = 10;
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
  // Start with one of each species, spread out to keep targets and labels legible.
  const order = ["sardine", "clown", "puffer", "turtle", "ray", "shark", "whale", "dragon", "sardine", "clown"];
  const positions = [
    [100, 90], [330, 110], [580, 85], [790, 190], [170, 235],
    [470, 235], [700, 335], [350, 360], [95, 365], [870, 75],
  ];
  return order.map((id, index) => {
    const species = FISH_BY_ID[id];
    const dir: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const [x, baseY] = positions[index];
    return {
      key: index + 1,
      speciesId: id,
      x,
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
        "group absolute z-10 min-h-11 cursor-crosshair rounded-full outline-none transition-[filter,opacity] duration-200",
        "hover:brightness-125 focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-default",
        fish.caught && "pointer-events-none opacity-0",
      )}
      style={{
        left: `${(fish.x / W) * 100}%`,
        top: `${(fish.y / H) * 100}%`,
        width: `max(56px, ${(species.size * 1.25 / W) * 100}%)`,
        transform: "translate(-50%, -50%)",
      }}
    >
      <span className="flex aspect-[120/70] min-h-11 w-full items-center justify-center" style={{ transform: `scaleX(${fish.dir})` }}>
        <Image
          src={`/games/fish/${species.id}.webp`}
          alt=""
          width={512}
          height={300}
          unoptimized
          draggable={false}
          className={cn(
            "fish-swim h-full w-full object-contain drop-shadow-[0_5px_5px_rgba(1,22,30,0.45)]",
            species.rarity === "legendary" && "drop-shadow-[0_0_8px_rgba(131,245,219,0.45)]",
          )}
        />
      </span>
      <span
        className="pointer-events-none absolute left-1/2 top-[-0.8rem] -translate-x-1/2 whitespace-nowrap rounded-full border bg-[#061c26] px-2 py-1 font-mono text-[9px] font-bold leading-none text-white shadow-md sm:text-[10px]"
        style={{ borderColor: `${RARITY_COLOR[species.rarity]}99` }}
      >
        <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ backgroundColor: RARITY_COLOR[species.rarity] }} />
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
  const [waterSize, setWaterSize] = useState({ width: W, height: H });

  const waterRef = useRef<HTMLDivElement>(null);
  const fishesRef = useRef<AquariumFish[]>([]);
  const keyRef = useRef(100);
  const firingRef = useRef(false);
  const pendingRef = useRef<PendingShot | null>(null);
  const cleanupRef = useRef<number[]>([]);
  const mountedRef = useRef(false);

  // Coordinates are normalised to W × H; the rendered water can be taller or
  // narrower. Use its actual dimensions for aiming on every screen size.
  useEffect(() => {
    const water = waterRef.current;
    if (!water) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setWaterSize({ width, height });
    });
    observer.observe(water);
    return () => observer.disconnect();
  }, []);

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
          // With motion reduced fish do not swim in from outside the screen.
          // Spawn replacements inside the water so targets never run out.
          const spawnX = reduced ? 90 + Math.random() * (W - 180) : undefined;
          next = [...next, makeFish(keyRef.current++, undefined, spawnX)];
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
    mountedRef.current = true;
    const timers = cleanupRef.current;
    return () => {
      mountedRef.current = false;
      timers.forEach((id) => window.clearTimeout(id));
    };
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
    setShot((current) => (current ? { ...current, resolved: true, hit } : current));
    if (hit) {
      sfx.catch();
      fishesRef.current = fishesRef.current.map((fish) =>
        fish.key === targetKey ? { ...fish, caught: true } : fish,
      );
      setFishes(fishesRef.current);
      // Let the catch finish before the reward jingle rather than stacking them.
      sfx.win(species.multiplier >= 25, 0.3);
    } else {
      sfx.splash();
      // A miss splashes first; the result follows after the water sound.
      sfx.lose(0.36);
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
    setShot({ key: Date.now(), x: target.x, y: target.y, resolved: false });
    sfx.shot();
    // Reduced motion still needs a short gap so the cannon shot does not
    // overlap the catch or splash on an immediately resolved demo round.
    const impactDelay = reduced ? 200 : 500;

    if (demo) {
      const result = resolveFishShot(species, shotStake);
      demoWallet.spend(shotStake);
      await wait(impactDelay);
      if (!mountedRef.current) return;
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
    if (elapsed < impactDelay) await wait(impactDelay - elapsed);
    // Do not play a delayed result after the player has left the game.
    if (!mountedRef.current) return;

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
    setAim(aquariumPointFromPointer({ x: event.clientX, y: event.clientY }, rect));
  };

  const cannonAngle = aquariumCannonAngle(aim, waterSize);
  const canShoot = canPlay && !busy;
  const fireNearest = () => {
    if (!canShoot) return;
    const target = nearestAquariumFish(fishesRef.current, aim, waterSize);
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
      fillStage
      stage={
        <div className="relative flex min-h-[430px] w-full flex-col overflow-hidden bg-[#061e27] sm:min-h-[520px] lg:min-h-[570px]" data-aquarium-stage>
          {/* A dedicated status rail keeps the result away from fish and the cannon. */}
          <div className="relative z-20 flex min-h-[108px] items-center justify-between gap-2 border-b border-cyan-100/15 bg-[#061e27] px-3 py-2 sm:min-h-[68px] sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-200/25 bg-cyan-300/10 text-cyan-200 min-[361px]:flex">
                <Crosshair className="h-4 w-4" />
              </span>
              <div>
                <div className="text-xs font-bold text-cyan-50">{th ? "แตะปลาเพื่อยิง" : "Tap a fish to fire"}</div>
                <div className="mt-0.5 text-[11px] text-cyan-100/80">
                  <span className="font-mono font-bold text-white">{fmt(stake)}</span> {th ? "พอยต์/นัด" : "points per shot"}
                </div>
              </div>
            </div>
            {banner ? (
              <ResultBanner compact className="w-auto max-w-[68%] min-[361px]:max-w-[60%] sm:max-w-[48%]" won={banner.won} text={banner.text} sub={banner.sub} />
            ) : (
              <div className="max-w-[48%] shrink-0 text-right text-[10px] font-semibold text-cyan-100/70">{th ? "เลือกเป้าหมายในทะเล" : "Choose a target"}</div>
            )}
          </div>

          <div
            ref={waterRef}
            data-aquarium-water
            className="relative min-h-[360px] w-full flex-1 overflow-hidden"
            onPointerMove={onPointerMove}
            style={{
              background:
                "linear-gradient(180deg, rgba(0,28,38,0.06), rgba(0,22,30,0.16)), url('/games/fish/reef.webp') center/cover no-repeat, #064552",
            }}
          >
            <div className="fish-water-light pointer-events-none absolute inset-0" aria-hidden />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#021820]/45 to-transparent" aria-hidden />
            <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden>
              {Array.from({ length: 14 }, (_, i) => (
                <span
                  key={i}
                  className="fish-bubble absolute rounded-full border border-cyan-100/40 bg-cyan-100/10"
                  style={{
                    left: `${(i * 71) % 100}%`,
                    bottom: `${(i * 37) % 70}%`,
                    width: `${3 + (i % 4) * 3}px`,
                    height: `${3 + (i % 4) * 3}px`,
                    animationDelay: `${(i % 7) * 0.7}s`,
                    animationDuration: `${7 + (i % 5)}s`,
                  }}
                />
              ))}
            </div>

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
              <>
                <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
                  <line
                    key={`line-${shot.key}`}
                    x1={W / 2}
                    y1={CANNON_Y}
                    x2={shot.x}
                    y2={shot.y}
                    stroke={shot.resolved ? (shot.hit ? "#fde68a" : "#cbd5e1") : "#a5f3fc"}
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    className="fish-shot-line"
                  />
                </svg>
                <div
                  className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${(shot.x / W) * 100}%`, top: `${(shot.y / H) * 100}%` }}
                  aria-hidden
                >
                  <span
                    key={`net-${shot.key}`}
                    className={cn(
                      "block h-16 w-16 rounded-full border-2 border-dashed shadow-[0_0_20px_rgba(165,243,252,0.5)]",
                      shot.resolved ? "fish-net-open" : "fish-net",
                      shot.resolved && shot.hit ? "border-amber-200" : "border-cyan-100",
                    )}
                  />
                  {shot.resolved && shot.hit && Array.from({ length: 10 }, (_, i) => {
                    const angle = (i / 10) * Math.PI * 2;
                    return (
                      <span
                        key={i}
                        className="spark absolute left-1/2 top-1/2 h-2 w-2"
                        style={{ "--dx": `${Math.cos(angle) * 55}px`, "--dy": `${Math.sin(angle) * 55}px` } as CSSProperties}
                      />
                    );
                  })}
                </div>
              </>
            )}

            <div className="pointer-events-none absolute left-1/2 top-[93%] z-10 h-[76px] w-[76px] -translate-x-1/2 -translate-y-[69%]" aria-hidden>
              <div className="absolute inset-0 origin-[50%_69%] transition-transform duration-100" style={{ transform: `rotate(${cannonAngle}deg)` }}>
                <svg viewBox="0 0 80 80" className="h-full w-full drop-shadow-[0_5px_8px_rgba(0,0,0,0.65)]">
                  <defs>
                    <linearGradient id="cannon-metal" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#163f4d" />
                      <stop offset="46%" stopColor="#b2d4d4" />
                      <stop offset="70%" stopColor="#527c85" />
                      <stop offset="100%" stopColor="#102e3c" />
                    </linearGradient>
                  </defs>
                  <path d="M28 51 L33 13 Q40 5 47 13 L52 51 Z" fill="url(#cannon-metal)" stroke="#082631" strokeWidth="2" />
                  <path d="M33 24 H47 M31 42 H49" stroke="#b9e5e5" strokeOpacity="0.55" strokeWidth="2" />
                  <ellipse cx="40" cy="13" rx="7" ry="4" fill="#082631" stroke="#8be9e8" strokeWidth="1.5" />
                  <circle cx="40" cy="55" r="19" fill="url(#cannon-metal)" stroke="#082631" strokeWidth="2" />
                  <circle cx="40" cy="55" r="11" fill="#093846" stroke="#a8e0dc" strokeWidth="1.5" />
                  <circle cx="40" cy="55" r="6" fill="#32c9c6" stroke="#d4ffff" strokeWidth="1.5" />
                </svg>
              </div>
            </div>

            {!config.fish_enabled && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 text-sm font-bold text-white">
                {th ? "เกมปิดชั่วคราว" : "Game temporarily closed"}
              </div>
            )}
          </div>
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
                    <span className="min-w-9 shrink-0 text-right font-mono font-black" style={{ color: RARITY_COLOR[fish.rarity] }}>{fish.multiplier}×</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-2.5 text-center">
              <div>
                <div className="font-mono text-sm font-black text-white">{session.shots}</div>
                <div className="text-[9px] uppercase tracking-wide text-white/35">{th ? "นัด" : "Shots"}</div>
              </div>
              <div>
                <div className="font-mono text-sm font-black text-cyan-200">{session.hits}</div>
                <div className="text-[9px] uppercase tracking-wide text-white/35">{th ? "จับได้" : "Catches"}</div>
              </div>
              <div>
                <div className={cn("break-all font-mono text-sm font-black max-[360px]:text-xs", netSession >= 0 ? "text-emerald-300" : "text-red-300")}>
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
        </>
      }
      below={
        <div className="lg:ml-auto lg:w-[360px]">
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
        </div>
      }
      mobileBar={
        <MobilePlayBar
          result={banner}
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
