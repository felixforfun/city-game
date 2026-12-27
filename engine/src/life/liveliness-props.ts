/** Street-performer props (plinth, easel, guitar/violin) placed from
 * data-driven liveliness hotspots. Simple low-poly meshes, no assets. */

import * as THREE from "three";

import type { LivelinessHotspot, PerformerSpec } from "./liveliness";

interface PropPlacement {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  baseY: number;
}

export class LivelinessProps {
  readonly group = new THREE.Group();
  private readonly placements: PropPlacement[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.MeshStandardMaterial[] = [];

  constructor(hotspots: readonly LivelinessHotspot[]) {
    this.group.name = "liveliness-props";
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.82 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x9a958c, roughness: 0.9 });
    const canvas = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.7 });
    this.materials.push(wood, stone, canvas, dark);
    for (const h of hotspots) {
      for (const p of h.performers) this.addPerformer(p, wood, stone, canvas, dark);
    }
  }

  private addPerformer(
    p: PerformerSpec,
    wood: THREE.MeshStandardMaterial,
    stone: THREE.MeshStandardMaterial,
    canvas: THREE.MeshStandardMaterial,
    dark: THREE.MeshStandardMaterial,
  ): void {
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = p.heading;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.placements.push({ mesh, x: p.x, z: p.z, baseY: y });
      return mesh;
    };
    if (p.prop === "plinth") {
      add(new THREE.BoxGeometry(0.85, 0.3, 0.85), stone, p.x, 0.15, p.z);
    } else if (p.prop === "easel") {
      const x = p.x + fx * 0.95;
      const z = p.z + fz * 0.95;
      const board = add(new THREE.BoxGeometry(0.72, 0.9, 0.05), canvas, x, 1.35, z);
      board.rotation.y = p.heading;
      add(new THREE.BoxGeometry(0.06, 1.35, 0.06), wood, x - fx * 0.25, 0.68, z - fz * 0.25);
      add(new THREE.BoxGeometry(0.06, 1.35, 0.06), wood, x + fx * 0.25, 0.68, z + fz * 0.25);
    } else if (p.prop === "guitar" || p.prop === "violin") {
      const size = p.prop === "guitar" ? 0.48 : 0.32;
      add(
        new THREE.BoxGeometry(size * 0.42, size * 0.55, size * 0.14),
        wood,
        p.x + fx * 0.28,
        1.05,
        p.z + fz * 0.28,
      );
      add(
        new THREE.BoxGeometry(size * 0.12, size * 0.75, size * 0.08),
        dark,
        p.x + fx * 0.28,
        1.12,
        p.z + fz * 0.28,
      );
    }
  }

  sync(heightAt: (x: number, z: number) => number | null): void {
    for (const p of this.placements) {
      const gy = heightAt(p.x, p.z);
      p.mesh.visible = gy !== null;
      if (gy !== null) p.mesh.position.y = gy + p.baseY;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
