/** A2.6-thin water layer: loads the build's baked water meshes (one GLB
 * per body, vertices already at the body level) and gives them a simple
 * water shader: deep-blue base, fresnel towards the sky colour, gentle
 * roughness. Full card adds scrolling normal maps, depth tint and foam. */

import * as THREE from "three";

import type { CityPack, WaterEntry } from "./city-pack";
import { ShoreProximity } from "./shore";
import { WaterMask } from "./water-mask";

export interface WaterLayerParams {
  skyColor?: number;
  /** 1 = opaque lake, ~0.9 lets shallow lakebed hints through. */
  opacity?: number;
}

export function createWaterMaterial(
  params: WaterLayerParams = {},
): THREE.MeshStandardMaterial {
  const sky = new THREE.Color(params.skyColor ?? 0x9db8d2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1d4f6e,
    transparent: (params.opacity ?? 0.94) < 1,
    opacity: params.opacity ?? 0.94,
    roughness: 0.12,
    metalness: 0.0,
    // Baked meshes can carry downward winding; water is a horizontal
    // surface seen from above, so render both faces defensively.
    side: THREE.DoubleSide,
  });
  mat.name = "water";
  mat.defines = { USE_UV: "" };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSky = { value: sky };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vViewDir;",
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vViewDir = cameraPosition - vWorldPos;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 uSky;
varying vec3 vWorldPos;
varying vec3 vViewDir;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
// fresnel: steep view = deep blue, grazing = sky colour
vec3 viewDir = normalize(vViewDir);
float fres = pow(1.0 - clamp(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 3.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uSky, fres * 0.7);`,
      );
  };
  return mat;
}

/** Build a pale shallow-water ribbon just inside every boundary edge of the
 * water meshes. Boundary edges are triangle edges used by a single triangle;
 * the inward direction comes from that triangle's third vertex. */
export function buildShorelineStripGeometry(
  geometries: readonly THREE.BufferGeometry[],
  width = 2.4,
  lift = 0.04,
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  for (const geometry of geometries) {
    const pos = geometry.getAttribute("position");
    if (!pos) continue;
    const index = geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    const keyOf = (i: number): string => {
      const x = Math.round(pos.getX(i) * 1000);
      const y = Math.round(pos.getY(i) * 1000);
      const z = Math.round(pos.getZ(i) * 1000);
      return `${x},${y},${z}`;
    };
    const edges = new Map<string, { ax: number; ay: number; az: number; bx: number; by: number; bz: number; cx: number; cz: number; uses: number }>();
    for (let t = 0; t < triCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia);
      const bx = pos.getX(ib), by = pos.getY(ib), bz = pos.getZ(ib);
      const cx = pos.getX(ic), cy = pos.getY(ic), cz = pos.getZ(ic);
      const tri: Array<[number, number, number, number, number]> = [
        [ia, ib, ic, cx, cz], [ib, ic, ia, ax, az], [ic, ia, ib, bx, bz],
      ];
      for (const [i, j, k, tx, tz] of tri) {
        const ki = keyOf(i);
        const kj = keyOf(j);
        const key = ki < kj ? `${ki}|${kj}` : `${kj}|${ki}`;
        const existing = edges.get(key);
        if (existing) {
          existing.uses++;
        } else {
          edges.set(key, {
            ax: pos.getX(i), ay: pos.getY(i), az: pos.getZ(i),
            bx: pos.getX(j), by: pos.getY(j), bz: pos.getZ(j),
            cx: tx, cz: tz, uses: 1,
          });
        }
        void k;
      }
    }
    for (const e of edges.values()) {
      if (e.uses !== 1) continue;
      const mx = (e.ax + e.bx) * 0.5;
      const mz = (e.az + e.bz) * 0.5;
      // triangle centroid is inside the water; midpoint is on the edge
      const cxm = (e.ax + e.bx + e.cx) / 3;
      const czm = (e.az + e.bz + e.cz) / 3;
      let nx = cxm - mx;
      let nz = czm - mz;
      const len = Math.hypot(nx, nz);
      if (len < 1e-4) continue;
      nx = (nx / len) * width;
      nz = (nz / len) * width;
      const ay = e.ay + lift, by = e.by + lift;
      // two triangles for the quad (edge -> offset edge)
      positions.push(
        e.ax, ay, e.az,
        e.bx, by, e.bz,
        e.bx + nx, by, e.bz + nz,
        e.ax, ay, e.az,
        e.bx + nx, by, e.bz + nz,
        e.ax + nx, ay, e.az + nz,
      );
    }
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export class WaterLayer {
  private readonly material: THREE.MeshStandardMaterial;
  readonly shore = new ShoreProximity();
  readonly mask = new WaterMask();
  private loaded = false;
  private shorelineStrip: THREE.Mesh | null = null;
  private stripTriangles = 0;

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
    params: WaterLayerParams = {},
  ) {
    this.material = createWaterMaterial(params);
  }

  /** Load every body's baked GLB once (entries are few and global). */
  async loadAll(): Promise<number> {
    if (this.loaded) return 0;
    this.loaded = true;
    const entries = this.pack.manifest.water ?? [];
    if (!entries.length) return 0;
    const { GLTFLoader } = await import(
      "three/examples/jsm/loaders/GLTFLoader.js"
    );
    const loader = new GLTFLoader();
    let n = 0;
    const geometries: THREE.BufferGeometry[] = [];
    await Promise.all(
      entries.map(async (entry: WaterEntry) => {
        try {
          const gltf = await loader.loadAsync(this.pack.file(entry.mesh));
          gltf.scene.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.material = this.material;
              mesh.receiveShadow = false;
              mesh.castShadow = false;
              this.shore.addGeometry(mesh.geometry);
              this.mask.addGeometry(mesh.geometry);
              geometries.push(mesh.geometry);
              n++;
            }
          });
          this.scene.add(gltf.scene);
        } catch (err) {
          console.warn(`water ${entry.id}:`, err);
        }
      }),
    );
    // Pale shallow strip just inside the lake edge softens the hard
    // water-to-land boundary without any photo texture.
    const stripGeo = buildShorelineStripGeometry(geometries);
    if (stripGeo) {
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0xd9e4dc,
        roughness: 0.95,
        metalness: 0,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      stripMat.name = "shore-strip";
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.name = "shore-strip";
      strip.receiveShadow = false;
      strip.castShadow = false;
      strip.renderOrder = 1;
      this.scene.add(strip);
      this.shorelineStrip = strip;
      const pos = stripGeo.getAttribute("position");
      this.stripTriangles = pos ? pos.count / 3 : 0;
    }
    return n;
  }

  /** 0..1 shoreline proximity at a world XZ position (0 before load). */
  shoreProximityAt(x: number, z: number): number {
    return this.shore.proximityAt(x, z);
  }

  /** True inside a baked water body (false before load). */
  isWaterAt(x: number, z: number): boolean {
    return this.mask.contains(x, z);
  }

  /** True inside water or within `pad` metres of its edge. */
  isWaterNear(x: number, z: number, pad = 0.35): boolean {
    return this.mask.containsNear(x, z, pad);
  }

  get stripTriangleCount(): number {
    return this.stripTriangles;
  }

  get hasShorelineStrip(): boolean {
    return this.shorelineStrip !== null;
  }

  get meshCount(): number {
    let n = 0;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material) === this.material) n++;
    });
    return n;
  }
}
