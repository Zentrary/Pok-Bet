"use client";

/**
 * Procedural sound effects — each action uses its own synthesized WebAudio
 * cue. Nothing switches to a different sound after an asset finishes loading,
 * and repeating an action does not randomly change its pitch or timing.
 *
 * Why pack sounds used to play on desktop but stay silent on phones/tablets:
 * mobile browsers only let an AudioContext START inside a user gesture, and
 * game/pack sounds are usually triggered after an `await` (the server round
 * trip), long after the tap ended — so iOS/Android kept the context suspended
 * forever while desktop Chrome let it through. The fix below unlocks the
 * context (create + resume + one silent buffer) on the first pointer/touch/
 * key gesture anywhere on the page, and re-resumes it on later gestures and
 * when the tab becomes visible again. Once running, sounds may fire at any
 * time, gesture or not.
 *
 * Round 59 gave every game its own voice (chicken clucks and gets roasted,
 * the crash rocket explodes, mines boom, the wheel ticks down, coins cascade
 * on cash-out...). Call sites live in each game component; this file is the
 * instrument shop. Everything honours the navbar sound toggle.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let enabledCache: boolean | null = null;
let unlockInstalled = false;
const activeSources = new Set<AudioScheduledSourceNode>();

const SOUND_KEY = "tcg_sound";
const SOUND_CHANGE_EVENT = "tcg-sound-change";
const MASTER_VOLUME = 0.9;

function trackSource(source: AudioScheduledSourceNode) {
  activeSources.add(source);
  source.onended = () => activeSources.delete(source);
}

function applyMasterVolume(enabled: boolean) {
  if (master) master.gain.value = enabled ? MASTER_VOLUME : 0;
  if (!enabled) {
    // Cancel both playing and future notes so old jingles do not resume when
    // the player quickly turns sound back on.
    for (const source of activeSources) {
      try { source.stop(); } catch { /* the source may already have ended */ }
    }
    activeSources.clear();
  }
}

export function setSoundEnabled(enabled: boolean) {
  enabledCache = enabled;
  applyMasterVolume(enabled);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SOUND_KEY, enabled ? "1" : "0");
    } catch {
      // The in-memory preference still works when storage is unavailable.
    }
    window.dispatchEvent(new Event(SOUND_CHANGE_EVENT));
  }
}

export function isSoundEnabled() {
  if (typeof window === "undefined") return true;
  if (enabledCache === null) {
    try {
      const saved = window.localStorage.getItem(SOUND_KEY);
      enabledCache = saved === null || saved === "1";
    } catch {
      enabledCache = true;
    }
  }
  return enabledCache;
}

/** Keeps the navbar and pack-studio controls in sync in the same tab. */
export function subscribeSoundEnabled(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SOUND_CHANGE_EVENT, listener);
  return () => window.removeEventListener(SOUND_CHANGE_EVENT, listener);
}

function on() {
  return isSoundEnabled();
}

function ac() {
  if (typeof window === "undefined") return null;
  if (ctx && (ctx.state as string) === "closed") {
    // a closed context can never make sound again — rebuild it (next gesture unlocks)
    ctx = null;
    master = null;
    analyser = null;
    activeSources.clear();
  }
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // master chain: everything -> analyser (dev meter, inaudible) -> gentle
    // compressor (keeps cascades from clipping) -> speakers
    master = ctx.createGain();
    applyMasterVolume(on());
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master.connect(analyser);
    analyser.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state !== "running") void ctx.resume();
  return ctx;
}

/** 60ms of digital silence, played as a real media element (see below). */
const SILENT_WAV = "data:audio/wav;base64,UklGRnoKAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YVYKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
let primer: HTMLAudioElement | null = null;

/**
 * Some mobile web views (Chrome/Safari on iOS, in-app browsers) only open the
 * device's media channel after a genuine <audio> element has played inside a
 * gesture — WebAudio alone can stay routed nowhere. Priming both paths in the
 * same tap makes the unlock hold everywhere.
 */
function primeMediaChannel() {
  try {
    if (!primer) {
      primer = new Audio(SILENT_WAV);
      primer.setAttribute("playsinline", "true");
      primer.preload = "auto";
    }
    if (primer.paused) {
      primer.currentTime = 0;
      void primer.play().catch(() => {});
    }
  } catch {
    /* the WebAudio unlock below still applies */
  }
}

/** Create + resume the context inside a real user gesture (mobile unlock). */
export function unlockAudio() {
  primeMediaChannel();
  const c = ac();
  if (!c || !master) return;
  if (c.state !== "running") void c.resume();
  // One silent buffer started inside the gesture fully unlocks iOS audio.
  try {
    const buf = c.createBuffer(1, 1, c.sampleRate);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(master);
    src.start(0);
  } catch {
    /* older engines: the resume above is enough */
  }
}

function installUnlock() {
  if (unlockInstalled || typeof window === "undefined") return;
  unlockInstalled = true;
  const events: Array<keyof WindowEventMap> = ["pointerdown", "pointerup", "mousedown", "touchstart", "touchend", "click", "keydown"];
  for (const ev of events) window.addEventListener(ev, unlockAudio, { capture: true, passive: true });
  window.addEventListener("focus", () => {
    if (ctx && ctx.state !== "running") void ctx.resume();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && ctx && ctx.state !== "running") void ctx.resume();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== SOUND_KEY && event.key !== null) return;
    enabledCache = event.newValue === null || event.newValue === "1";
    applyMasterVolume(enabledCache);
    window.dispatchEvent(new Event(SOUND_CHANGE_EVENT));
  });
}
installUnlock();

function tone(freq: number, dur: number, type: OscillatorType, gain = 0.08, delay = 0, slideTo?: number) {
  const c = ac();
  if (!c || !master || !on()) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(master);
  trackSource(osc);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

type NoiseFilter = { type: BiquadFilterType; f0: number; f1?: number; q?: number };

function noise(dur: number, gain = 0.12, delay = 0, filter: NoiseFilter = { type: "highpass", f0: 1200 }) {
  const c = ac();
  if (!c || !master || !on()) return;
  const t0 = c.currentTime + delay;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  // Fixed white-noise texture for each recipe: repeat plays sound the same,
  // without sharing or consuming the random stream used by game outcomes.
  let seed = 0x9e3779b9;
  for (const part of [len, Math.round(gain * 10000), Math.round(filter.f0), Math.round(filter.f1 ?? 0), Math.round((filter.q ?? 0.8) * 100)]) {
    seed = Math.imul(seed ^ part, 0x85ebca6b);
  }
  if (seed === 0) seed = 1;
  for (let i = 0; i < len; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    data[i] = (((seed >>> 0) / 0x80000000) - 1) * (1 - i / len) ** 1.5;
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = filter.type;
  f.Q.value = filter.q ?? 0.8;
  f.frequency.setValueAtTime(filter.f0, t0);
  if (filter.f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, filter.f1), t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  trackSource(src);
  src.start(t0);
}

function arp(notes: number[], step: number, dur: number, type: OscillatorType, gain: number, delay = 0) {
  notes.forEach((f, i) => tone(f, dur, type, gain, delay + i * step));
}

/** Two quick coin pings — the classic "insert coin" of arcade cabinets. */
function coinPing(delay: number) {
  tone(1567.98, 0.07, "square", 0.055, delay);
  tone(2093, 0.16, "square", 0.05, delay + 0.055);
}

export const sfx = {
  /* ---------------- universal UI ---------------- */

  /** Tiny press tick for in-game controls (selectors, chips, toggles). */
  click() {
    tone(1350, 0.03, "square", 0.035);
    noise(0.025, 0.03, 0, { type: "highpass", f0: 3000 });
  },

  /** Selecting a card/option: a soft rising pop. */
  select() {
    tone(620, 0.08, "sine", 0.06, 0, 940);
    tone(1240, 0.06, "sine", 0.025, 0.02);
  },

  /** Placing a bet / starting a round: coin in, machine clunks ready. */
  bet() {
    coinPing(0);
    tone(165, 0.1, "triangle", 0.09, 0.01, 110);
  },

  /** Legacy single reward clink. */
  coin() {
    tone(988, 0.1, "square", 0.05);
    tone(1319, 0.22, "square", 0.045, 0.08);
  },

  /** Cashing out: a little cascade of coins into the tray. */
  cashout() {
    [0, 1, 2, 3].forEach((i) => {
      tone(i % 2 ? 1319 : 988, 0.09, "square", 0.045, i * 0.05);
    });
    tone(1568, 0.3, "sine", 0.06, 0.22);
    tone(2093, 0.34, "sine", 0.045, 0.26);
    noise(0.25, 0.02, 0.05, { type: "highpass", f0: 5000 });
  },

  /** Win jingle; big=true adds the sparkly top octave for jackpots. */
  win(big = false, delay = 0) {
    arp([523.25, 659.25, 783.99, 1046.5], 0.085, 0.5, "sine", 0.075, delay);
    tone(261.63, 0.6, "triangle", 0.04, delay);
    if (big) {
      arp([1318.5, 1568, 2093], 0.09, 0.7, "sine", 0.06, delay);
      noise(0.5, 0.035, delay + 0.1, { type: "highpass", f0: 6000 });
    }
  },

  /** Gentle descending "not this time". */
  lose(delay = 0) {
    arp([329.63, 293.66, 246.94], 0.13, 0.4, "triangle", 0.06, delay);
    tone(164.81, 0.5, "sine", 0.045, delay + 0.26);
  },

  /** Neutral push/tie: two flat blips, without an extra card-deal sound. */
  push(delay = 0) {
    tone(440, 0.09, "sine", 0.05, delay);
    tone(440, 0.14, "sine", 0.05, delay + 0.12);
  },

  error() {
    tone(175, 0.16, "square", 0.06, 0, 115);
    tone(150, 0.2, "square", 0.05, 0.13, 95);
  },

  /** Explosion — mines, the crash rocket biting the dust. */
  boom() {
    noise(0.55, 0.3, 0, { type: "lowpass", f0: 3800, f1: 110 });
    tone(150, 0.55, "sine", 0.3, 0, 36);
    noise(0.09, 0.12, 0, { type: "bandpass", f0: 900, q: 1 });
  },

  /* ---------------- shared game atoms ---------------- */

  /** Each winning payline gets a step up the scale, the way a cascade cabinet counts them. */
  line(step = 0) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
    const f = scale[Math.min(scale.length - 1, Math.max(0, step))];
    tone(f, 0.1, "triangle", 0.05);
    tone(f * 2, 0.14, "sine", 0.02, 0.03);
  },

  /** A cascade landing again: a short rising blip plus a soft coin sparkle. */
  cascade(step = 1) {
    tone(392 + Math.min(8, step) * 42, 0.09, "square", 0.032);
    tone(784 + Math.min(8, step) * 60, 0.12, "sine", 0.016, 0.03);
    noise(0.06, 0.02, 0.02, { type: "highpass", f0: 4200 });
  },

  /** Short tick (climbing counters, quick picks, needle sweeps). */
  tick() {
    tone(1250, 0.03, "square", 0.028);
  },

  /** Wheel notch click — woodier than tick(). */
  spinTick() {
    noise(0.018, 0.055, 0, { type: "bandpass", f0: 2500, q: 2 });
    tone(1050, 0.02, "square", 0.02);
  },

  /** A wheel/reel starting to move: short rising whoosh. */
  spinStart() {
    noise(0.22, 0.07, 0, { type: "bandpass", f0: 480, f1: 2600, q: 0.9 });
    tone(170, 0.2, "sine", 0.035, 0, 430);
  },

  /** The wheel/reel physically stops on its final notch. */
  wheelStop() {
    noise(0.05, 0.12, 0, { type: "lowpass", f0: 1900, f1: 500 });
    tone(190, 0.12, "triangle", 0.12, 0, 90);
  },

  /** Fish Hunter cannon shot. */
  shot() {
    noise(0.16, 0.2, 0, { type: "lowpass", f0: 2600, f1: 300 });
    tone(140, 0.18, "sine", 0.18, 0, 48);
  },

  /** A fish is caught: a bright lift after the water impact. */
  catch() {
    tone(520, 0.12, "triangle", 0.09, 0, 780);
    tone(780, 0.16, "triangle", 0.08, 0.09, 1180);
  },

  /** A missed fish shot splashing into the water. */
  splash() {
    noise(0.35, 0.1, 0, { type: "bandpass", f0: 1400, f1: 400, q: 0.8 });
    tone(420, 0.22, "sine", 0.04, 0, 160);
  },

  /** Card being dealt/flipped: a paper swish. */
  card() {
    noise(0.12, 0.1, 0, { type: "bandpass", f0: 750, f1: 2600, q: 1.1 });
    tone(520, 0.05, "triangle", 0.02, 0.01);
  },

  /** Safe-step ladder: the ping climbs a semitone with every step. */
  pop(step = 1) {
    const f = 520 * Math.pow(2, Math.min(Math.max(step, 1), 14) / 12);
    tone(f, 0.1, "sine", 0.07);
    tone(f * 2, 0.07, "sine", 0.028, 0.015);
  },

  /** Dice rattling in the cup, then settling. */
  dice() {
    // A fixed, slightly irregular rattle retains the dice-cup character
    // without changing the rhythm or pitch on each roll.
    const rattles = [
      [0.008, 1320], [0.063, 1060], [0.12, 1620],
      [0.171, 1210], [0.235, 1490], [0.28, 950],
    ];
    for (const [delay, frequency] of rattles) {
      noise(0.022, 0.06, delay, { type: "bandpass", f0: frequency, q: 2 });
    }
    tone(205, 0.09, "triangle", 0.09, 0.36, 130);
  },

  /** Plinko ball tapping a peg. */
  ball() {
    tone(1525, 0.05, "sine", 0.03);
  },

  /** Keno draw ball; a brighter ding when it matches a pick. */
  drawPop(match: boolean) {
    if (match) {
      tone(1174.66, 0.12, "sine", 0.075);
      tone(1760, 0.2, "sine", 0.05, 0.05);
    } else {
      tone(660, 0.06, "sine", 0.05, 0, 520);
    }
  },

  /** Coin Flip: the coin spinning in the air, metallic and nervous. */
  flipCoin() {
    for (let i = 0; i < 7; i++) {
      tone(i % 2 ? 2093 : 1568, 0.05, "square", 0.04 - i * 0.003, i * 0.052);
    }
    tone(1319, 0.16, "square", 0.045, 0.38);
  },

  /** Chicken step: one consistent, cheerful little bok. */
  cluck() {
    const base = 660;
    tone(base, 0.055, "square", 0.07, 0, base * 0.52);
    noise(0.04, 0.045, 0, { type: "bandpass", f0: 1900, q: 1.5 });
  },

  /** Chicken death: squawk, then the grill takes over. */
  roast() {
    tone(840, 0.22, "sawtooth", 0.09, 0, 170);
    noise(0.85, 0.05, 0.1, { type: "highpass", f0: 6200 });
    tone(120, 0.32, "sine", 0.16, 0.03, 42);
    noise(0.3, 0.1, 0, { type: "lowpass", f0: 2400, f1: 300 });
  },

  /** Trade-Up / Upgrade tension: the forge heating up. */
  forge() {
    tone(160, 1.0, "sawtooth", 0.04, 0, 980);
    tone(80, 1.0, "triangle", 0.05, 0, 490);
    noise(0.9, 0.028, 0.05, { type: "bandpass", f0: 600, f1: 3400, q: 1.4 });
  },

  /** Upgrade failed: the piece cracks instead of improving. */
  crack() {
    noise(0.13, 0.15, 0, { type: "lowpass", f0: 2600 });
    tone(233, 0.28, "square", 0.05, 0.02, 82);
    tone(220, 0.28, "square", 0.05, 0.03, 76);
  },

  /** Case Break: the pile bursts open. */
  smash() {
    tone(128, 0.17, "sine", 0.22, 0, 46);
    noise(0.11, 0.16, 0, { type: "lowpass", f0: 3200, f1: 700 });
    [0.05, 0.11, 0.18].forEach((d, i) => noise(0.03, 0.05 - i * 0.012, d, { type: "highpass", f0: 3800 }));
  },

  /* ---------------- legacy pack-opening set (kept, rebalanced) ---------------- */

  tear() {
    noise(0.5, 0.16, 0);
    noise(0.25, 0.1, 0.05);
    tone(180, 0.2, "sawtooth", 0.04, 0.02, 90);
  },

  flip() {
    tone(760, 0.09, "triangle", 0.05, 0, 1180);
  },

  reveal(tier: string) {
    if (tier === "secret" || tier === "illustration") {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 1.1, "sine", 0.09, i * 0.07));
      tone(196, 1.4, "sine", 0.06, 0);
      noise(0.6, 0.05, 0.05);
    } else if (tier === "ultra") {
      [440, 554.37, 659.25].forEach((f, i) => tone(f, 0.7, "sine", 0.08, i * 0.06));
    } else if (tier === "rare") {
      tone(392, 0.35, "sine", 0.06, 0, 523.25);
    } else {
      tone(330, 0.12, "sine", 0.03);
    }
  },

  open() {
    tone(220, 0.3, "triangle", 0.05, 0, 440);
    noise(0.3, 0.06);
  },

  /** Needle/round landing: bright chime on a win, soft descent on a loss. */
  land(success: boolean, delay = 0) {
    if (success) sfx.win(false, delay);
    else sfx.lose(delay);
  },
};

/* Dev-only handle so the layout/sound test harness can prove the context is
   running and every effect actually produces signal (no speakers in CI). */
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  const w = window as unknown as { __tcgSfx?: unknown };
  w.__tcgSfx = {
    state: () => ctx?.state ?? "none",
    // Lets browser regressions observe the actual game call sites in development.
    effects: sfx,
    unlock: () => unlockAudio(),
    play: (name: string, arg?: number | boolean | string) => {
      const fn = (sfx as unknown as Record<string, unknown>)[name];
      if (typeof fn === "function") (fn as (a?: unknown) => void)(arg);
    },
    energy: () => {
      if (!analyser || !ctx) return 0;
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / data.length);
    },
  };
}
