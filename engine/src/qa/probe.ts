/** A7.3-thin physics probe: seeded downward rays over the box against the
 * same L0 collider builder the browser uses (terrain trimesh + GLB
 * wall/roof/bridge/pier trimeshes + props), compared with the visual
 * terrain and mesh surfaces. Node-only QA tool; not imported by main.ts. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import {
  ChunkColliders,
  collectColliderMeshes,
  type TerrainColliderData,
} from "../world/chunk-colliders";
import { createPhysicsWorld, interactionGroups } from "../world/physics-world";
import { decodeTerrain, sampleTerrainSurface, type TerrainMeta } from "../world/terrain";
import type { Manifest } from "../world/city-pack";
import { buildPropGeometries } from "../world/props-layer";

export interface ProbeBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface DropProbeOptions {
  seed?: number;
  count?: number;
  toleranceM?: number;
  dropHeightM?: number;
  maxFallM?: number;
}

export interface DropProbeFailure {
  index: number;
  x: number;
  z: number;
  reason: "fall-through" | "height-mismatch" | "nan";
  colliderY: number | null;
  terrainY: number;
  visualY: number | null;
  deltaM: number | null;
  colliderShape?: number;
  colliderBodyY?: number;
  colliderSource?: string;
}

export interface DropProbeReport {
  seed: number;
  count: number;
  toleranceM: number;
  bounds: ProbeBounds;
  pass: boolean;
  failures: number;
  fallThroughs: number;
  terrainHits: number;
  meshHits: number;
  maxAbsDeltaM: number;
  failuresSample: DropProbeFailure[];
}

/** Deterministic 32-bit PRNG (mulberry32): same seed → same 200 probes. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` seeded probe points uniformly distributed over the box. */
export function seededProbePoints(
  seed: number,
  count: number,
  bounds: ProbeBounds,
): Array<{ x: number; z: number }> {
  const rng = mulberry32(seed);
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    out.push({
      x: bounds.minX + rng() * width,
      z: bounds.minZ + rng() * depth,
    });
  }
  return out;
}

/** Run the downward-ray check against a prepared Rapier world.
 * `terrainAt` is the visual rendered-terrain height; `visualMeshes` are the
 * loaded GLB meshes. A probe fails if the collider ray misses
 * (fall-through) or lands more than `toleranceM` away from the visual
 * surface. */
export function runDropProbes(
  world: RAPIER.World,
  bounds: ProbeBounds,
  terrainAt: (x: number, z: number) => number | null,
  visualMeshes: THREE.Object3D[],
  opts: DropProbeOptions = {},
): DropProbeReport {
  const seed = opts.seed ?? 20261225;
  const count = opts.count ?? 200;
  const toleranceM = opts.toleranceM ?? 0.2;
  const dropHeightM = opts.dropHeightM ?? 50;
  const maxFallM = opts.maxFallM ?? 500;
  const points = seededProbePoints(seed, count, bounds);
  const raycaster = new THREE.Raycaster();
  const failures: DropProbeFailure[] = [];
  let terrainHits = 0;
  let meshHits = 0;
  let fallThroughs = 0;
  let maxAbsDeltaM = 0;
  // Rapier's castRay uses the same collision-group filter as body queries:
  // membership "player" (the probe) colliding with "world" colliders.
  const queryGroups = interactionGroups(["player"], ["world"]);

  const down = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < points.length; i++) {
    const { x, z } = points[i]!;
    const tY = terrainAt(x, z);
    if (tY === null || !Number.isFinite(tY) || !Number.isFinite(x + z)) {
      failures.push({
        index: i, x, z, reason: "nan",
        colliderY: null, terrainY: tY ?? Number.NaN,
        visualY: null, deltaM: null,
      });
      continue;
    }
    const originY = tY + dropHeightM;
    const hit = world.castRay(
      new RAPIER.Ray({ x, y: originY, z }, { x: 0, y: -1, z: 0 }),
      maxFallM,
      true,
      undefined,
      queryGroups,
    );
    if (!hit) {
      fallThroughs++;
      failures.push({
        index: i, x, z, reason: "fall-through",
        colliderY: null, terrainY: tY, visualY: null, deltaM: null,
      });
      continue;
    }
    const colliderY = originY - hit.timeOfImpact;

    // Visual surface along the same ray. Architecture (walls/roofs/
    // bridges/piers) above the terrain is authoritative: a collider ray
    // must hit it. Otherwise the collider may land on the rendered terrain
    // or on a prop mesh (tree/lamp/bench) above it; both are valid ground
    // contacts. Prop collider shapes are approximations, so a ground hit
    // under a canopy is also accepted.
    raycaster.set(new THREE.Vector3(x, originY, z), down);
    raycaster.far = maxFallM;
    const hits = raycaster.intersectObjects(visualMeshes, false);
    const archHit = hits.find((h) =>
      !h.object.name.startsWith("prop:") && h.point.y > tY + 1e-3);
    let visualY: number;
    let delta: number;
    let isMesh: boolean;
    if (archHit) {
      visualY = archHit.point.y;
      isMesh = true;
      delta = Math.abs(colliderY - visualY);
    } else {
      const candidates = [tY];
      for (const h of hits) {
        if (h.object.name.startsWith("prop:") && h.point.y > tY) {
          candidates.push(h.point.y);
        }
      }
      let best = candidates[0]!;
      let bestDelta = Math.abs(colliderY - best);
      for (const c of candidates.slice(1)) {
        const d = Math.abs(colliderY - c);
        if (d < bestDelta) {
          bestDelta = d;
          best = c;
        }
      }
      visualY = best;
      delta = bestDelta;
      isMesh = best !== tY && bestDelta < Math.abs(colliderY - tY);
    }
    if (isMesh) meshHits++;
    else terrainHits++;

    if (Number.isFinite(delta)) maxAbsDeltaM = Math.max(maxAbsDeltaM, delta);
    if (!Number.isFinite(delta) || delta > toleranceM) {
      failures.push({
        index: i, x, z, reason: "height-mismatch",
        colliderY, terrainY: tY, visualY,
        deltaM: Number.isFinite(delta) ? delta : null,
        colliderShape: hit.collider.shapeType(),
        colliderBodyY: hit.collider.parent()?.translation().y,
        colliderSource: JSON.stringify(hit.collider.parent()?.userData ?? null),
      });
    }
  }

  return {
    seed,
    count,
    toleranceM,
    bounds,
    pass: failures.length === 0,
    failures: failures.length,
    fallThroughs,
    terrainHits,
    meshHits,
    maxAbsDeltaM,
    failuresSample: failures.slice(0, 20),
  };
}

async function loadGlb(file: string): Promise<THREE.Object3D> {
  const buf = await readFile(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  return await new Promise<THREE.Object3D>((resolve, reject) => {
    loader.parse(
      ab as ArrayBuffer,
      "",
      (gltf) => resolve(gltf.scene),
      (err) => reject(err),
    );
  });
}

/** Load a built city pack and run the drop probes over `bounds`. Uses the
 * same `ChunkColliders` builder as the runtime streaming path. */
export async function runBuildProbes(
  cityDir: string,
  bounds: ProbeBounds,
  opts: DropProbeOptions = {},
): Promise<DropProbeReport> {
  const buildDir = path.join(cityDir, "build");
  const manifest = JSON.parse(
    await readFile(path.join(buildDir, "manifest.json"), "utf8"),
  ) as Manifest;
  const physics = await createPhysicsWorld();
  const colliders = new ChunkColliders(physics.world, physics.worldGroups);
  const terrainByChunk = new Map<string, TerrainColliderData>();
  const visualMeshes: THREE.Object3D[] = [];
  const propGeoms = buildPropGeometries();
  const propMat = new THREE.MeshBasicMaterial();
  const propMatrix = new THREE.Matrix4();
  const propPos = new THREE.Vector3();
  const propQuat = new THREE.Quaternion();
  const propScale = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  const addPropVisuals = (instances: Record<string, number[][]> | undefined) => {
    for (const type of Object.keys(propGeoms)) {
      const rows = instances?.[type];
      const geom = propGeoms[type];
      if (!rows || !rows.length || !geom) continue;
      const inst = new THREE.InstancedMesh(geom, propMat, rows.length);
      inst.name = `prop:${type}`;
      rows.forEach((row, idx) => {
        const [rx = 0, ry = 0, rz = 0, rotDeg = 0, scale = 1] = row;
        propPos.set(rx, ry, rz);
        propQuat.setFromAxisAngle(upAxis, (rotDeg * Math.PI) / 180);
        propScale.setScalar(scale);
        propMatrix.compose(propPos, propQuat, propScale);
        inst.setMatrixAt(idx, propMatrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.updateMatrixWorld(true);
      visualMeshes.push(inst);
    }
  };

  for (const chunk of manifest.chunks) {
    const files = chunk.files;
    if (!files.terrain || !files.meta || !files.l0) continue;
    const metaDoc = JSON.parse(
      await readFile(path.join(buildDir, files.meta), "utf8"),
    ) as { terrain?: TerrainMeta };
    if (!metaDoc.terrain) continue;
    const bin = await readFile(path.join(buildDir, files.terrain));
    const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
    const size = manifest.chunkSize;
    const terrain: TerrainColliderData = {
      heights: decodeTerrain(ab as ArrayBuffer, metaDoc.terrain),
      meta: metaDoc.terrain,
      x0: chunk.ix * size,
      z0: chunk.iz * size,
      size,
    };
    if (files.props) {
      try {
        const propsDoc = JSON.parse(
          await readFile(path.join(buildDir, files.props), "utf8"),
        ) as { instances?: Record<string, number[][]> };
        terrain.props = propsDoc.instances ?? {};
      } catch {
        /* optional props */
      }
    }
    addPropVisuals(terrain.props);
    terrainByChunk.set(chunk.id, terrain);
    const root = await loadGlb(path.join(buildDir, files.l0));
    const meshes = collectColliderMeshes(root);
    // Raycasts must see both triangle windings: some GLB roof/pier meshes
    // face downwards relative to the importer's material side.
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const m = mat as THREE.Material | undefined;
        if (m) m.side = THREE.DoubleSide;
      }
    }
    visualMeshes.push(...meshes);
    colliders.add(chunk.id, terrain, meshes);
  }

  for (const big of manifest.large ?? []) {
    const rel = big.files.l0 ?? big.files.l2;
    if (!rel) continue;
    const root = await loadGlb(path.join(buildDir, rel));
    const meshes = collectColliderMeshes(root);
    if (!meshes.length) continue;
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const m = mat as THREE.Material | undefined;
        if (m) m.side = THREE.DoubleSide;
      }
    }
    visualMeshes.push(...meshes);
    colliders.add(`large:${big.id}`, null, meshes);
  }

  // Flush newly created fixed colliders into the broad phase before queries.
  physics.world.step();

  const terrainAt = (x: number, z: number): number | null => {
    for (const t of terrainByChunk.values()) {
      if (x >= t.x0 && x <= t.x0 + t.size && z >= t.z0 && z <= t.z0 + t.size) {
        return sampleTerrainSurface(t.heights, t.meta, t.x0, t.z0, x, z);
      }
    }
    return null;
  };

  return runDropProbes(physics.world, bounds, terrainAt, visualMeshes, opts);
}
