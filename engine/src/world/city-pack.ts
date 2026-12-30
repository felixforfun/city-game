/** A2.2 CityPack: manifest + content index + i18n for one city pack. */

export interface ChunkFiles {
  terrain?: string;
  ground?: string;
  l0?: string;
  l1?: string;
  l2?: string;
  props?: string;
  meta?: string;
}

export interface ChunkEntry {
  id: string;
  ix: number;
  iz: number;
  tier: "hero" | "surrounding" | "background";
  district: string;
  files: ChunkFiles;
  bytes?: number;
}

export interface LargeEntry {
  id: string;
  bbox?: [number, number, number, number];
  files: { l0?: string; l1?: string; l2?: string };
}

export interface WaterEntry {
  id: string;
  level: number;
  mesh: string;
}

export interface Manifest {
  city: string;
  version: string;
  frame: { crs: string; origin: [number, number]; h0: number };
  chunkSize: number;
  chunks: ChunkEntry[];
  roadGraph?: string;
  large?: LargeEntry[];
  water?: WaterEntry[];
  minimap?: {
    tiles: string;
    zooms: number[];
    metersPerPixel: number[];
  };
}

export interface CityPack {
  manifest: Manifest;
  /** content/*.json documents, keyed by file stem. */
  content: Record<string, unknown>;
  /** content/i18n/<lang>.json key -> string. */
  i18n: Record<string, Record<string, string>>;
  /** Absolute URL for a city-root-relative file (content/, ...). */
  url: (rel: string) => string;
  /** Absolute URL for a manifest-relative file (chunks/..., water/...). */
  file: (rel: string) => string;
}

async function fetchJson(url: string): Promise<unknown> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`fetch ${url}: ${resp.status}`);
  return resp.json();
}

export async function loadCityPack(
  cityId: string,
  opts: { baseUrl?: string; contentFiles?: string[]; langs?: string[] } = {},
): Promise<CityPack> {
  const base = opts.baseUrl ?? `/cities/${cityId}/`;
  const url = (rel: string) => base + rel;
  const manifest = (await fetchJson(url("build/manifest.json"))) as Manifest;
  if (manifest.city !== cityId) {
    throw new Error(
      `manifest city ${manifest.city} != requested ${cityId}`,
    );
  }

  const contentFiles = opts.contentFiles ?? [
    "world.json",
    "liveliness.json",
    "harbor.json",
    "facts.json",
    "landmarks.json",
    "collectibles.json",
    "businesses.json",
    "identity.json",
    "streetscape.json",
  ];
  const content: Record<string, unknown> = {};
  await Promise.all(
    contentFiles.map(async (name) => {
      try {
        content[name.replace(/\.json$/, "")] =
          await fetchJson(url(`content/${name}`));
      } catch {
        /* optional content file missing */
      }
    }),
  );

  const langs = opts.langs ?? ["en"];
  const i18n: Record<string, Record<string, string>> = {};
  await Promise.all(
    langs.map(async (lang) => {
      try {
        i18n[lang] = (await fetchJson(
          url(`content/i18n/${lang}.json`),
        )) as Record<string, string>;
      } catch {
        i18n[lang] = {};
      }
    }),
  );

  return { manifest, content, i18n, url, file: (rel) => base + "build/" + rel };
}
