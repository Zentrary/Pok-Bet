"use client";

/**
 * Hybrid sound effects — most effects are synthesized with WebAudio; a small,
 * locally hosted CC0 sample set adds variation to UI, card, and reward sounds.
 * Samples are preloaded after the first permitted audio gesture; synth fallbacks
 * keep effects available while files load or if a sample cannot be decoded.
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
let cluckFlip = false;

type SampleName = "ui-blip-1" | "ui-blip-2" | "ui-blip-3" | "ui-blip-4" | "ui-blip-5" | "slide-pop" | "gem-reward";
const SAMPLE_FILES: Record<SampleName, string> = {
  "ui-blip-1": "ui-blip-1.wav",
  "ui-blip-2": "ui-blip-2.wav",
  "ui-blip-3": "ui-blip-3.wav",
  "ui-blip-4": "ui-blip-4.wav",
  "ui-blip-5": "ui-blip-5.wav",
  "slide-pop": "slide-pop.mp3",
  "gem-reward": "gem-reward.wav",
};
const sampleBuffers = new Map<SampleName, AudioBuffer>();
const sampleLoads = new Map<SampleName, Promise<AudioBuffer | null>>();
let blipIndex = 0;

export function setSoundEnabled(v: boolean) {
  enabledCache = v;
  if (typeof window !== "undefined") localStorage.setItem("tcg_sound", v ? "1" : "0");
}

export function isSoundEnabled() {
  if (typeof window === "undefined") return true;
  const saved = localStorage.getItem("tcg_sound");
  return saved === null ? true : saved === "1";
}

function on() {
  if (enabledCache === null) enabledCache = isSoundEnabled();
  return enabledCache;
}

function ac() {
  if (typeof window === "undefined") return null;
  if (ctx && (ctx.state as string) === "closed") {
    // a closed context can never make sound again — rebuild it (next gesture unlocks)
    ctx = null;
    master = null;
    analyser = null;
  }
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // master chain: everything -> analyser (dev meter, inaudible) -> gentle
    // compressor (keeps cascades from clipping) -> speakers
    master = ctx.createGain();
    master.gain.value = 0.9;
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
const SILENT_WAV = "data:audio/wav;base64,UklGRnoKAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YVYKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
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
  // Warm our small CC0 sample set after the audio context is unlocked.
  void preloadSfxSamples();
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
}
installUnlock();

function loadSfxSample(name: SampleName): Promise<AudioBuffer | null> {
  const existing = sampleBuffers.get(name);
  if (existing) return Promise.resolve(existing);
  const pending = sampleLoads.get(name);
  if (pending) return pending;
  const c = ac();
  if (!c) return Promise.resolve(null);

  const request = fetch(`/audio/sfx/${SAMPLE_FILES[name]}`)
    .then((response) => {
      if (!response.ok) throw new Error(`SFX request failed: ${response.status}`);
      return response.arrayBuffer();
    })
    .then((data) => c.decodeAudioData(data.slice(0)))
    .then((buffer) => {
      sampleBuffers.set(name, buffer);
      return buffer;
    })
    .catch(() => null);
  sampleLoads.set(name, request);
  return request;
}

function preloadSfxSamples() {
  return Promise.all((Object.keys(SAMPLE_FILES) as SampleName[]).map(loadSfxSample));
}

/** Play a decoded local sample when ready; callers retain their synth fallback during first load. */
function playSample(name: SampleName, volume = 0.22, playbackRate = 1) {
  const c = ac();
  if (!c || !master || !on()) return false;
  const buffer = sampleBuffers.get(name);
  if (!buffer) {
    void loadSfxSample(name);
    return false;
  }
  const source = c.createBufferSource();
  const gain = c.createGain();
  source.buffer = buffer;
  source.playbackRate.value = playbackRate;
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(master);
  source.start();
  return true;
}

function nextBlip(): SampleName {
  const variant = (blipIndex++ % 5) + 1;
  return `ui-blip-${variant}` as SampleName;
}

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
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 1.5;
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
  src.start(t0);
}

function arp(notes: number[], step: number, dur: number, type: OscillatorType, gain: number) {
  notes.forEach((f, i) => tone(f, dur, type, gain, i * step));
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
    if (playSample(nextBlip(), 0.18, 0.94 + Math.random() * 0.12)) return;
    tone(1350, 0.03, "square", 0.035);
    noise(0.025, 0.03, 0, { type: "highpass", f0: 3000 });
  },

  /** Selecting a card/option: a soft rising pop. */
  select() {
    if (playSample("slide-pop", 0.22, 0.95 + Math.random() * 0.1)) return;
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
    playSample("gem-reward", 0.25, 0.92 + Math.random() * 0.16);
    [0, 1, 2, 3].forEach((i) => {
      tone(i % 2 ? 1319 : 988, 0.09, "square", 0.045, i * 0.05);
    });
    tone(1568, 0.3, "sine", 0.06, 0.22);
    tone(2093, 0.34, "sine", 0.045, 0.26);
    noise(0.25, 0.02, 0.05, { type: "highpass", f0: 5000 });
  },

  /** Win jingle; big=true adds the sparkly top octave for jackpots. */
  win(big = false) {
    playSample("gem-reward", big ? 0.32 : 0.21, big ? 0.88 : 1.02);
    arp([523.25, 659.25, 783.99, 1046.5], 0.085, 0.5, "sine", 0.075);
    tone(261.63, 0.6, "triangle", 0.04, 0);
    if (big) {
      arp([1318.5, 1568, 2093], 0.09, 0.7, "sine", 0.06);
      noise(0.5, 0.035, 0.1, { type: "highpass", f0: 6000 });
    }
  },

  /** Gentle descending "not this time". */
  lose() {
    arp([329.63, 293.66, 246.94], 0.13, 0.4, "triangle", 0.06);
    tone(164.81, 0.5, "sine", 0.045, 0.26);
  },

  /** Neutral push/tie: card swish + two flat blips — neither win nor loss. */
  push() {
    sfx.card();
    tone(440, 0.09, "sine", 0.05, 0.05);
    tone(440, 0.14, "sine", 0.05, 0.17);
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
    if (playSample(nextBlip(), 0.16, 0.78 + Math.random() * 0.18)) return;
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
    for (let i = 0; i < 6; i++) {
      noise(0.022, 0.06, i * 0.055 + Math.random() * 0.02, { type: "bandpass", f0: 900 + Math.random() * 900, q: 2 });
    }
    tone(205, 0.09, "triangle", 0.09, 0.36, 130);
  },

  /** Plinko ball tapping a peg. */
  ball() {
    tone(1250 + Math.random() * 550, 0.05, "sine", 0.03);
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

  /** Chicken step: a cheerful little bok, alternating two voices. */
  cluck() {
    cluckFlip = !cluckFlip;
    const base = cluckFlip ? 660 : 590;
    tone(base, 0.055, "square", 0.07, 0, base * 0.52);
    noise(0.04, 0.045, 0, { type: "bandpass", f0: 1900, q: 1.5 });
    if (Math.random() < 0.3) tone(base * 1.08, 0.05, "square", 0.055, 0.085, base * 0.55);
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
  land(success: boolean) {
    if (success) sfx.win(false);
    else sfx.lose();
  },
};

/* Dev-only handle so the layout/sound test harness can prove the context is
   running and every effect actually produces signal (no speakers in CI). */
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  const w = window as unknown as { __tcgSfx?: unknown };
  w.__tcgSfx = {
    state: () => ctx?.state ?? "none",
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
