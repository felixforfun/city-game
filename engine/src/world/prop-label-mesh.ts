/** Label-board mesh for the optional cafe_canopy_stall content label.

The stall itself stays instanced; a labelled row gets an additional
double-sided sign board on the counter front. */

import * as THREE from "three";

import { signBoardTexture } from "./sign-paint";

export function addStallLabel(
  out: THREE.Object3D[], row: number[], scene: THREE.Scene,
): void {
  const label = (row as unknown[])[6];
  if (typeof label !== "string" || !label.trim()) return;
  const yaw = ((row[3] ?? 0) * Math.PI) / 180;
  const s = row[4] ?? 1;
  const lz = 1.24 * s;
  const tex = signBoardTexture(label.slice(0, 30), "cafe", "fascia");
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.36),
    new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tex, roughness: 0.8, side: THREE.DoubleSide,
    }),
  );
  mesh.name = "props:cafe_canopy_stall:label";
  mesh.position.set(
    (row[0] ?? 0) + Math.sin(yaw) * lz,
    (row[1] ?? 0) + 2.05 * s,
    (row[2] ?? 0) + Math.cos(yaw) * lz,
  );
  mesh.rotation.y = yaw;
  mesh.scale.setScalar(s);
  scene.add(mesh);
  out.push(mesh);
}
