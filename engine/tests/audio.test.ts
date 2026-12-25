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

class FakeContext implements AudioContextLike {
  state = "suspended";
  currentTime = 0;
  destination = {};
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  filters: FakeFilter[] = [];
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
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.oscillators.every((o) => o.started)).toBe(true);
    expect(ctx.oscillators[0]!.type).toBe("sawtooth");
    expect(ctx.oscillators[1]!.type).toBe("triangle");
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
    expect(driving.engineGain).toBeGreaterThan(0.055);
    expect(amb.volume).toBeCloseTo(0.085, 2);
    expect(ctx.filters[0]!.frequency.value).toBeCloseTo(608, 5);

    for (let i = 0; i < 300; i++) audio.update(1 / 60, false, 0);
    const parked = audio.stats();
    expect(parked.engineGain).toBeLessThan(0.001);
    expect(parked.pitchHz).toBe(44);
    expect(amb.volume).toBeCloseTo(0.12, 2);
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
    expect(ctx.oscillators).toHaveLength(2);
  });
});
