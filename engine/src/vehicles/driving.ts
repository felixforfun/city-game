/** A3.4 wiring: places a car, draws it (placeholder boxes until A3.6 models),
 * and exposes the few hooks main.ts needs. Kept out of main.ts on purpose. */

import * as THREE from "three";

import carDef from "../../assets/vehicles/car_compact.json";
import type { OnFootController } from "../world/character-controller";
import type { PhysicsWorld } from "../world/physics-world";
import { interactionGroups } from "../world/physics-world";
import { Car, type GroundQuery } from "./car";
import type { DriverControls } from "./vehicle-system";
import { VehicleSystem } from "./vehicle-system";
import { VehicleCamera } from "./vehicle-camera";
import type { VehicleDef } from "./vehicle-def";

class CarVisual {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];

  constructor(private readonly car: Car) {
    const d = car.def;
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
    this.root.add(body, cabin);
    for (let i = 0; i < d.wheels.positions.length; i++) {
      const w = new THREE.Mesh(
        new THREE.CylinderGeometry(d.wheels.radius, d.wheels.radius, 0.24, 18),
        new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
      );
      w.rotation.z = Math.PI / 2;
      w.castShadow = true;
      const holder = new THREE.Group();
      holder.add(w);
      this.root.add(holder);
      this.wheels.push(w);
    }
  }

  sync(): void {
    const q = this.car.body.rotation();
    const t = this.car.body.translation();
    this.root.position.set(t.x, t.y, t.z);
    this.root.quaternion.set(q.x, q.y, q.z, q.w);
    this.car.wheels().forEach((w, i) => {
      const holder = this.wheels[i]!.parent!;
      holder.position.set(w.hardPoint[0], w.hardPoint[1] - w.suspensionLength, w.hardPoint[2]);
      holder.rotation.y = w.steering;
      this.wheels[i]!.rotation.x = -w.rotation;
    });
  }
}

export interface Driving {
  system: VehicleSystem;
  cam: VehicleCamera;
  readonly isDriving: boolean;
  /** Spawn the car near a ground point (call once the terrain colliders exist). */
  spawnCar(x: number, groundY: number, z: number, headingDeg: number): Car;
  /** F: enter the nearest car, or leave the current one. */
  toggle(): void;
  /** One fixed step INSTEAD of world.step(): drives the car and steps physics. */
  step(dt: number, controls: DriverControls): void;
  /** Per frame: sync meshes; when driving, move the camera. Returns true if it took the camera. */
  frame(dt: number): boolean;
  /** Driven car position (frame coords), or null when on foot. Stream
   * the world around this, not the parked player capsule. */
  carPosition(): { x: number; y: number; z: number } | null;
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
  const baseFov = camera.fov;

  return {
    system,
    cam,
    get isDriving() { return system.driven !== null; },
    spawnCar(x, groundY, z, headingDeg) {
      const car = new Car(physics.world, physics.vehicleGroups, carDef as unknown as VehicleDef, worldQuery);
      car.spawn({ x, y: groundY + 0.9, z }, headingDeg);
      if (opts.groundQuery) car.setGroundQuery(opts.groundQuery);
      if (opts.voidY !== undefined) car.setVoidY(opts.voidY);
      system.add(car);
      const v = new CarVisual(car);
      scene.add(v.root);
      visuals.set(car, v);
      return car;
    },
    toggle() {
      if (system.driven) {
        system.tryExit();
        camera.fov = baseFov;
        camera.updateProjectionMatrix();
      } else if (system.tryEnter()) {
        cam.reset();
      }
    },
    step(dt, controls) { system.step(dt, controls); },
    frame(dt) {
      for (const v of visuals.values()) v.sync();
      if (!system.driven) return false;
      cam.update(dt, system.driven);
      return true;
    },
    carPosition() {
      return system.driven ? system.driven.state().position : null;
    },
  };
}
