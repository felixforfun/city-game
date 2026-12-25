/** A5.10-thin driving feel: a synthesized engine loop whose pitch tracks
 * forward speed, plus one ledgered CC0 ambience bed. Audio starts on the
 * first user gesture (browser autoplay policy) and degrades silently when
 * WebAudio or the audio file is unavailable (tests, headless checks). */

interface ParamLike {
  value: number;
  setTargetAtTime?: (value: number, startTime: number, timeConstant: number) => void;
}

interface OscillatorLike {
  type: string;
  frequency: ParamLike;
  connect(dest: unknown): unknown;
  start(): void;
  stop(): void;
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

export interface AudioContextLike {
  state: string;
  currentTime: number;
  destination: unknown;
  resume?: () => Promise<void>;
  close?: () => Promise<void>;
  createOscillator: () => OscillatorLike;
  createGain: () => GainLike;
  createBiquadFilter: () => FilterLike;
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
  contextState: string;
}

/** Engine pitch in Hz for a forward speed; clamped so reverse/teleports
 * cannot drive the oscillator out of audible range. */
export function enginePitchHz(speedMs: number): number {
  const s = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  return Math.min(220, 44 + s * 2.4);
}

/** Engine loop gain: silent when on foot, proportional to speed when driven. */
export function engineGainFor(driving: boolean, speedMs: number): number {
  if (!driving) return 0;
  const s = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  return Math.min(0.075, 0.03 + s * 0.0018);
}

export interface DrivingAudioOptions {
  /** Ambience bed URL; when omitted the bed is skipped. */
  ambienceUrl?: string;
  /** Injectable for hermetic tests. */
  createContext?: () => AudioContextLike;
  createAmbience?: (url: string) => AmbienceElementLike;
  /** Attach first-gesture listeners automatically (browser default). */
  autoActivate?: boolean;
}

export interface DrivingAudio {
  activate(): void;
  update(dt: number, driving: boolean, speedMs: number): void;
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

export function createDrivingAudio(opts: DrivingAudioOptions = {}): DrivingAudio {
  const createContext = opts.createContext ?? defaultCreateContext;
  const createAmbience = opts.createAmbience ?? defaultCreateAmbience;
  const autoActivate = opts.autoActivate !== false;

  let ctx: AudioContextLike | null = null;
  let master: GainLike | null = null;
  let filter: FilterLike | null = null;
  let engineGainNode: GainLike | null = null;
  let oscMain: OscillatorLike | null = null;
  let oscSub: OscillatorLike | null = null;
  let ambience: AmbienceElementLike | null = null;
  let active = false;
  let disposed = false;
  let driving = false;
  let speedMs = 0;
  let engineGain = 0;
  let ambienceGain = 0;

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

  const activate = () => {
    if (active || disposed) return;
    try {
      ctx = createContext();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);

      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      filter.Q.value = 0.8;
      filter.connect(master);

      engineGainNode = ctx.createGain();
      engineGainNode.gain.value = 0;
      engineGainNode.connect(filter);

      oscMain = ctx.createOscillator();
      oscMain.type = "sawtooth";
      oscMain.frequency.value = enginePitchHz(speedMs);
      oscMain.connect(engineGainNode);
      oscMain.start();

      oscSub = ctx.createOscillator();
      oscSub.type = "triangle";
      oscSub.frequency.value = enginePitchHz(speedMs) * 0.5;
      oscSub.connect(engineGainNode);
      oscSub.start();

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
      void ctx.resume?.().catch(() => {});
      active = true;
      applyParams(0.016, true);
    } catch {
      // No audio hardware / blocked context: keep the game silent.
      active = false;
      ctx = null;
      master = null;
      filter = null;
      engineGainNode = null;
      oscMain = null;
      oscSub = null;
      ambience = null;
    }
  };

  const applyParams = (dt: number, immediate: boolean) => {
    const targetPitch = enginePitchHz(speedMs);
    const targetEngine = engineGainFor(driving, speedMs);
    const targetAmb = driving ? 0.085 : 0.12;
    if (!active || !ctx) {
      // No audio graph yet: report silent gains, keep pitch stats current.
      engineGain = 0;
      ambienceGain = 0;
      return;
    }
    const k = immediate ? 1 : 1 - Math.exp(-Math.max(0, dt) / GAIN_TC);
    engineGain += (targetEngine - engineGain) * k;
    ambienceGain += (targetAmb - ambienceGain) * k;
    setParam(oscMain?.frequency, targetPitch, PITCH_TC);
    setParam(oscSub?.frequency, targetPitch * 0.5, PITCH_TC);
    setParam(engineGainNode?.gain, engineGain, GAIN_TC);
    setParam(filter?.frequency, Math.min(900, 320 + Math.max(0, speedMs) * 16), 0.1);
    if (ambience) ambience.volume = Math.max(0, Math.min(1, ambienceGain));
  };

  const api: DrivingAudio = {
    activate,
    update(dt, isDriving, speed) {
      driving = isDriving;
      speedMs = Number.isFinite(speed) ? Math.max(0, speed) : 0;
      applyParams(dt, false);
    },
    stats() {
      return {
        active,
        driving,
        speedMs,
        pitchHz: enginePitchHz(speedMs),
        engineGain,
        ambienceGain,
        contextState: ctx?.state ?? "none",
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
        void ctx?.close?.().catch(() => {});
      } catch {
        /* already stopped */
      }
      try {
        ambience?.pause();
      } catch {
        /* ignore */
      }
      active = false;
      ctx = null;
      ambience = null;
      oscMain = null;
      oscSub = null;
      engineGainNode = null;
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
