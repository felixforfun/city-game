/** Driving feel: a recorded engine loop (pitch-scaled by the car's audio
 * profile) layered over a synthesized oscillator fallback whose pitch,
 * waveform, harmonics and filter also track the profile and forward speed,
 * a recorded CC0 tyre-squeal loop for handbrake skids, plus one ledgered CC0
 * ambience bed. Audio starts on the first user gesture (browser autoplay
 * policy) and degrades silently when WebAudio, an audio sample or the
 * ambience file is unavailable (tests, headless checks). */

import type { ResolvedVehicleAudioProfile, VehicleAudioProfile } from "../vehicles/vehicle-def";

/** Vite-visible URLs for recorded / synthesized engine loops. Keys match
 * `audio.sample` in engine/assets/vehicles/*.json. */
export const ENGINE_SAMPLE_URLS: Readonly<Record<string, string>> = {
  "race-0": new URL("../../assets/audio/engine-race-0.wav", import.meta.url).href,
  "race-1": new URL("../../assets/audio/engine-race-1.wav", import.meta.url).href,
  "race-2": new URL("../../assets/audio/engine-race-2.wav", import.meta.url).href,
  "race-3": new URL("../../assets/audio/engine-race-3.wav", import.meta.url).href,
  "race-4": new URL("../../assets/audio/engine-race-4.wav", import.meta.url).href,
  "race-5": new URL("../../assets/audio/engine-race-5.wav", import.meta.url).href,
  "flat6": new URL("../../assets/audio/engine-flat6.wav", import.meta.url).href,
  "heavy": new URL("../../assets/audio/engine-heavy.wav", import.meta.url).href,
  "ev-whine": new URL("../../assets/audio/engine-ev-whine.wav", import.meta.url).href,
};

/** Recorded CC0 tyre-squeal loop (audible-edge, "Chrysler LHS tire squeal 04"). */
export const SKID_SAMPLE_URL = new URL("../../assets/audio/skid-squeal.wav", import.meta.url).href;

const SAMPLE_RATE_MIN = 0.2;
const SAMPLE_RATE_MAX = 4.5;

function samplePlaybackRate(pitchHz: number, samplePitchHz: number): number {
  const native = Number.isFinite(samplePitchHz) && samplePitchHz > 0 ? samplePitchHz : 60;
  return Math.min(SAMPLE_RATE_MAX, Math.max(SAMPLE_RATE_MIN, pitchHz / native));
}

async function defaultLoadSample(
  url: string, ctx: AudioContextLike,
): Promise<AudioBufferLike> {
  if (typeof fetch !== "function" || !ctx.decodeAudioData) {
    throw new Error("engine sample loading unavailable");
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`engine sample HTTP ${res.status}`);
  return await ctx.decodeAudioData(await res.arrayBuffer());
}

interface ParamLike {
  value: number;
  setTargetAtTime?: (value: number, startTime: number, timeConstant: number) => void;
  setValueAtTime?: (value: number, startTime: number) => void;
  exponentialRampToValueAtTime?: (value: number, endTime: number) => void;
}

interface OscillatorLike {
  type: string;
  frequency: ParamLike;
  connect(dest: unknown): unknown;
  start(when?: number): void;
  stop(when?: number): void;
}

interface GainLike {
  gain: ParamLike;
  connect(dest: unknown): unknown;
}

interface FilterLike {
  type: string;
  frequency: ParamLike;
  Q: ParamLike;
  connect(dest: unknown): unknown;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceLike {
  buffer: AudioBufferLike | null;
  loop?: boolean;
  playbackRate?: ParamLike;
  connect(dest: unknown): unknown;
  start(when?: number): void;
  stop?(when?: number): void;
}

export interface AudioContextLike {
  state: string;
  currentTime: number;
  destination: unknown;
  /** Sample rate for synthesized noise buffers (defaults to 44100). */
  sampleRate?: number;
  resume?: () => Promise<void>;
  close?: () => Promise<void>;
  createOscillator: () => OscillatorLike;
  createGain: () => GainLike;
  createBiquadFilter: () => FilterLike;
  /** Present on real WebAudio contexts; optional for tiny test fakes. */
  createBuffer?: (
    channels: number, length: number, sampleRate: number,
  ) => AudioBufferLike;
  createBufferSource?: () => BufferSourceLike;
  /** Present on real WebAudio contexts; used to decode engine sample loops. */
  decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBufferLike>;
}

export interface AmbienceElementLike {
  loop: boolean;
  volume: number;
  play: () => Promise<void> | void;
  pause: () => void;
}

export interface DrivingAudioStats {
  active: boolean;
  driving: boolean;
  speedMs: number;
  pitchHz: number;
  engineGain: number;
  ambienceGain: number;
  harborGain: number;
  harborProximity: number;
  contextState: string;
  /** Crash transients triggered since activation. */
  crashes: number;
  lastCrashSeverity: number;
  /** Recorded engine-loop key selected by the current profile, if any. */
  sample: string | null;
  sampleReady: boolean;
  /** Current sample playbackRate (0 when the profile has no sample loop). */
  playbackRate: number;
  electric: boolean;
  /** Requested handbrake skid intensity 0..1 (0 when not skidding). */
  skidIntensity: number;
  /** Smoothed tyre-squeal gain; silent at standstill / when inactive. */
  skidGain: number;
}

/** Legacy compact-car defaults; every car definition may override any field
 * through its `audio` block. */
export const DEFAULT_VEHICLE_AUDIO: ResolvedVehicleAudioProfile = {
  idleHz: 44,
  pitchPerMs: 2.4,
  maxHz: 220,
  gainBase: 0.03,
  gainPerMs: 0.0018,
  gainMax: 0.075,
  mainWave: "sawtooth",
  subWave: "triangle",
  mainGain: 1,
  subGain: 1,
  harmGain: 0.22,
  fifthGain: 0.12,
  filterBase: 290,
  filterPerMs: 22,
  filterMax: 1400,
  sample: null,
  samplePitchHz: 60,
  sampleMix: 0.8,
  ev: false,
};

const AUDIO_NUMERIC_KEYS = [
  "idleHz", "pitchPerMs", "maxHz", "gainBase", "gainPerMs", "gainMax",
  "mainGain", "subGain", "harmGain", "fifthGain",
  "filterBase", "filterPerMs", "filterMax",
] as const;

/** Partial JSON profile or an already-resolved profile (sample: null allowed). */
export type VehicleAudioInput =
  Partial<Omit<VehicleAudioProfile, "sample">> & { sample?: string | null };

/** Fill a vehicle's partial profile with safe defaults. */
export function resolveVehicleAudioProfile(
  profile?: VehicleAudioInput | null,
): ResolvedVehicleAudioProfile {
  if (!profile) return { ...DEFAULT_VEHICLE_AUDIO };
  const out: ResolvedVehicleAudioProfile = { ...DEFAULT_VEHICLE_AUDIO };
  for (const key of AUDIO_NUMERIC_KEYS) {
    const v = profile[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[key] = v;
  }
  if (typeof profile.mainWave === "string" && profile.mainWave.length > 0) {
    out.mainWave = profile.mainWave;
  }
  if (typeof profile.subWave === "string" && profile.subWave.length > 0) {
    out.subWave = profile.subWave;
  }
  if (typeof profile.samplePitchHz === "number" &&
      Number.isFinite(profile.samplePitchHz) && profile.samplePitchHz > 0) {
    out.samplePitchHz = profile.samplePitchHz;
  }
  if (typeof profile.sampleMix === "number" &&
      Number.isFinite(profile.sampleMix) && profile.sampleMix >= 0 && profile.sampleMix <= 1) {
    out.sampleMix = profile.sampleMix;
  }
  if (typeof profile.sample === "string" && profile.sample.length > 0) {
    out.sample = profile.sample;
  }
  if (typeof profile.ev === "boolean") out.ev = profile.ev;
  return out;
}

/** Engine pitch in Hz for a forward speed; clamped so reverse/teleports
 * cannot drive the oscillator out of audible range. */
export function enginePitchHz(
  speedMs: number,
  profile?: VehicleAudioInput | null,
): number {
  const p = resolveVehicleAudioProfile(profile);
  const s = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  return Math.min(p.maxHz, p.idleHz + s * p.pitchPerMs);
}

/** Engine loop gain: silent when on foot, proportional to speed when driven. */
export function engineGainFor(
  driving: boolean,
  speedMs: number,
  profile?: VehicleAudioInput | null,
): number {
  if (!driving) return 0;
  const p = resolveVehicleAudioProfile(profile);
  const s = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  return Math.min(p.gainMax, p.gainBase + s * p.gainPerMs);
}

export interface DrivingAudioOptions {
  /** Ambience bed URL; when omitted the bed is skipped. */
  ambienceUrl?: string;
  /** Lively harbor/crowd ambience bed; fades in near lively hotspots. */
  harborUrl?: string;
  /** Injectable for hermetic tests. */
  createContext?: () => AudioContextLike;
  createAmbience?: (url: string) => AmbienceElementLike;
  /** Injectable engine-loop loader for hermetic tests. */
  loadSample?: (url: string, ctx: AudioContextLike) => Promise<AudioBufferLike>;
  /** Override sample-loop URL lookup (defaults to ENGINE_SAMPLE_URLS). */
  sampleUrls?: Readonly<Record<string, string>>;
  /** Override the recorded handbrake-squeal URL (defaults to SKID_SAMPLE_URL). */
  skidUrl?: string;
  /** Attach first-gesture listeners automatically (browser default). */
  autoActivate?: boolean;
}

export interface DrivingAudio {
  activate(): void;
  update(
    dt: number,
    driving: boolean,
    speedMs: number,
    harborProximity?: number,
    audioProfile?: VehicleAudioInput | null,
    /** 0..1 locked-rear handbrake skid intensity (optional). */
    skidIntensity?: number,
  ): void;
  /** Trigger a short metal-crunch/thump transient; severity is 0..1. */
  crash(severity: number): void;
  stats(): DrivingAudioStats;
  dispose(): void;
}

const PITCH_TC = 0.06;
const GAIN_TC = 0.08;

function defaultCreateContext(): AudioContextLike {
  const Ctor = (globalThis as unknown as { AudioContext?: new () => AudioContextLike }).AudioContext;
  if (!Ctor) throw new Error("WebAudio unavailable");
  return new Ctor();
}

function defaultCreateAmbience(url: string): AmbienceElementLike {
  const AudioCtor = (globalThis as unknown as {
    Audio?: new (src: string) => AmbienceElementLike;
  }).Audio;
  if (!AudioCtor) throw new Error("HTMLAudioElement unavailable");
  return new AudioCtor(url);
}

/** One-pole smoothed noise burst: a noisy crunch instead of a tonal beep. */
function fillCrunchNoise(data: Float32Array, severity: number): void {
  let seed = (0x9e3779b9 ^ Math.floor(severity * 100003)) >>> 0;
  let smooth = 0;
  const n = data.length;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    // Low-passed white noise has more body than hiss; the decay makes it a
    // single impact rather than a sustained wash.
    smooth += (white - smooth) * (0.32 + 0.28 * severity);
    const t = i / Math.max(1, n - 1);
    data[i] = smooth * Math.pow(1 - t, 2.4);
  }
}

export function createDrivingAudio(opts: DrivingAudioOptions = {}): DrivingAudio {
  const createContext = opts.createContext ?? defaultCreateContext;
  const createAmbience = opts.createAmbience ?? defaultCreateAmbience;
  const loadSample = opts.loadSample ?? defaultLoadSample;
  const sampleUrls = opts.sampleUrls ?? ENGINE_SAMPLE_URLS;
  const skidUrl = opts.skidUrl ?? SKID_SAMPLE_URL;
  const autoActivate = opts.autoActivate !== false;

  let ctx: AudioContextLike | null = null;
  let master: GainLike | null = null;
  let filter: FilterLike | null = null;
  let engineGainNode: GainLike | null = null;
  let sampleGainNode: GainLike | null = null;
  let mainGainNode: GainLike | null = null;
  let subGainNode: GainLike | null = null;
  let harmGainNode: GainLike | null = null;
  let fifthGainNode: GainLike | null = null;
  let oscMain: OscillatorLike | null = null;
  let oscSub: OscillatorLike | null = null;
  let oscHarm: OscillatorLike | null = null;
  let oscFifth: OscillatorLike | null = null;
  let sampleSource: BufferSourceLike | null = null;
  let skidSource: BufferSourceLike | null = null;
  let skidGainNode: GainLike | null = null;
  let skidSample: AudioBufferLike | null = null;
  let skidLoadStarted = false;
  let skidLevel = 0;
  let skidGain = 0;
  let sampleReadyKey: string | null = null;
  let sampleRequest = 0;
  let playbackRate = 0;
  const sampleCache = new Map<string, AudioBufferLike>();
  let ambience: AmbienceElementLike | null = null;
  let ambienceHarbor: AmbienceElementLike | null = null;
  let active = false;
  let disposed = false;
  let driving = false;
  let speedMs = 0;
  let harborProximity = 0;
  let engineGain = 0;
  let ambienceGain = 0;
  let harborGain = 0;
  let crashes = 0;
  let lastCrashSeverity = 0;
  let profile: ResolvedVehicleAudioProfile = resolveVehicleAudioProfile();
  let lastAudioProfileKey: string | null = null;

  const setParam = (param: ParamLike | undefined, value: number, tc: number) => {
    if (!param) return;
    if (param.setTargetAtTime && ctx) {
      param.setTargetAtTime(value, ctx.currentTime, tc);
    } else {
      param.value = value;
    }
  };

  const onGesture = () => {
    if (!active) {
      api.activate();
      return;
    }
    // A non-trusted or rejected first gesture can leave the context
    // suspended: retry on later gestures until it is actually running.
    if (ctx && ctx.state !== "running") {
      void ctx.resume?.().catch(() => {});
    }
  };
  const listeners: Array<[string, EventListener]> = [];
  const listen = (target: EventTarget | undefined, name: string) => {
    if (!target) return;
    target.addEventListener(name, onGesture as EventListener, { passive: true });
    listeners.push([name, onGesture as EventListener]);
  };

  const applyProfileToGraph = (immediate: boolean) => {
    if (!active || !ctx) return;
    if (oscMain) oscMain.type = profile.mainWave;
    if (oscSub) oscSub.type = profile.subWave;
    const tc = immediate ? 0 : 0.04;
    const sampleActive = sampleReadyKey !== null && sampleSource !== null;
    const synthScale = sampleActive ? Math.max(0, 1 - profile.sampleMix) : 1;
    setParam(mainGainNode?.gain, profile.mainGain * synthScale, tc);
    setParam(subGainNode?.gain, profile.subGain * synthScale, tc);
    setParam(harmGainNode?.gain, profile.harmGain * synthScale, tc);
    setParam(fifthGainNode?.gain, profile.fifthGain * synthScale, tc);
    setParam(sampleGainNode?.gain, sampleActive ? profile.sampleMix : 0, tc);
  };

  const stopSampleSource = () => {
    const src = sampleSource;
    sampleSource = null;
    sampleReadyKey = null;
    if (src) {
      try { src.stop?.(); } catch { /* already stopped */ }
    }
    if (sampleGainNode) setParam(sampleGainNode.gain, 0, 0.02);
  };

  const startSampleSource = (key: string, buffer: AudioBufferLike) => {
    if (!ctx || !sampleGainNode || !ctx.createBufferSource) return;
    stopSampleSource();
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(sampleGainNode);
      const rate = samplePlaybackRate(
        enginePitchHz(speedMs, profile), profile.samplePitchHz,
      );
      playbackRate = rate;
      if (src.playbackRate) {
        if (src.playbackRate.setValueAtTime) {
          src.playbackRate.setValueAtTime(rate, ctx.currentTime);
        } else {
          src.playbackRate.value = rate;
        }
      }
      src.start();
      sampleSource = src;
      sampleReadyKey = key;
      applyProfileToGraph(false);
    } catch {
      sampleSource = null;
      sampleReadyKey = null;
    }
  };

  const syncSample = () => {
    const key = profile.sample;
    sampleRequest += 1;
    const token = sampleRequest;
    if (!key || !ctx) {
      stopSampleSource();
      applyProfileToGraph(false);
      return;
    }
    const url = sampleUrls[key];
    if (!url) {
      stopSampleSource();
      applyProfileToGraph(false);
      return;
    }
    const cached = sampleCache.get(key);
    if (cached) {
      startSampleSource(key, cached);
      return;
    }
    stopSampleSource();
    applyProfileToGraph(false);
    const currentCtx = ctx;
    void Promise.resolve()
      .then(() => loadSample(url, currentCtx))
      .then((buffer) => {
        if (!buffer) return;
        sampleCache.set(key, buffer);
        if (!active || disposed || token !== sampleRequest || profile.sample !== key) return;
        if (!ctx || !sampleGainNode) return;
        startSampleSource(key, buffer);
      })
      .catch(() => { /* keep the synthesized fallback audible */ });
  };

  const startSkidSource = (buffer: AudioBufferLike) => {
    if (!ctx || !master || skidSource) return;
    try {
      const src = ctx.createBufferSource!();
      src.buffer = buffer;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(master);
      if (src.playbackRate) src.playbackRate.value = 1;
      src.start();
      skidSource = src;
      skidGainNode = gain;
    } catch {
      skidSource = null;
      skidGainNode = null;
    }
  };

  const ensureSkidGraph = () => {
    if (!ctx || !master || skidSource) return;
    if (skidSample) {
      startSkidSource(skidSample);
      return;
    }
    if (skidLoadStarted || !ctx.createBufferSource) return;
    skidLoadStarted = true;
    const currentCtx = ctx;
    void Promise.resolve()
      .then(() => loadSample(skidUrl, currentCtx))
      .then((buffer) => {
        if (!buffer || !active || disposed || ctx !== currentCtx) return;
        skidSample = buffer;
        if (skidLevel > 0) startSkidSource(buffer);
      })
      .catch(() => { /* no recorded squeal: stay silent rather than synth beep */ });
  };

  const activate = () => {
    if (active || disposed) return;
    try {
      ctx = createContext();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);

      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = profile.filterBase;
      filter.Q.value = 0.8;
      filter.connect(master);

      engineGainNode = ctx.createGain();
      engineGainNode.gain.value = 0;
      engineGainNode.connect(filter);

      sampleGainNode = ctx.createGain();
      sampleGainNode.gain.value = 0;
      sampleGainNode.connect(engineGainNode);

      const p0 = enginePitchHz(speedMs, profile);
      mainGainNode = ctx.createGain();
      mainGainNode.gain.value = profile.mainGain;
      mainGainNode.connect(engineGainNode);
      oscMain = ctx.createOscillator();
      oscMain.type = profile.mainWave;
      oscMain.frequency.value = p0;
      oscMain.connect(mainGainNode);
      oscMain.start();

      subGainNode = ctx.createGain();
      subGainNode.gain.value = profile.subGain;
      subGainNode.connect(engineGainNode);
      oscSub = ctx.createOscillator();
      oscSub.type = profile.subWave;
      oscSub.frequency.value = p0 * 0.5;
      oscSub.connect(subGainNode);
      oscSub.start();

      // Brighter octave/fifth layers give each engine a distinct character;
      // their levels come from the car's audio profile.
      harmGainNode = ctx.createGain();
      harmGainNode.gain.value = profile.harmGain;
      harmGainNode.connect(engineGainNode);
      oscHarm = ctx.createOscillator();
      oscHarm.type = "sawtooth";
      oscHarm.frequency.value = p0 * 2;
      oscHarm.connect(harmGainNode);
      oscHarm.start();

      fifthGainNode = ctx.createGain();
      fifthGainNode.gain.value = profile.fifthGain;
      fifthGainNode.connect(engineGainNode);
      oscFifth = ctx.createOscillator();
      oscFifth.type = "square";
      oscFifth.frequency.value = p0 * 1.5;
      oscFifth.connect(fifthGainNode);
      oscFifth.start();

      if (opts.ambienceUrl) {
        try {
          ambience = createAmbience(opts.ambienceUrl);
          ambience.loop = true;
          ambience.volume = 0;
          void Promise.resolve(ambience.play()).catch(() => {});
        } catch {
          ambience = null;
        }
      }
      if (opts.harborUrl) {
        try {
          ambienceHarbor = createAmbience(opts.harborUrl);
          ambienceHarbor.loop = true;
          ambienceHarbor.volume = 0;
          void Promise.resolve(ambienceHarbor.play()).catch(() => {});
        } catch {
          ambienceHarbor = null;
        }
      }
      void ctx.resume?.().catch(() => {});
      active = true;
      syncSample();
      applyProfileToGraph(true);
      applyParams(0.016, true);
    } catch {
      // No audio hardware / blocked context: keep the game silent.
      active = false;
      ctx = null;
      master = null;
      filter = null;
      engineGainNode = null;
      sampleGainNode = null;
      mainGainNode = null;
      subGainNode = null;
      harmGainNode = null;
      fifthGainNode = null;
      oscMain = null;
      oscSub = null;
      oscHarm = null;
      oscFifth = null;
      sampleSource = null;
      skidSource = null;
      skidGainNode = null;
      skidSample = null;
      skidLoadStarted = false;
      skidGain = 0;
      sampleReadyKey = null;
      sampleRequest += 1;
      ambience = null;
      ambienceHarbor = null;
    }
  };

  const applyParams = (dt: number, immediate: boolean) => {
    const targetPitch = enginePitchHz(speedMs, profile);
    const targetEngine = engineGainFor(driving, speedMs, profile);
    const targetRate = profile.sample
      ? samplePlaybackRate(targetPitch, profile.samplePitchHz)
      : 0;
    playbackRate = targetRate;
    // On foot the old-town bed is gentle and the harbor bed fades in near
    // the water; inside the car both ambience beds are strongly muted so
    // the engine dominates.
    const carMute = driving ? 0.1 : 1;
    const baseAmb = 0.085;
    const live = ambienceHarbor ? harborProximity : 0;
    const targetAmb = baseAmb * (1 - 0.65 * live) * carMute;
    const targetHarbor = ambienceHarbor ? 0.11 * live * carMute : 0;
    const targetSkid = driving && active ? skidLevel * 0.42 : 0;
    if (!active || !ctx) {
      // No audio graph yet: report silent gains, keep pitch stats current.
      engineGain = 0;
      ambienceGain = 0;
      harborGain = 0;
      skidGain = 0;
      return;
    }
    if (targetSkid > 0.001) ensureSkidGraph();
    const k = immediate ? 1 : 1 - Math.exp(-Math.max(0, dt) / GAIN_TC);
    engineGain += (targetEngine - engineGain) * k;
    ambienceGain += (targetAmb - ambienceGain) * k;
    harborGain += (targetHarbor - harborGain) * k;
    if (skidGainNode) {
      const kSkid = immediate ? 1 : 1 - Math.exp(-Math.max(0, dt) / 0.055);
      skidGain += (targetSkid - skidGain) * kSkid;
      setParam(skidGainNode.gain, skidGain, 0.045);
      // Subtle speed-related pitch lift on the recorded squeal.
      setParam(skidSource?.playbackRate, 0.94 + Math.min(1, speedMs / 28) * 0.10, 0.12);
    } else {
      skidGain = 0;
    }
    setParam(oscMain?.frequency, targetPitch, PITCH_TC);
    setParam(oscSub?.frequency, targetPitch * 0.5, PITCH_TC);
    setParam(oscHarm?.frequency, targetPitch * 2, PITCH_TC);
    setParam(oscFifth?.frequency, targetPitch * 1.5, PITCH_TC);
    if (sampleSource?.playbackRate) {
      setParam(sampleSource.playbackRate, targetRate, PITCH_TC);
    }
    setParam(engineGainNode?.gain, engineGain, GAIN_TC);
    const cutoff = Math.min(
      profile.filterMax,
      profile.filterBase + Math.max(0, speedMs) * profile.filterPerMs + live * 120,
    );
    setParam(filter?.frequency, cutoff, 0.1);
    if (ambience) ambience.volume = Math.max(0, Math.min(1, ambienceGain));
    if (ambienceHarbor) {
      ambienceHarbor.volume = Math.max(0, Math.min(1, harborGain));
    }
  };

  const api: DrivingAudio = {
    activate,
    update(
      dt, isDriving, speed, nextHarborProximity = 0, audioProfile = null,
      nextSkidIntensity = 0,
    ) {
      driving = isDriving;
      speedMs = Number.isFinite(speed) ? Math.max(0, speed) : 0;
      harborProximity = Number.isFinite(nextHarborProximity)
        ? Math.max(0, Math.min(1, nextHarborProximity))
        : 0;
      skidLevel = isDriving && Number.isFinite(nextSkidIntensity)
        ? Math.max(0, Math.min(1, nextSkidIntensity))
        : 0;
      if (audioProfile) {
        const nextKey = JSON.stringify(audioProfile);
        if (nextKey !== lastAudioProfileKey) {
          lastAudioProfileKey = nextKey;
          profile = resolveVehicleAudioProfile(audioProfile);
          if (active) {
            applyProfileToGraph(true);
            syncSample();
          }
        }
      }
      applyParams(dt, false);
    },
    crash(severity) {
      const s = Number.isFinite(severity) ? Math.max(0, Math.min(1, severity)) : 0;
      if (!active || !ctx || !master || s <= 0) return;
      crashes += 1;
      lastCrashSeverity = s;
      const now = ctx.currentTime;
      // One short crunch bus per crash: a deep body thump plus a filtered
      // noise burst for sheet-metal crunch. No tonal beep.
      let bus: unknown = master;
      try {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = Math.min(6500, 700 + 2600 * s);
        lp.Q.value = 0.7;
        lp.connect(master);
        bus = lp;
      } catch {
        /* keep the master bus fallback */
      }
      const thumpDur = 0.24 + 0.14 * s;
      try {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = 76 + 28 * s;
        const g = ctx.createGain();
        g.gain.value = 0;
        osc.connect(g);
        g.connect(bus);
        if (osc.frequency.setValueAtTime) {
          osc.frequency.setValueAtTime(76 + 28 * s, now);
        }
        if (osc.frequency.exponentialRampToValueAtTime) {
          osc.frequency.exponentialRampToValueAtTime(34, now + thumpDur);
        }
        if (g.gain.setValueAtTime && g.gain.exponentialRampToValueAtTime) {
          g.gain.setValueAtTime(0.0001, now);
          g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.46 * s), now + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, now + thumpDur);
        } else {
          g.gain.value = 0.46 * s;
        }
        osc.start(now);
        osc.stop(now + thumpDur + 0.02);
      } catch {
        /* thump node failed: keep the rest of the game audio alive */
      }
      if (ctx.createBuffer && ctx.createBufferSource) {
        try {
          const sr = ctx.sampleRate && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
          const dur = 0.26 + 0.2 * s;
          const length = Math.max(1, Math.ceil(sr * dur));
          const buffer = ctx.createBuffer(1, length, sr);
          fillCrunchNoise(buffer.getChannelData(0), s);
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          if (src.playbackRate?.setValueAtTime) {
            src.playbackRate.setValueAtTime(0.85 + 0.45 * s, now);
          } else if (src.playbackRate) {
            src.playbackRate.value = 0.85 + 0.45 * s;
          }
          const g = ctx.createGain();
          g.gain.value = 0;
          src.connect(g);
          g.connect(bus);
          if (g.gain.setValueAtTime && g.gain.exponentialRampToValueAtTime) {
            g.gain.setValueAtTime(0.0001, now);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.62 * s), now + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
          } else {
            g.gain.value = 0.62 * s;
          }
          src.start(now);
          src.stop?.(now + dur + 0.02);
        } catch {
          /* noise source failed: low thump still plays */
        }
      }
    },
    stats() {
      return {
        active,
        driving,
        speedMs,
        pitchHz: enginePitchHz(speedMs, profile),
        engineGain,
        ambienceGain,
        harborGain,
        harborProximity,
        contextState: ctx?.state ?? "none",
        crashes,
        lastCrashSeverity,
        sample: profile.sample,
        sampleReady: sampleReadyKey !== null && sampleSource !== null,
        playbackRate,
        electric: profile.ev,
        skidIntensity: skidLevel,
        skidGain,
      };
    },
    dispose() {
      disposed = true;
      const win = globalThis as unknown as Window | undefined;
      if (win && typeof win.removeEventListener === "function") {
        for (const [name, fn] of listeners) win.removeEventListener(name, fn);
      }
      listeners.length = 0;
      try {
        oscMain?.stop();
        oscSub?.stop();
        oscHarm?.stop();
        oscFifth?.stop();
        sampleSource?.stop?.();
        skidSource?.stop?.();
        void ctx?.close?.().catch(() => {});
      } catch {
        /* already stopped */
      }
      try {
        ambience?.pause();
        ambienceHarbor?.pause();
      } catch {
        /* ignore */
      }
      active = false;
      ctx = null;
      ambience = null;
      ambienceHarbor = null;
      oscMain = null;
      oscSub = null;
      oscHarm = null;
      oscFifth = null;
      sampleSource = null;
      skidSource = null;
      skidGainNode = null;
      skidSample = null;
      skidLoadStarted = false;
      skidGain = 0;
      skidLevel = 0;
      sampleReadyKey = null;
      sampleRequest += 1;
      playbackRate = 0;
      engineGainNode = null;
      sampleGainNode = null;
      mainGainNode = null;
      subGainNode = null;
      harmGainNode = null;
      fifthGainNode = null;
      filter = null;
      master = null;
    },
  };

  if (autoActivate) {
    const win = globalThis as unknown as Window | undefined;
    if (win && typeof win.addEventListener === "function") {
      for (const name of ["pointerdown", "keydown", "touchstart"]) listen(win, name);
    }
  }
  return api;
}
