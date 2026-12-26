/** A2.3 ground layer: builds the terrain mesh per chunk from
 * terrain.bin + meta.json + ground.png, driven by streamer events. */

import * as THREE from "three";

import type { CityPack } from "./city-pack";
import { paintAtlas } from "./ground-atlas";
import { createGroundMaterial } from "./ground-material";
import type { SurfaceTextures } from "./surface-textures";
import { buildTerrainGeometry, decodeTerrain } from "./terrain";

export class GroundLayer {
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly pending = new Set<string>();
  private readonly atlas: THREE.Texture;
  /** Consecutive failure count per chunk (retry budget). */
  private readonly failures = new Map<string, number>();
  private readonly retries = new Map<string, ReturnType<typeof setTimeout>>();
  /** Retry policy: dev servers 404 transiently while a chunk rebuild is
   * rewriting files; one failed fetch must not lose the terrain forever
   * (live bug: the sky dome's horizon-coloured floor then read as a calm
   * blue "ground"). Retries are cleared by remove() and dispose(). */
  static readonly MAX_ATTEMPTS = 4;
  static readonly RETRY_MS = 1500;

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
    surface?: SurfaceTextures,
  ) {
    if (surface?.groundAtlas) {
      this.atlas = surface.groundAtlas;
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 4 * 256;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("2d context unavailable for ground atlas");
      paintAtlas(ctx as unknown as Parameters<typeof paintAtlas>[0]);
      this.atlas = new THREE.CanvasTexture(canvas);
      this.atlas.flipY = false;
      this.atlas.colorSpace = THREE.SRGBColorSpace;
      // fract() tile UVs break mip derivatives -> banding; use no mips
      this.atlas.minFilter = THREE.LinearFilter;
      this.atlas.generateMipmaps = false;
    }
  }

  async add(id: string): Promise<void> {
    if (this.meshes.has(id) || this.pending.has(id)) return;
    const chunk = this.pack.manifest.chunks.find((c) => c.id === id);
    const files = chunk?.files;
    if (!chunk || !files?.terrain || !files.meta || !files.ground) return;
    this.pending.add(id);
    try {
      const [binResp, metaResp, pngResp] = await Promise.all([
        fetch(this.pack.file(files.terrain)),
        fetch(this.pack.file(files.meta)),
        fetch(this.pack.file(files.ground)),
      ]);
      if (!binResp.ok || !metaResp.ok || !pngResp.ok) {
        throw new Error(`ground fetch ${id}: ${binResp.status}/${metaResp.status}/${pngResp.status}`);
      }
      const meta = await metaResp.json() as {
        terrain?: { step: number; n: number; min: number; scale: number };
        ground?: { step: number; n: number };
      };
      if (!meta.terrain || !meta.ground) {
        throw new Error(`ground meta missing for ${id}`);
      }
      const heights = decodeTerrain(await binResp.arrayBuffer(), meta.terrain);
      const bmp = await createImageBitmap(await pngResp.blob());
      const groundTex = new THREE.Texture(bmp);
      groundTex.flipY = false;
      groundTex.magFilter = THREE.NearestFilter;
      groundTex.minFilter = THREE.NearestFilter;
      groundTex.wrapS = groundTex.wrapT = THREE.ClampToEdgeWrapping;
      groundTex.needsUpdate = true;

      const s = this.pack.manifest.chunkSize;
      const geometry = buildTerrainGeometry(
        heights, meta.terrain, s, chunk.ix * s, chunk.iz * s,
      );
      const material = createGroundMaterial({
        groundTex,
        groundN: meta.ground.n,
        chunkOrigin: new THREE.Vector2(chunk.ix * s, chunk.iz * s),
        chunkSize: s,
        atlas: this.atlas,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      this.scene.add(mesh);
      this.meshes.set(id, mesh);
    } catch (err) {
      console.warn(`ground layer ${id}:`, err);
      this.scheduleRetry(id);
    } finally {
      this.pending.delete(id);
    }
  }

  /** Re-attempt a failed chunk load with backoff, up to MAX_ATTEMPTS. */
  private scheduleRetry(id: string): void {
    const attempts = (this.failures.get(id) ?? 0) + 1;
    this.failures.set(id, attempts);
    if (attempts >= GroundLayer.MAX_ATTEMPTS || this.retries.has(id)) return;
    const delay = GroundLayer.RETRY_MS * 2 ** (attempts - 1);
    const timer = setTimeout(() => {
      this.retries.delete(id);
      void this.add(id);
    }, delay);
    this.retries.set(id, timer);
  }

  remove(id: string): void {
    const retry = this.retries.get(id);
    if (retry) {
      clearTimeout(retry);
      this.retries.delete(id);
    }
    this.failures.delete(id);
    const mesh = this.meshes.get(id);
    if (!mesh) return;
    this.meshes.delete(id);
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    const mat = mesh.material as THREE.MeshStandardMaterial;
    for (const value of Object.values(mat as unknown as Record<string, unknown>)) {
      if (value && (value as THREE.Texture).isTexture) {
        (value as THREE.Texture).dispose();
      }
    }
    mat.dispose();
  }

  /** Clear every pending retry (page teardown). */
  dispose(): void {
    for (const timer of this.retries.values()) clearTimeout(timer);
    this.retries.clear();
    this.failures.clear();
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.MeshStandardMaterial).dispose();
    }
    this.meshes.clear();
  }

  get count(): number {
    return this.meshes.size;
  }

  /** Chunk ids that exhausted their retries (for the bench overlay). */
  failedIds(): string[] {
    return [...this.failures.entries()]
      .filter(([, n]) => n >= GroundLayer.MAX_ATTEMPTS)
      .map(([id]) => id);
  }

  /** Ground meshes (for raycasting, e.g. the A2.12 position picker). */
  objects(): THREE.Mesh[] {
    return [...this.meshes.values()];
  }
}
