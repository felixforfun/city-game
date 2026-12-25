/** A2.3 ground layer: builds the terrain mesh per chunk from
 * terrain.bin + meta.json + ground.png, driven by streamer events. */

import * as THREE from "three";

import type { CityPack } from "./city-pack";
import { paintAtlas } from "./ground-atlas";
import { createGroundMaterial } from "./ground-material";
import { buildTerrainGeometry, decodeTerrain } from "./terrain";

export class GroundLayer {
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly pending = new Set<string>();
  private readonly atlas: THREE.Texture;

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
  ) {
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
    } finally {
      this.pending.delete(id);
    }
  }

  remove(id: string): void {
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

  get count(): number {
    return this.meshes.size;
  }

  /** Ground meshes (for raycasting, e.g. the A2.12 position picker). */
  objects(): THREE.Mesh[] {
    return [...this.meshes.values()];
  }
}
