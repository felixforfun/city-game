/** A3.4 wiring: places a car, draws it (placeholder boxes until A3.6 models),
 * and exposes the few hooks main.ts needs. Kept out of main.ts on purpose. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { OnFootController } from "../world/character-controller";
import type { PhysicsWorld } from "../world/physics-world";
import { interactionGroups } from "../world/physics-world";
import { Car, type GroundQuery } from "./car";
import type { DriverControls } from "./vehicle-system";
import { VehicleSystem } from "./vehicle-system";
import { VehicleCamera } from "./vehicle-camera";
import { SkidMarkLayer } from "./skid-marks";
import { DEFAULT_VEHICLE_ID, getVehicleDef } from "./vehicle-catalog";
import { vehicleModelDropY, type VehicleDef } from "./vehicle-def";

/** Vite-visible URLs for the drivable car models. Keys match
 * `VehicleDef.model` strings in assets/vehicles/*.json. */
export const CAR_MODEL_URLS: Readonly<Record<string, string>> = {
  "models/cars/player_porsche_911.glb": new URL(
    "../../assets/models/cars/player_porsche_911.glb", import.meta.url,
  ).href,
  "models/cars/sedan.glb": new URL(
    "../../assets/models/cars/sedan.glb", import.meta.url,
  ).href,
  "models/cars/compact_car.glb": new URL(
    "../../assets/models/cars/compact_car.glb", import.meta.url,
  ).href,
  "models/cars/minivan.glb": new URL(
    "../../assets/models/cars/minivan.glb", import.meta.url,
  ).href,
  "models/cars/camper_van.glb": new URL(
    "../../assets/models/cars/camper_van.glb", import.meta.url,
  ).href,
  "models/cars/player_vw_bus.glb": new URL(
    "../../assets/models/cars/player_vw_bus.glb", import.meta.url,
  ).href,
  "models/cars/player_vw_golf_gti.glb": new URL(
    "../../assets/models/cars/player_vw_golf_gti.glb", import.meta.url,
  ).href,
  "models/cars/player_cybertruck.glb": new URL(
    "../../assets/models/cars/player_cybertruck.glb", import.meta.url,
  ).href,
};

export const PLAYER_CAR_MODEL_URL = CAR_MODEL_URLS["models/cars/player_porsche_911.glb"]!;

/** Load a drivable car GLB (the Porsche 911, also used for the sports_car
 * role, or the Grab3D/Sketchfab replacements).
 * The source's front is +Z while the chassis forward axis is -Z, so it is
 * yawed by π and dropped from its ground origin to the chassis root. Some
 * source models extend below their origin (wheel treads at negative y), so
 * the scene is lifted by −bbox.min.y to put the tyres on the expected plane.
 * Resolves null on failure so the procedural fallback stays visible. */
export async function loadPlayerCarScene(
  loader: Pick<GLTFLoader, "loadAsync"> = new GLTFLoader(),
  url = PLAYER_CAR_MODEL_URL,
  dropY = -0.62,
): Promise<THREE.Group | null> {
  try {
    const gltf = await loader.loadAsync(url);
    const scene = gltf.scene;
    scene.rotation.y = Math.PI;
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(scene);
    const lift = Number.isFinite(bounds.min.y) ? -bounds.min.y : 0;
    const seatY = dropY + lift;
    scene.position.y = seatY;
    scene.userData.seatY = seatY;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
        }
      }
    });
    return scene;
  } catch {
    return null;
  }
}

const SMOKE_COUNT = 5;
const SOOT = new THREE.Color(0x3b3835);

class CarVisual {
  readonly root = new THREE.Group();
  private readonly placeholder = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private model: THREE.Group | null = null;
  private modelWheels: THREE.Object3D[] = [];
  private readonly baseColors: Array<{ mat: THREE.MeshStandardMaterial; color: THREE.Color }> = [];
  private readonly smoke: THREE.Mesh[] = [];
  private age = 0;
  private readonly modelDropY: number;
  private modelBaseY: number;

  constructor(private readonly car: Car) {
    // Higher-quality per-definition GLB replaces the primitive body once
    // loaded; the procedural car remains as fallback until the fetch resolves.
    const d = car.def;
    this.modelDropY = vehicleModelDropY(d);
    this.modelBaseY = this.modelDropY;
    const modelUrl = d.model ? CAR_MODEL_URLS[d.model] : undefined;
    this.root.add(this.placeholder);
    if (modelUrl) {
      void loadPlayerCarScene(undefined, modelUrl, this.modelDropY).then((scene) => {
        if (!scene) return;
        this.model = scene;
        if (typeof scene.userData.seatY === "number") {
          this.modelBaseY = scene.userData.seatY;
        }
        this.placeholder.visible = false;
        this.root.add(scene);
        scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const sm = m as THREE.MeshStandardMaterial;
              if (sm?.color) this.baseColors.push({ mat: sm, color: sm.color.clone() });
            }
          }
          if (/wheel_(fl|fr|rl|rr)/i.test(obj.name)) {
            obj.rotation.order = "YXZ";
            this.modelWheels.push(obj);
          }
        });
        this.modelWheels.sort((a, b) => {
          const order = ["fl", "fr", "rl", "rr"];
          const ai = order.findIndex((k) => a.name.toLowerCase().endsWith(k));
          const bi = order.findIndex((k) => b.name.toLowerCase().endsWith(k));
          return ai - bi;
        });
      });
    }
    const [hx, hy, hz] = d.chassis.halfExtents;
    const [ox, oy, oz] = d.chassis.offset;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
      new THREE.MeshStandardMaterial({ color: 0xc23b30, roughness: 0.45, metalness: 0.2 }),
    );
    body.position.set(ox, oy, oz);
    body.castShadow = true;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 1.7, hy * 1.1, hz * 1.0),
      new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.2, metalness: 0.5 }),
    );
    cabin.position.set(ox, oy + hy + hy * 0.5, oz + hz * 0.12);
    cabin.castShadow = true;
    this.placeholder.add(body, cabin);
    for (let i = 0; i < d.wheels.positions.length; i++) {
      const w = new THREE.Mesh(
        new THREE.CylinderGeometry(d.wheels.radius, d.wheels.radius, 0.24, 18),
        new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
      );
      w.rotation.z = Math.PI / 2;
      w.castShadow = true;
      const holder = new THREE.Group();
      holder.add(w);
      this.placeholder.add(holder);
      this.wheels.push(w);
    }
    // Exhaust/hood smoke puffs used once the car takes damage.
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 6, 5),
        new THREE.MeshBasicMaterial({
          color: 0x9a9a9a, transparent: true, opacity: 0, depthWrite: false,
        }),
      );
      puff.visible = false;
      this.root.add(puff);
      this.smoke.push(puff);
    }
  }

  sync(dt: number): void {
    const q = this.car.body.rotation();
    const t = this.car.body.translation();
    this.root.position.set(t.x, t.y, t.z);
    this.root.quaternion.set(q.x, q.y, q.z, q.w);
    const wheelInfo = this.car.wheels();
    wheelInfo.forEach((w, i) => {
      const holder = this.wheels[i]!.parent!;
      holder.position.set(w.hardPoint[0], w.hardPoint[1] - w.suspensionLength, w.hardPoint[2]);
      holder.rotation.y = w.steering;
      this.wheels[i]!.rotation.x = -w.rotation;
    });
    if (this.modelWheels.length) {
      this.modelWheels.forEach((node, i) => {
        const w = wheelInfo[i];
        if (!w) return;
        node.rotation.x = -w.rotation;
        if (i < 2) node.rotation.y = w.steering;
      });
    }
    // Visible damage: bodywork darkens toward soot, sits slightly askew and
    // emits smoke puffs at light/heavy damage levels.
    const damage = Math.max(0, Math.min(1, 1 - this.car.health / 100));
    if (this.model) {
      this.model.rotation.x = damage * 0.02;
      this.model.position.y = this.modelBaseY - damage * 0.035;
    }
    for (const { mat, color } of this.baseColors) {
      if (!mat.color) continue;
      mat.color.copy(color).lerp(SOOT, damage * 0.4);
      mat.roughness = Math.min(1, (mat.roughness ?? 0.5) + damage * 0.25);
    }
    const level = this.car.damageLevel();
    const activePuffs = level === "heavy_smoke" || level === "dead"
      ? SMOKE_COUNT
      : level === "light_smoke" ? 2 : 0;
    this.age += dt * (0.7 + damage * 1.4);
    this.smoke.forEach((puff, i) => {
      puff.visible = i < activePuffs;
      if (!puff.visible) return;
      const phase = (this.age / (level === "light_smoke" ? 1.7 : 1.1) + i / SMOKE_COUNT) % 1;
      const side = i % 2 === 0 ? 0.35 : -0.35;
      puff.position.set(side * (0.4 + phase), 0.45 + phase * 1.7, -1.05 + phase * 0.8);
      const s = 0.7 + phase * (level === "light_smoke" ? 1.4 : 2.1);
      puff.scale.setScalar(s);
      const mat = puff.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - phase) * (level === "light_smoke" ? 0.22 : 0.4);
      mat.color.setHex(level === "dead" ? 0x303030 : 0x8c8c8c);
    });
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose?.();
      }
    });
  }
}

export interface Driving {
  system: VehicleSystem;
  cam: VehicleCamera;
  readonly isDriving: boolean;
  /** Spawn a car near a ground point (call once the terrain colliders exist). */
  spawnCar(
    x: number, groundY: number, z: number, headingDeg: number,
    defId?: string, drop?: number,
  ): Car;
  /** Remove a non-driven car and its visual. */
  removeCar(car: Car): boolean;
  /** F: enter the nearest car, or leave the current one. */
  toggle(): void;
  /** One fixed step INSTEAD of world.step(): drives the car and steps physics. */
  step(dt: number, controls: DriverControls): void;
  /** Per frame: sync meshes; when driving, move the camera. Returns true if it took the camera. */
  frame(dt: number): boolean;
  /** Driven car position (frame coords), or null when on foot. Stream
   * the world around this, not the parked player capsule. */
  carPosition(): { x: number; y: number; z: number } | null;
  /** Handbrake tyre-mark layer (shared by all cars). */
  readonly skidMarks: SkidMarkLayer;
}

export function installDriving(opts: {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  physics: PhysicsWorld;
  player: OnFootController;
  groundQuery?: GroundQuery;
  /** Absolute floor (frame y) for the safety respawn. */
  voidY?: number;
}): Driving {
  const { scene, camera, physics, player } = opts;
  const worldQuery = interactionGroups(["vehicles"], ["world"]);
  const system = new VehicleSystem(physics.world, player, worldQuery);
  const cam = new VehicleCamera(camera, physics.world);
  const visuals = new Map<Car, CarVisual>();
  const skidMarks = new SkidMarkLayer(scene);
  const baseFov = camera.fov;

  return {
    system,
    cam,
    skidMarks,
    get isDriving() { return system.driven !== null; },
    spawnCar(x, groundY, z, headingDeg, defId = DEFAULT_VEHICLE_ID, drop = 0.9) {
      const def = getVehicleDef(defId);
      const car = new Car(physics.world, physics.vehicleGroups, def, worldQuery);
      car.spawn({ x, y: groundY + drop, z }, headingDeg);
      // New cars (player start and parked spots) hold the handbrake until
      // the driver applies throttle/brake on entry.
      car.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
      if (opts.groundQuery) car.setGroundQuery(opts.groundQuery);
      if (opts.voidY !== undefined) car.setVoidY(opts.voidY);
      system.add(car);
      const v = new CarVisual(car);
      scene.add(v.root);
      visuals.set(car, v);
      return car;
    },
    removeCar(car) {
      if (!system.remove(car)) return false;
      const v = visuals.get(car);
      if (v) {
        v.dispose();
        visuals.delete(car);
      }
      return true;
    },
    toggle() {
      if (system.driven) {
        system.tryExit();
        skidMarks.resetTrails();
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
      } else if (system.tryEnter()) {
        cam.reset();
      }
    },
    step(dt, controls) {
      system.step(dt, controls);
      if (system.driven) skidMarks.update(system.driven);
      else skidMarks.resetTrails();
    },
    frame(dt) {
      for (const v of visuals.values()) v.sync(dt);
      if (!system.driven) return false;
      cam.update(dt, system.driven);
      return true;
    },
    carPosition() {
      return system.driven ? system.driven.state().position : null;
    },
  };
}
