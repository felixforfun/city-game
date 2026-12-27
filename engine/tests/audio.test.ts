import { describe, expect, it } from "vitest";
import {
  createDrivingAudio,
  engineGainFor,
  enginePitchHz,
  type AmbienceElementLike,
  type AudioContextLike,
} from "../src/audio/driving-audio";

class FakeParam {
  value = 0;
  setTargetAtTime(value: number) {
    this.value = value;
  }
}

class FakeNode {
  connections: unknown[] = [];
  connect(dest: unknown): unknown {
    this.connections.push(dest);
    return dest;
  }
}

class FakeOscillator extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  started = false;
  stopped = false;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeFilter extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeBuffer {
  data: Float32Array;
  constructor(channels: number, length: number) {
    this.data = new Float32Array(length);
  }
  getChannelData() { return this.data; }
}

class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  playbackRate = new FakeParam();
  started = false;
  stopped = false;
  start() { this.started = true; }
  stop() { this.stopped = true; }
}

class FakeContext implements AudioContextLike {
  state = "suspended";
  currentTime = 0;
  destination = {};
  sampleRate = 48000;
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  filters: FakeFilter[] = [];
  buffers: FakeBuffer[] = [];
  bufferSources: FakeBufferSource[] = [];
  resumed = false;
  closed = false;
  createOscillator() {
    const o = new FakeOscillator();
    this.oscillators.push(o);
    return o;
  }
  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBiquadFilter() {
    const f = new FakeFilter();
    this.filters.push(f);
    return f;
  }
  createBuffer(channels: number, length: number) {
    const b = new FakeBuffer(channels, length);
    this.buffers.push(b);
    return b;
  }
  createBufferSource() {
    const s = new FakeBufferSource();
    this.bufferSources.push(s);
    return s;
  }
  resume() {
    this.resumed = true;
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }
}

class FakeAmbience implements AmbienceElementLike {
  loop = false;
  volume = 0;
  played = 0;
  paused = 0;
  play() { this.played++; return Promise.resolve(); }
  pause() { this.paused++; }
}

describe("driving audio", () => {
  it("maps speed to engine pitch and gain with safe clamps", () => {
    expect(enginePitchHz(0)).toBe(44);
    expect(enginePitchHz(10)).toBeCloseTo(68);
    expect(enginePitchHz(20)).toBeGreaterThan(enginePitchHz(10));
    expect(enginePitchHz(1000)).toBe(220);
    expect(enginePitchHz(-5)).toBe(44);
    expect(enginePitchHz(Number.NaN)).toBe(44);
    expect(engineGainFor(false, 20)).toBe(0);
    expect(engineGainFor(true, 0)).toBeCloseTo(0.03);
    expect(engineGainFor(true, 1000)).toBeCloseTo(0.075);
  });

  it("starts silently, builds the graph on activate and plays the bed", () => {
    const ctx = new FakeContext();
    const amb = new FakeAmbience();
    const audio = createDrivingAudio({
      ambienceUrl: "/audio/ambience-oldtown.wav",
      createContext: () => ctx,
      createAmbience: () => amb,
      autoActivate: false,
    });
    audio.update(1 / 60, true, 10);
    expect(audio.stats().active).toBe(false);
    expect(ctx.oscillators).toHaveLength(0);
    expect(audio.stats().engineGain).toBe(0);

    audio.activate();
    expect(audio.stats().active).toBe(true);
    expect(ctx.resumed).toBe(true);
    expect(ctx.oscillators).toHaveLength(4);
    expect(ctx.oscillators.every((o) => o.started)).toBe(true);
    expect(ctx.oscillators[0]!.type).toBe("sawtooth");
    expect(ctx.oscillators[1]!.type).toBe("triangle");
    expect(ctx.oscillators[2]!.type).toBe("sawtooth");
    expect(ctx.oscillators[3]!.type).toBe("square");
    const master = ctx.gains[0]!;
    expect(ctx.filters[0]!.connections).toContain(master);
    expect(master.connections).toContain(ctx.destination);
    expect(amb.loop).toBe(true);
    expect(amb.played).toBe(1);
  });

  it("tracks throttle speed in pitch/gain and silences the engine on foot", () => {
    const ctx = new FakeContext();
    const amb = new FakeAmbience();
    const audio = createDrivingAudio({
      ambienceUrl: "/audio/ambience-oldtown.wav",
      createContext: () => ctx,
      createAmbience: () => amb,
      autoActivate: false,
    });
    audio.activate();
    for (let i = 0; i < 120; i++) audio.update(1 / 60, true, 18);
    const driving = audio.stats();
    expect(driving.driving).toBe(true);
    expect(driving.pitchHz).toBeCloseTo(87.2, 5);
    expect(ctx.oscillators[0]!.frequency.value).toBeCloseTo(87.2, 5);
    expect(ctx.oscillators[1]!.frequency.value).toBeCloseTo(43.6, 5);
    expect(ctx.oscillators[2]!.frequency.value).toBeCloseTo(174.4, 5);
    expect(ctx.oscillators[3]!.frequency.value).toBeCloseTo(130.8, 5);
    expect(driving.engineGain).toBeGreaterThan(0.055);
    expect(driving.harborGain).toBe(0);
    // Both ambience beds are muted to 10% while driving.
    expect(amb.volume).toBeCloseTo(0.0085, 4);
    expect(ctx.filters[0]!.frequency.value).toBeCloseTo(686, 5);

    for (let i = 0; i < 300; i++) audio.update(1 / 60, false, 0);
    const parked = audio.stats();
    expect(parked.engineGain).toBeLessThan(0.001);
    expect(parked.pitchHz).toBe(44);
    expect(amb.volume).toBeCloseTo(0.085, 3);
  });

  it("triggers a bounded crash transient only when active and ignores bad severity", () => {
    const ctx = new FakeContext();
    const audio = createDrivingAudio({ createContext: () => ctx, autoActivate: false });
    audio.crash(1); // inactive: no nodes created
    expect(ctx.oscillators).toHaveLength(0);
    expect(audio.stats().crashes).toBe(0);
    audio.activate();
    expect(ctx.oscillators).toHaveLength(4);
    audio.crash(0.8);
    // Redesigned crash: filtered noise crunch + low sine thump, never a
    // tonal sawtooth beep.
    expect(ctx.bufferSources).toHaveLength(1);
    expect(ctx.bufferSources[0]!.started).toBe(true);
    expect(ctx.buffers[0]!.data.some((v) => Math.abs(v) > 0.01)).toBe(true);
    expect(ctx.oscillators).toHaveLength(5);
    const thump = ctx.oscillators[4]!;
    expect(thump.type).toBe("sine");
    expect(thump.frequency.value).toBeLessThan(120);
    expect(ctx.oscillators.slice(4).every((o) => o.type !== "sawtooth")).toBe(true);
    expect(audio.stats().crashes).toBe(1);
    expect(audio.stats().lastCrashSeverity).toBeCloseTo(0.8);
    audio.crash(Number.NaN);
    audio.crash(-1);
    expect(audio.stats().crashes).toBe(1);
    audio.dispose();
  });

  it("plays the recorded tyre squeal while handbraking at speed and fades it out", async () => {
    const ctx = new FakeContext();
    const buffer = new FakeBuffer(1, 4800);
    for (let i = 0; i < buffer.data.length; i++) {
      buffer.data[i] = Math.sin(i / 8) * 0.5;
    }
    const requested: string[] = [];
    const audio = createDrivingAudio({
      createContext: () => ctx,
      skidUrl: "/audio/skid-squeal.wav",
      loadSample: async (url) => {
        requested.push(url);
        return buffer;
      },
      autoActivate: false,
    });
    audio.update(1 / 60, true, 20, 0, null, 1);
    expect(audio.stats().skidGain).toBe(0);
    expect(ctx.bufferSources).toHaveLength(0);
    audio.activate();
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < 40; i++) audio.update(1 / 60, true, 20, 0, null, 1);
    const skidding = audio.stats();
    expect(skidding.skidIntensity).toBe(1);
    expect(skidding.skidGain).toBeGreaterThan(0.3);
    expect(requested).toEqual(["/audio/skid-squeal.wav"]);
    // The squeal is the recorded sample, never a synthesized buffer/filter.
    expect(ctx.buffers).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(1);
    const src = ctx.bufferSources[0]!;
    expect(src.buffer).toBe(buffer);
    expect(src.loop).toBe(true);
    expect(src.started).toBe(true);
    expect(ctx.filters.some((f) => f.type === "bandpass")).toBe(false);
    expect(src.playbackRate.value).toBeGreaterThan(0.94);
    expect(src.playbackRate.value).toBeLessThan(1.04);
    expect(ctx.gains.at(-1)!.gain.value).toBeGreaterThan(0.3);

    for (let i = 0; i < 120; i++) audio.update(1 / 60, true, 10, 0, null, 0);
    const released = audio.stats();
    expect(released.skidIntensity).toBe(0);
    expect(released.skidGain).toBeLessThan(0.005);
    expect(ctx.gains.at(-1)!.gain.value).toBeLessThan(0.005);

    // Negative control: on foot or inactive, bogus intensity stays silent.
    audio.update(1 / 60, false, 20, 0, null, 1);
    expect(audio.stats().skidIntensity).toBe(0);
    for (let i = 0; i < 60; i++) audio.update(1 / 60, true, 20, 0, null, 5);
    expect(audio.stats().skidIntensity).toBe(1);
    audio.dispose();
  });

  it("negative control: a failed squeal load stays silent and does not retry every frame", async () => {
    const ctx = new FakeContext();
    let attempts = 0;
    const audio = createDrivingAudio({
      createContext: () => ctx,
      skidUrl: "/audio/missing-squeal.wav",
      loadSample: async () => {
        attempts += 1;
        throw new Error("offline");
      },
      autoActivate: false,
    });
    audio.activate();
    for (let i = 0; i < 40; i++) audio.update(1 / 60, true, 20, 0, null, 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < 20; i++) audio.update(1 / 60, true, 20, 0, null, 1);
    expect(attempts).toBe(1);
    expect(audio.stats().skidIntensity).toBe(1);
    expect(audio.stats().skidGain).toBe(0);
    expect(ctx.bufferSources).toHaveLength(0);
    expect(ctx.buffers).toHaveLength(0);
    audio.dispose();
  });

  it("switches engine character per car audio profile", () => {
    const ctx = new FakeContext();
    const audio = createDrivingAudio({ createContext: () => ctx, autoActivate: false });
    audio.activate();
    const sports = {
      idleHz: 58, pitchPerMs: 3.1, maxHz: 330,
      gainBase: 0.032, gainPerMs: 0.0022, gainMax: 0.09,
      mainWave: "sawtooth", subWave: "triangle",
      mainGain: 1, subGain: 0.85, harmGain: 0.38, fifthGain: 0.22,
      filterBase: 380, filterPerMs: 38, filterMax: 1700,
    };
    for (let i = 0; i < 30; i++) audio.update(1 / 60, true, 25, 0, sports);
    expect(audio.stats().pitchHz).toBeCloseTo(58 + 25 * 3.1, 5);
    expect(audio.stats().engineGain).toBeGreaterThan(0.08);
    expect(ctx.filters[0]!.frequency.value).toBeGreaterThan(1200);
    const camper = {
      idleHz: 32, pitchPerMs: 1.45, maxHz: 145,
      gainBase: 0.034, gainPerMs: 0.0018, gainMax: 0.075,
      mainWave: "square", subWave: "triangle",
      mainGain: 0.9, subGain: 1.4, harmGain: 0.1, fifthGain: 0.04,
      filterBase: 220, filterPerMs: 12, filterMax: 800,
    };
    for (let i = 0; i < 30; i++) audio.update(1 / 60, true, 25, 0, camper);
    expect(audio.stats().pitchHz).toBeCloseTo(32 + 25 * 1.45, 5);
    expect(ctx.oscillators[0]!.type).toBe("square");
    expect(ctx.filters[0]!.frequency.value).toBeCloseTo(220 + 25 * 12, 5);
    audio.dispose();
  });

  it("plays a pitch-scaled sample loop and keeps the synth fallback when it fails", async () => {
    const ctx = new FakeContext();
    const requested: string[] = [];
    const buffer = new FakeBuffer(1, 4000);
    const audio = createDrivingAudio({
      createContext: () => ctx,
      sampleUrls: { "race-0": "/audio/engine-race-0.wav" },
      loadSample: async (url) => {
        requested.push(url);
        return buffer;
      },
      autoActivate: false,
    });
    audio.activate();
    expect(ctx.oscillators).toHaveLength(4);
    const profile = {
      idleHz: 48, pitchPerMs: 2.6, maxHz: 240,
      sample: "race-0", samplePitchHz: 60, sampleMix: 0.8,
    };
    audio.update(1 / 60, true, 12, 0, profile);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requested).toEqual(["/audio/engine-race-0.wav"]);
    expect(ctx.bufferSources).toHaveLength(1);
    expect(ctx.bufferSources[0]!.loop).toBe(true);
    expect(ctx.bufferSources[0]!.started).toBe(true);
    expect(ctx.bufferSources[0]!.buffer).toBe(buffer);
    let stats = audio.stats();
    expect(stats.sample).toBe("race-0");
    expect(stats.sampleReady).toBe(true);
    const pitch = 48 + 12 * 2.6;
    expect(stats.playbackRate).toBeCloseTo(pitch / 60, 5);
    expect(ctx.bufferSources[0]!.playbackRate.value).toBeCloseTo(pitch / 60, 5);
    // Sample carries 80% of the engine layer; synth layers drop to 20%.
    expect(ctx.gains[2]!.gain.value).toBeCloseTo(0.8, 5);
    expect(ctx.gains[3]!.gain.value).toBeCloseTo(0.2, 5);

    // Faster speed raises playbackRate; at the profile's max pitch it clamps.
    for (let i = 0; i < 30; i++) audio.update(1 / 60, true, 40, 0, profile);
    stats = audio.stats();
    expect(stats.playbackRate).toBeCloseTo((48 + 40 * 2.6) / 60, 5);
    expect(ctx.bufferSources[0]!.playbackRate.value).toBeCloseTo((48 + 40 * 2.6) / 60, 5);
    audio.update(1 / 60, true, 100, 0, profile);
    expect(audio.stats().playbackRate).toBeCloseTo(240 / 60, 5);
    expect(ctx.bufferSources[0]!.playbackRate.value).toBeCloseTo(4, 5);

    // Switching to a synth-only car stops the old loop and restores full synth.
    audio.update(1 / 60, true, 10, 0, { idleHz: 44, pitchPerMs: 2.4, maxHz: 220 });
    expect(ctx.bufferSources[0]!.stopped).toBe(true);
    stats = audio.stats();
    expect(stats.sampleReady).toBe(false);
    expect(stats.sample).toBeNull();
    expect(stats.playbackRate).toBe(0);
    expect(ctx.gains[3]!.gain.value).toBeCloseTo(1, 5);

    // A failed sample fetch leaves the oscillator fallback audible.
    const ctx2 = new FakeContext();
    const audio2 = createDrivingAudio({
      createContext: () => ctx2,
      sampleUrls: { "race-1": "/audio/missing.wav" },
      loadSample: async () => { throw new Error("offline"); },
      autoActivate: false,
    });
    audio2.activate();
    for (let i = 0; i < 30; i++) {
      audio2.update(1 / 60, true, 20, 0, { sample: "race-1", samplePitchHz: 60 });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(audio2.stats().sampleReady).toBe(false);
    expect(audio2.stats().engineGain).toBeGreaterThan(0.04);
    expect(ctx2.oscillators).toHaveLength(4);
    audio.dispose();
    audio2.dispose();
  });

  it("supports an electric whine profile with low standstill gain", async () => {
    const ctx = new FakeContext();
    const requested: string[] = [];
    const audio = createDrivingAudio({
      createContext: () => ctx,
      sampleUrls: { "ev-whine": "/audio/engine-ev-whine.wav" },
      loadSample: async (url) => {
        requested.push(url);
        return new FakeBuffer(1, 8000);
      },
      autoActivate: false,
    });
    const ev = {
      idleHz: 70, pitchPerMs: 5.5, maxHz: 420,
      gainBase: 0.004, gainPerMs: 0.0022, gainMax: 0.065,
      mainWave: "sine", subWave: "sine",
      sample: "ev-whine", samplePitchHz: 180, sampleMix: 0.92, ev: true,
    };
    audio.update(1 / 60, true, 0, 0, ev); // profile learned before activation
    audio.activate();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requested).toEqual(["/audio/engine-ev-whine.wav"]);
    expect(ctx.bufferSources).toHaveLength(1);
    const stats = audio.stats();
    expect(stats.electric).toBe(true);
    expect(stats.sampleReady).toBe(true);
    expect(stats.playbackRate).toBeCloseTo(70 / 180, 5);
    expect(stats.engineGain).toBeLessThan(0.006);
    for (let i = 0; i < 120; i++) audio.update(1 / 60, true, 25, 0, ev);
    const moving = audio.stats();
    expect(moving.engineGain).toBeGreaterThan(0.05);
    expect(moving.playbackRate).toBeCloseTo((70 + 25 * 5.5) / 180, 5);
    audio.dispose();
  });

  it("negative control: missing audio hardware stays silent without throwing", () => {
    const audio = createDrivingAudio({
      createContext: () => { throw new Error("no audio device"); },
      autoActivate: false,
    });
    expect(() => audio.activate()).not.toThrow();
    audio.update(0.016, true, 20);
    expect(audio.stats().active).toBe(false);
    expect(audio.stats().engineGain).toBe(0);
    expect(audio.stats().pitchHz).toBeCloseTo(92);
  });

  it("dispose stops oscillators, pauses ambience and is idempotent", () => {
    const ctx = new FakeContext();
    const amb = new FakeAmbience();
    const audio = createDrivingAudio({
      ambienceUrl: "/audio/ambience-oldtown.wav",
      createContext: () => ctx,
      createAmbience: () => amb,
      autoActivate: false,
    });
    audio.activate();
    audio.dispose();
    expect(ctx.oscillators.every((o) => o.stopped)).toBe(true);
    expect(ctx.closed).toBe(true);
    expect(amb.paused).toBe(1);
    expect(audio.stats().active).toBe(false);
    expect(() => audio.dispose()).not.toThrow();
    expect(audio.stats().contextState).toBe("none");
  });

  it("negative control: ambience failure does not block the engine loop", () => {
    const ctx = new FakeContext();
    const audio = createDrivingAudio({
      ambienceUrl: "/missing.wav",
      createContext: () => ctx,
      createAmbience: () => { throw new Error("decode failed"); },
      autoActivate: false,
    });
    audio.activate();
    expect(audio.stats().active).toBe(true);
    expect(ctx.oscillators).toHaveLength(4);
  });

  it("fades the harbor/crowd bed in near lively hotspots", () => {
    const ctx = new FakeContext();
    const amb = new FakeAmbience();
    const harbor = new FakeAmbience();
    const audio = createDrivingAudio({
      ambienceUrl: "/audio/ambience-oldtown.wav",
      harborUrl: "/audio/ambience-harbor.wav",
      createContext: () => ctx,
      createAmbience: (url) =>
        url.includes("harbor") ? harbor : amb,
      autoActivate: false,
    });
    audio.activate();
    expect(harbor.loop).toBe(true);
    expect(harbor.played).toBe(1);
    for (let i = 0; i < 240; i++) audio.update(1 / 60, false, 0, 1);
    const near = audio.stats();
    expect(near.harborProximity).toBe(1);
    expect(near.harborGain).toBeCloseTo(0.11, 2);
    expect(near.ambienceGain).toBeLessThan(0.03);
    expect(harbor.volume).toBeCloseTo(0.11, 2);
    expect(amb.volume).toBeCloseTo(near.ambienceGain, 2);
    for (let i = 0; i < 240; i++) audio.update(1 / 60, false, 0, 0);
    expect(audio.stats().harborGain).toBeLessThan(0.001);
    expect(harbor.volume).toBeLessThan(0.001);
    expect(audio.stats().ambienceGain).toBeCloseTo(0.085, 3);
    audio.update(1 / 60, false, 0, Number.NaN);
    expect(audio.stats().harborProximity).toBe(0);
    // In the car both beds drop to 10% so the engine dominates.
    for (let i = 0; i < 240; i++) audio.update(1 / 60, true, 12, 1);
    const inCar = audio.stats();
    expect(inCar.harborGain).toBeCloseTo(0.011, 3);
    expect(inCar.ambienceGain).toBeCloseTo(0.002975, 4);
    expect(inCar.engineGain).toBeGreaterThan(0.04);
    audio.dispose();
    expect(harbor.paused).toBe(1);
    expect(amb.paused).toBe(1);
  });
});
