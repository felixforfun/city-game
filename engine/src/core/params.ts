/** A2.1 URL parameter parsing: ?city=<c>&profile=tablet&debug=1&... */

export interface UrlParams {
  city: string;
  spawn: string;
  mode: string;
  activity: string;
  mission: string;
  shot: string;
  bench: boolean;
  probe: string;
  debug: boolean;
  profile: string;
  lang: string;
  time: string;
  weather: string;
  seed: number | null;
}

export const PARAM_KEYS = [
  "city",
  "spawn",
  "mode",
  "activity",
  "mission",
  "shot",
  "bench",
  "probe",
  "debug",
  "profile",
  "lang",
  "time",
  "weather",
  "seed",
] as const;

/** Session seed: an explicit `?seed=` keeps the world deterministic for tests
 * and reproducible play; otherwise each load gets a fresh random seed so
 * ambient traffic, pedestrians, Krampus and parked cars differ per visit. */
export function resolveSessionSeed(
  explicit: number | null,
  random: () => number = Math.random,
): number {
  if (explicit !== null && Number.isFinite(explicit)) return explicit >>> 0;
  return Math.floor(random() * 0x100000000) >>> 0;
}

export function parseParams(search: string): UrlParams {
  const query = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const out = {
    city: "fixture",
    spawn: "",
    mode: "",
    activity: "",
    mission: "",
    shot: "",
    bench: false,
    probe: "",
    debug: false,
    profile: "",
    lang: "",
    time: "",
    weather: "",
    seed: null as number | null,
  };
  for (const key of PARAM_KEYS) {
    const value = query.get(key);
    if (value === null) continue;
    if (key === "bench" || key === "debug") {
      out[key] = value === "" || value === "1" || value === "true";
    } else if (key === "seed") {
      const n = Number(value);
      if (Number.isFinite(n)) out.seed = n;
    } else {
      out[key] = value;
    }
  }
  return out;
}
