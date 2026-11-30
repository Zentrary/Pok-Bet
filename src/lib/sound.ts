"use client";

let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(v: boolean) {
  enabled = v;
  if (typeof window !== "undefined") localStorage.setItem("tcg_sound", v ? "1" : "0");
}

export function isSoundEnabled() {
  if (typeof window === "undefined") return true;
  const saved = localStorage.getItem("tcg_sound");
  return saved === null ? true : saved === "1";
}

function ac() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, gain = 0.08, delay = 0, slideTo?: number) {
  const c = ac();
  if (!c || !enabled) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(dur: number, gain = 0.12, delay = 0) {
  const c = ac();
  if (!c || !enabled) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.value = gain;
  const filter = c.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 1200;
  src.connect(filter).connect(g).connect(c.destination);
  src.start(c.currentTime + delay);
}

export const sfx = {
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
  coin() {
    tone(988, 0.1, "square", 0.05);
    tone(1319, 0.22, "square", 0.045, 0.08);
  },
  error() {
    tone(180, 0.18, "square", 0.05, 0, 120);
  },
  open() {
    tone(220, 0.3, "triangle", 0.05, 0, 440);
    noise(0.3, 0.06);
  },
  /** Short tick used while the upgrade needle sweeps past the wheel markings. */
  tick() {
    tone(1180, 0.03, "square", 0.018);
  },
  /** Needle landing: bright chime on a win, dull thud on a loss. */
  land(success: boolean) {
    if (success) {
      [523.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, "sine", 0.07, i * 0.06));
    } else {
      tone(150, 0.35, "sawtooth", 0.045, 0, 90);
    }
  },
};
