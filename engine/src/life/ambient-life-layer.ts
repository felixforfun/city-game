/** Instanced renderer for ambient traffic and pedestrians. Keeps draw
 * calls low (4 per car system + 5 for pedestrians) and animates walking
 * limbs with per-instance matrices. All meshes are procedural so the
 * slice has no extra asset/licence dependency. */

import * as THREE from "three";

import {
  createCarModelRenderer,
  createPedCharacterRenderer,
  type CarModelRenderer,
  type PedCharacterRenderer,
} from "./life-model-renderer";
import type { LifeModels } from "./models";
import type { LivelinessHotspot } from "./liveliness";
import type { TrafficSim } from "./traffic-sim";
import type { PedestrianSim } from "./pedestrian-sim";
import {
  PED_HAIR_COUNT,
  PED_PANTS_COUNT,
  PED_SHIRT_COUNT,
  PED_SKIN_COUNT,
} from "./pedestrian-sim";

export const CAR_COLORS = [
  "#b23a2f", "#2d5f8f", "#d8d8d4", "#2b2b2e",
  "#3f7a52", "#b9862c", "#6d7480", "#7a3f63",
];
export const PED_SHIRTS = [
  "#3b6ea8", "#c94f4f", "#e3e3e3", "#2f2f2f", "#5f9e5a",
  "#d1a03a", "#7b4fa3", "#e07a5f", "#264653",
];
export const PED_PANTS = [
  "#2a3448", "#3d3d3d", "#5b4a3a", "#1f2a36", "#6b6b6b", "#8a7a5a",
];
export const PED_SKIN = ["#f1c7a5", "#d9a47e", "#b67b55", "#8d5a3b", "#5e3b26"];
export const PED_HAIR = ["#2b1d14", "#4a3423", "#6b5135", "#1b1b1b", "#8a7a66"];

const CAR_DIMS = [
  { len: 4.35, wid: 1.80, bodyH: 0.62, bodyY: 0.36, cabinH: 0.50, cabinLen: 0.46, cabinOff: 0.10 },
  { len: 3.95, wid: 1.74, bodyH: 0.68, bodyY: 0.36, cabinH: 0.55, cabinLen: 0.52, cabinOff: 0.06 },
  { len: 4.85, wid: 1.92, bodyH: 0.88, bodyY: 0.38, cabinH: 0.68, cabinLen: 0.58, cabinOff: 0.14 },
  { len: 4.30, wid: 1.84, bodyH: 0.55, bodyY: 0.34, cabinH: 0.42, cabinLen: 0.42, cabinOff: 0.10 },
];

const WHEEL_R = 0.31;
const HIP_Y = 0.86;
const LEG_LEN = 0.82;
const SHOULDER_Y = 1.44;
const ARM_LEN = 0.58;

const _m = new THREE.Matrix4();
const _base = new THREE.Matrix4();
const _part = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const X_AXIS = new THREE.Vector3(1, 0, 0);

function composePart(
  out: THREE.Matrix4,
  base: THREE.Matrix4,
  lx: number, ly: number, lz: number,
  sx: number, sy: number, sz: number,
  rx = 0,
): THREE.Matrix4 {
  _p.set(lx, ly, lz);
  _q.setFromAxisAngle(X_AXIS, rx);
  _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s);
  return out.multiplyMatrices(base, _m);
}

function baseMatrix(
  out: THREE.Matrix4,
  x: number, y: number, z: number,
  heading: number,
  scale = 1,
  roll = 0,
  pitch = 0,
): THREE.Matrix4 {
  _p.set(x, y, z);
  _e.set(roll, heading, pitch, "YXZ");
  _q.setFromEuler(_e);
  _s.set(scale, scale, scale);
  return out.compose(_p, _q, _s);
}

export class AmbientLifeLayer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  private readonly glass: THREE.MeshStandardMaterial;
  private readonly wheelMat: THREE.MeshStandardMaterial;
  private readonly lightMat: THREE.MeshStandardMaterial;
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly wheelGeo: THREE.CylinderGeometry;
  private readonly legGeo: THREE.BoxGeometry;
  private readonly armGeo: THREE.BoxGeometry;
  private readonly torsoGeo: THREE.BoxGeometry;
  private readonly headGeo: THREE.SphereGeometry;
  private readonly hairGeo: THREE.SphereGeometry;
  private readonly carMeshes: {
    body: THREE.InstancedMesh;
    cabin: THREE.InstancedMesh;
    wheels: THREE.InstancedMesh;
    lights: THREE.InstancedMesh;
  } | null = null;
  private readonly pedMeshes: {
    torso: THREE.InstancedMesh;
    head: THREE.InstancedMesh;
    hair: THREE.InstancedMesh;
    legs: THREE.InstancedMesh;
    arms: THREE.InstancedMesh;
  } | null = null;
  private carModelRenderer: CarModelRenderer | null = null;
  private pedCharacterRenderer: PedCharacterRenderer | null = null;
  visibleCars = 0;
  visiblePedestrians = 0;

  constructor(
    scene: THREE.Scene,
    private readonly traffic: TrafficSim,
    private readonly pedestrians: PedestrianSim,
    private readonly heightAt: (x: number, z: number) => number | null,
    models?: LifeModels,
    readonly hotspots: readonly LivelinessHotspot[] = [],
    seed?: number,
  ) {
    this.group.name = "ambient-life";
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.18, metalness: 0.45 });
    this.wheelMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 });
    this.lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x221100, emissiveIntensity: 0.2 });
    this.wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.22, 12);
    this.wheelGeo.rotateX(Math.PI / 2);
    this.legGeo = new THREE.BoxGeometry(0.15, LEG_LEN, 0.16);
    this.legGeo.translate(0, -LEG_LEN / 2, 0);
    this.armGeo = new THREE.BoxGeometry(0.10, ARM_LEN, 0.11);
    this.armGeo.translate(0, -ARM_LEN / 2, 0);
    this.torsoGeo = new THREE.BoxGeometry(0.40, 0.60, 0.24);
    this.headGeo = new THREE.SphereGeometry(0.135, 10, 8);
    this.hairGeo = new THREE.SphereGeometry(0.145, 10, 6);
    this.hairGeo.scale(1.04, 0.72, 1.04);

    const carCount = traffic.cars.length;
    if ((models?.carGeometries.length ?? 0) > 0) {
      this.carModelRenderer = createCarModelRenderer(
        traffic.cars, models!.carGeometries,
      );
      this.addModelGroup(this.carModelRenderer.group);
    } else if (carCount > 0) {
      const body = new THREE.InstancedMesh(this.unitBox, this.material, carCount);
      const cabin = new THREE.InstancedMesh(this.unitBox, this.glass, carCount);
      const wheels = new THREE.InstancedMesh(this.wheelGeo, this.wheelMat, carCount * 4);
      const lights = new THREE.InstancedMesh(this.unitBox, this.lightMat, carCount * 4);
      for (const m of [body, cabin, wheels, lights]) {
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.carMeshes = { body, cabin, wheels, lights };
      for (let i = 0; i < carCount; i++) {
        const st = traffic.cars[i]!;
        _c.set(CAR_COLORS[st.color % CAR_COLORS.length]!);
        body.setColorAt(i, _c);
        // lights: 2 white front + 2 red rear
        for (let k = 0; k < 4; k++) {
          _c.set(k < 2 ? "#fff2cc" : "#b5171b");
          lights.setColorAt(i * 4 + k, _c);
        }
      }
      if (body.instanceColor) body.instanceColor.needsUpdate = true;
      if (lights.instanceColor) lights.instanceColor.needsUpdate = true;
    }

    const pedCount = pedestrians.pedestrians.length;
    if (models && ((models.characters.length ?? 0) > 0 || models.krampus)) {
      this.pedCharacterRenderer = createPedCharacterRenderer(
        pedestrians.pedestrians, models!.characters, models!.krampus, seed,
      );
      this.addModelGroup(this.pedCharacterRenderer.group);
    } else if (pedCount > 0) {
      const torso = new THREE.InstancedMesh(this.torsoGeo, this.material, pedCount);
      const head = new THREE.InstancedMesh(this.headGeo, this.material, pedCount);
      const hair = new THREE.InstancedMesh(this.hairGeo, this.material, pedCount);
      const legs = new THREE.InstancedMesh(this.legGeo, this.material, pedCount * 2);
      const arms = new THREE.InstancedMesh(this.armGeo, this.material, pedCount * 2);
      for (const m of [torso, head, hair, legs, arms]) {
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.pedMeshes = { torso, head, hair, legs, arms };
      for (let i = 0; i < pedCount; i++) {
        const st = pedestrians.pedestrians[i]!;
        const shirt = new THREE.Color(PED_SHIRTS[st.look.shirt % PED_SHIRT_COUNT]!);
        const pants = new THREE.Color(PED_PANTS[st.look.pants % PED_PANTS_COUNT]!);
        const skin = new THREE.Color(PED_SKIN[st.look.skin % PED_SKIN_COUNT]!);
        const hairCol = new THREE.Color(PED_HAIR[st.look.hair % PED_HAIR_COUNT]!);
        torso.setColorAt(i, shirt);
        arms.setColorAt(i * 2, shirt);
        arms.setColorAt(i * 2 + 1, shirt);
        legs.setColorAt(i * 2, pants);
        legs.setColorAt(i * 2 + 1, pants);
        head.setColorAt(i, skin);
        hair.setColorAt(i, hairCol);
      }
      for (const m of [torso, head, hair, legs, arms]) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }

    scene.add(this.group);
    this.sync();
  }

  /** Model groups stay separate from fallback meshes so tests can count
   * draw children by feature and dispose each renderer independently. */
  private addModelGroup(group: THREE.Group): void {
    this.group.add(group);
  }

  /** Advance skinned character clips (fallback instanced meshes need none). */
  advance(dt: number): void {
    this.pedCharacterRenderer?.advance(dt);
  }

  sync(): void {
    this.syncCars();
    this.syncPedestrians();
  }

  private syncCars(): void {
    if (this.carModelRenderer) {
      this.visibleCars = this.carModelRenderer.update(
        this.traffic.cars, this.heightAt,
      );
      return;
    }
    if (!this.carMeshes) return;
    const cars = this.traffic.cars;
    const { body, cabin, wheels, lights } = this.carMeshes;
    let visible = 0;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]!;
      const d = CAR_DIMS[car.model % CAR_DIMS.length] ?? CAR_DIMS[0]!;
      const gy = this.heightAt(car.x, car.z);
      const y = gy ?? 0;
      const show = gy !== null;
      if (show) visible++;
      const base = baseMatrix(
        _base, car.x, y, car.z, car.heading, 1, car.roll ?? 0, car.pitch ?? 0,
      );
      if (!show) base.makeScale(0, 0, 0);
      const bodyH = d.bodyH;
      const cabinBottom = d.bodyY + bodyH;
      composePart(_part, base, 0, d.bodyY + bodyH / 2, 0, d.len * 0.96, bodyH, d.wid);
      body.setMatrixAt(i, _part);
      composePart(
        _part, base,
        -d.len * d.cabinOff,
        cabinBottom + d.cabinH / 2 - 0.02,
        0,
        d.len * d.cabinLen,
        d.cabinH,
        d.wid * 0.86,
      );
      cabin.setMatrixAt(i, _part);

      const wx = d.len * 0.30;
      const wz = d.wid * 0.44;
      const positions: Array<[number, number]> = [
        [wx, wz], [wx, -wz], [-wx, wz], [-wx, -wz],
      ];
      for (let k = 0; k < 4; k++) {
        const [px, pz] = positions[k]!;
        composePart(_part, base, px, WHEEL_R, pz, 1, 1, 1);
        wheels.setMatrixAt(i * 4 + k, _part);
      }
      const lightX = d.len * 0.482;
      const lightZ = d.wid * 0.30;
      const lightY = d.bodyY + bodyH * 0.62;
      const lightDefs: Array<[number, number]> = [
        [lightX, lightZ], [lightX, -lightZ],
        [-lightX, lightZ], [-lightX, -lightZ],
      ];
      for (let k = 0; k < 4; k++) {
        const [px, pz] = lightDefs[k]!;
        composePart(_part, base, px, lightY, pz, 0.05, 0.12, 0.22);
        lights.setMatrixAt(i * 4 + k, _part);
      }
    }
    body.instanceMatrix.needsUpdate = true;
    cabin.instanceMatrix.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
    this.visibleCars = visible;
  }

  private syncPedestrians(): void {
    if (this.pedCharacterRenderer) {
      this.visiblePedestrians = this.pedCharacterRenderer.update(
        this.pedestrians.pedestrians, this.heightAt,
      );
      return;
    }
    if (!this.pedMeshes) return;
    const peds = this.pedestrians.pedestrians;
    const { torso, head, hair, legs, arms } = this.pedMeshes;
    let visible = 0;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i]!;
      const gy = this.heightAt(p.x, p.z);
      const show = gy !== null;
      if (show) visible++;
      const base = baseMatrix(
        _base, p.x, (gy ?? 0) + (p.yOffset ?? 0), p.z,
        p.heading, p.scale, 0, p.lean ?? 0,
      );
      if (!show) base.makeScale(0, 0, 0);
      const amp = p.moving ? Math.min(1, p.speed / 1.3) : 0;
      const swing = Math.sin(p.phase) * 0.55 * amp;
      const armSwing = Math.sin(p.phase) * 0.42 * amp;

      composePart(_part, base, 0, 1.16, 0, 1, 1, 1);
      torso.setMatrixAt(i, _part);
      composePart(_part, base, 0, 1.64, 0, 1, 1, 1);
      head.setMatrixAt(i, _part);
      composePart(_part, base, 0, 1.70, -0.01, 1, 1, 1);
      hair.setMatrixAt(i, _part);

      composePart(_part, base, 0.105, HIP_Y, 0, 1, 1, 1, swing);
      legs.setMatrixAt(i * 2, _part);
      composePart(_part, base, -0.105, HIP_Y, 0, 1, 1, 1, -swing);
      legs.setMatrixAt(i * 2 + 1, _part);

      composePart(_part, base, 0.255, SHOULDER_Y, 0, 1, 1, 1, -armSwing);
      arms.setMatrixAt(i * 2, _part);
      composePart(_part, base, -0.255, SHOULDER_Y, 0, 1, 1, 1, armSwing);
      arms.setMatrixAt(i * 2 + 1, _part);
    }
    torso.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    hair.instanceMatrix.needsUpdate = true;
    legs.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    this.visiblePedestrians = visible;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const geo of [
      this.unitBox, this.wheelGeo, this.legGeo, this.armGeo,
      this.torsoGeo, this.headGeo, this.hairGeo,
    ]) geo.dispose();
    for (const m of [this.material, this.glass, this.wheelMat, this.lightMat]) {
      m.dispose();
    }
    for (const m of [this.carMeshes?.body, this.carMeshes?.cabin, this.carMeshes?.wheels, this.carMeshes?.lights]) {
      m?.dispose();
    }
    for (const m of [this.pedMeshes?.torso, this.pedMeshes?.head, this.pedMeshes?.hair, this.pedMeshes?.legs, this.pedMeshes?.arms]) {
      m?.dispose();
    }
    this.carModelRenderer?.dispose();
    this.pedCharacterRenderer?.dispose();
  }
}
