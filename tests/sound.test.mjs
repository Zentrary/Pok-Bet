// Exercise the actual sound recipes with a small WebAudio double. Unlike a
// source-code check, this records pitches, envelopes, timing and generated noise.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, test } from "node:test";

const trace = [];
const contexts = [];
const primers = [];
const storage = new Map([["tcg_sound", "0"]]);
let fetches = 0;
let silentBuffers = 0;
let cancelledSources = 0;
const originalFetch = globalThis.fetch;
const originalRandom = Math.random;

class Param {
  value = 0;
  events = [];
  setValueAtTime(value, time) { this.value = value; this.events.push(["set", value, time]); }
  linearRampToValueAtTime(value, time) { this.value = value; this.events.push(["linear", value, time]); }
  exponentialRampToValueAtTime(value, time) { this.value = value; this.events.push(["exponential", value, time]); }
}
class Node {
  connect(node) { this.output = node; return node; }
}
class Gain extends Node { gain = new Param(); }
class Filter extends Node { type = "lowpass"; frequency = new Param(); Q = new Param(); }
class Oscillator extends Node {
  type = "sine";
  frequency = new Param();
  start(time) {
    this.record = {
      kind: "tone", type: this.type, start: time,
      frequency: this.frequency.events.map((event) => [...event]),
      gain: this.output.gain.events.map((event) => [...event]),
    };
    trace.push(this.record);
  }
  stop(time) {
    if (time === undefined) cancelledSources += 1;
    else this.record.stop = time;
  }
}
class BufferSource extends Node {
  stop() { cancelledSources += 1; }
  start(time = 0) {
    if (this.buffer.length === 1) { silentBuffers += 1; return; }
    const data = this.buffer.getChannelData(0);
    trace.push({
      kind: "noise", start: time, duration: this.buffer.duration,
      hash: createHash("sha256").update(Buffer.from(data.buffer)).digest("hex"),
      filter: this.output.type, q: this.output.Q.value,
      frequency: this.output.frequency.events.map((event) => [...event]),
      gain: this.output.output.gain.events.map((event) => [...event]),
    });
  }
}
class Context {
  state = "suspended";
  currentTime = 42;
  sampleRate = 10000;
  destination = new Node();
  gains = [];
  resumes = 0;
  constructor() { contexts.push(this); }
  createGain() { const gain = new Gain(); this.gains.push(gain); return gain; }
  createAnalyser() { return Object.assign(new Node(), { fftSize: 512, getFloatTimeDomainData() {} }); }
  createDynamicsCompressor() { return Object.assign(new Node(), { threshold: new Param(), ratio: new Param() }); }
  createOscillator() { return new Oscillator(); }
  createBiquadFilter() { return new Filter(); }
  createBufferSource() { return new BufferSource(); }
  createBuffer(_channels, length, rate) {
    const data = new Float32Array(length);
    return { length, duration: length / rate, getChannelData: () => data };
  }
  resume() { this.resumes += 1; this.state = "running"; return Promise.resolve(); }
}
class Primer {
  paused = true;
  currentTime = 0;
  plays = 0;
  constructor(src) { this.src = src; primers.push(this); }
  setAttribute() {}
  play() { this.plays += 1; this.paused = false; return Promise.resolve(); }
}

const fakeWindow = new EventTarget();
fakeWindow.AudioContext = Context;
fakeWindow.localStorage = {
  getItem: (key) => storage.has(key) ? storage.get(key) : null,
  setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.window = fakeWindow;
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
globalThis.Audio = Primer;
globalThis.fetch = () => { fetches += 1; return Promise.reject(new Error("offline")); };

const { isSoundEnabled, setSoundEnabled, subscribeSoundEnabled, unlockAudio, sfx } = await import("../src/lib/sound.ts");
const play = (fn) => { trace.length = 0; fn(); return structuredClone(trace); };
const currentContext = () => contexts.at(-1);
const masterVolume = () => currentContext().gains[0].gain.value;

after(() => {
  Math.random = originalRandom;
  globalThis.fetch = originalFetch;
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.Audio;
});

test("saved mute is honoured on context creation; gesture unlock uses a valid silent WAV without fetching samples", async () => {
  assert.equal(isSoundEnabled(), false);
  fakeWindow.dispatchEvent(new Event("pointerdown"));
  assert.equal(currentContext().state, "running");
  assert.equal(masterVolume(), 0);
  assert.equal(silentBuffers, 1);
  assert.equal(primers.length, 1);
  assert.equal(primers[0].plays, 1);
  const wav = Buffer.from(primers[0].src.split(",")[1], "base64");
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.length, wav.readUInt32LE(4) + 8);
  assert.equal(wav.length - 44, wav.readUInt32LE(40));
  assert.equal(wav.readUInt32LE(24), 22050);
  assert.equal((wav.length - 44) / (wav.readUInt32LE(24) * 2), 0.06);
  assert.ok(wav.subarray(44).every((byte) => byte === 0));
  await Promise.resolve();
  assert.equal(fetches, 0);
  setSoundEnabled(true);
  assert.equal(masterVolume(), 0.9);
});

test("every recipe repeats exactly, even when other effects run and game randomness changes", () => {
  const args = {
    win: [true], land: [false], reveal: ["secret"], pop: [3], line: [2], cascade: [3], drawPop: [true],
  };
  Math.random = () => { throw new Error("sound must not consume the game's random stream"); };
  try {
    for (const [name, fn] of Object.entries(sfx)) {
      const first = play(() => fn(...(args[name] ?? [])));
      assert.ok(first.length > 0, `${name} must generate sound`);
      sfx.click();
      sfx.card();
      const again = play(() => fn(...(args[name] ?? [])));
      assert.deepEqual(again, first, `${name} changed after an unrelated action`);
    }
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(fetches, 0);
});

test("click, option selection and dealing a card have distinct, restored recipes", () => {
  const click = play(() => sfx.click());
  const select = play(() => sfx.select());
  const card = play(() => sfx.card());
  assert.deepEqual(click.map((event) => event.kind), ["tone", "noise"]);
  assert.equal(click[0].type, "square");
  assert.equal(click[0].frequency[0][1], 1350);
  assert.equal(click[1].filter, "highpass");
  assert.deepEqual(select.map((event) => event.kind), ["tone", "tone"]);
  assert.equal(select[0].frequency[0][1], 620);
  assert.deepEqual(card.map((event) => event.kind), ["noise", "tone"]);
  assert.equal(card[0].filter, "bandpass");
  assert.equal(card[0].frequency[0][1], 750);
  assert.equal(card[1].frequency[0][1], 520);
  assert.notEqual(click[1].hash, card[0].hash);
});

test("rewards and ties do not layer a second sampled reward or a duplicate card", () => {
  const win = play(() => sfx.win());
  const jackpot = play(() => sfx.win(true));
  const cashout = play(() => sfx.cashout());
  const tie = play(() => sfx.push());
  assert.deepEqual(win.map((event) => event.kind), Array(5).fill("tone"));
  assert.deepEqual(win.map((event) => event.frequency[0][1]), [523.25, 659.25, 783.99, 1046.5, 261.63]);
  assert.equal(jackpot.filter((event) => event.kind === "tone").length, 8);
  assert.equal(jackpot.filter((event) => event.kind === "noise").length, 1);
  assert.equal(cashout.filter((event) => event.kind === "tone").length, 6);
  assert.equal(cashout.filter((event) => event.kind === "noise").length, 1);
  assert.deepEqual(tie.map((event) => event.kind), ["tone", "tone"]);
  assert.deepEqual(tie.map((event) => event.frequency[0][1]), [440, 440]);
});

test("outcome variants are intentional, and delayed jingles wait for the preceding effect", () => {
  assert.notDeepEqual(play(() => sfx.win()), play(() => sfx.win(true)));
  assert.notDeepEqual(play(() => sfx.drawPop(false)), play(() => sfx.drawPop(true)));
  assert.notDeepEqual(play(() => sfx.reveal("rare")), play(() => sfx.reveal("secret")));
  assert.notDeepEqual(play(() => sfx.pop(1)), play(() => sfx.pop(5)));

  const caught = play(() => { sfx.catch(); sfx.win(true, 0.3); });
  assert.ok(caught.slice(0, 2).every((event) => event.stop <= caught[2].start + 1e-9));
  const splash = play(() => { sfx.splash(); sfx.lose(0.36); });
  assert.ok(splash[0].start + splash[0].duration <= splash[2].start + 1e-9);
  const immediateNoise = play(() => sfx.win(true)).find((event) => event.kind === "noise");
  const delayedNoise = play(() => sfx.win(true, 0.3)).find((event) => event.kind === "noise");
  assert.equal(immediateNoise.hash, delayedNoise.hash, "a timing offset must not change the noise texture");
});

test("mute silences scheduled audio, blocks new effects, notifies both controls and survives context recreation", () => {
  // The mock does not advance audio time; clear sources left by earlier tests.
  setSoundEnabled(false);
  setSoundEnabled(true);
  let notices = 0;
  const unsubscribe = subscribeSoundEnabled(() => { notices += 1; });
  const scheduled = play(() => sfx.win(true, 0.5));
  assert.equal(scheduled.length, 9); // eight oscillators and one noise source
  const beforeCancel = cancelledSources;
  setSoundEnabled(false);
  assert.equal(cancelledSources - beforeCancel, scheduled.length, "mute cancels every future-scheduled source");
  assert.equal(storage.get("tcg_sound"), "0");
  assert.equal(masterVolume(), 0);
  assert.deepEqual(play(() => { sfx.card(); sfx.cashout(); sfx.dice(); }), []);
  assert.equal(notices, 1);
  setSoundEnabled(true);
  assert.equal(storage.get("tcg_sound"), "1");
  assert.equal(masterVolume(), 0.9);
  assert.equal(notices, 2);
  assert.ok(play(() => sfx.card()).length);

  const change = (key, newValue) => {
    const event = new Event("storage");
    Object.defineProperties(event, { key: { value: key }, newValue: { value: newValue } });
    fakeWindow.dispatchEvent(event);
  };
  change("another-setting", "0");
  assert.equal(notices, 2);
  change("tcg_sound", "0");
  assert.equal(isSoundEnabled(), false);
  assert.equal(masterVolume(), 0);
  assert.equal(notices, 3);
  currentContext().state = "closed";
  unlockAudio();
  assert.equal(currentContext().state, "running");
  assert.equal(masterVolume(), 0);
  change(null, null); // localStorage.clear() in another tab restores the default.
  assert.equal(isSoundEnabled(), true);
  assert.equal(masterVolume(), 0.9);
  unsubscribe();
  setSoundEnabled(false);
  assert.equal(notices, 4);
  setSoundEnabled(true);
});

test("focus and visibility resume a suspended context after mobile interruptions", () => {
  currentContext().state = "suspended";
  fakeWindow.dispatchEvent(new Event("focus"));
  assert.equal(currentContext().state, "running");
  currentContext().state = "suspended";
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(currentContext().state, "suspended");
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(currentContext().state, "running");
});

test("the in-memory mute and subscribers still work when localStorage is unavailable", () => {
  const originalStorage = fakeWindow.localStorage;
  fakeWindow.localStorage = {
    getItem() { throw new Error("storage blocked"); },
    setItem() { throw new Error("storage blocked"); },
  };
  const seen = [];
  const unsubscribe = subscribeSoundEnabled(() => seen.push(isSoundEnabled()));
  try {
    setSoundEnabled(false);
    assert.equal(isSoundEnabled(), false);
    assert.deepEqual(play(() => sfx.card()), []);
    setSoundEnabled(true);
    assert.equal(isSoundEnabled(), true);
    assert.ok(play(() => sfx.card()).length);
    assert.deepEqual(seen, [false, true]);
  } finally {
    unsubscribe();
    fakeWindow.localStorage = originalStorage;
  }
});
