import * as THREE from "three";
import "./style.css";
import { installBenchOverlay } from "./debug/bench-overlay";
import { parseParams } from "./core/params";
import { describeProfile, resolveProfile } from "./core/profiles";
import { createShell } from "./core/shell";
import { createPhysicsDemo } from "./physics/init";

const params = parseParams(window.location.search);
const profile = resolveProfile(params.profile || "desktop");

const container = document.getElementById("app");
if (!container) throw new Error("missing #app container");

const shell = createShell(profile);
const { scene, camera, sun } = shell;

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const spinningCube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x4f9dde, roughness: 0.45 }),
);
spinningCube.position.set(-1.2, 2.2, 0);
scene.add(spinningCube);

const physicsCube = new THREE.Mesh(
  new THREE.BoxGeometry(0.6, 0.6, 0.6),
  new THREE.MeshStandardMaterial({ color: 0xe08a3c, roughness: 0.5 }),
);
physicsCube.castShadow = true;
scene.add(physicsCube);

installBenchOverlay();
window.__benchInfo = () =>
  `three r${THREE.REVISION} · ${describeProfile(profile)}`;

const physics = await createPhysicsDemo();
shell.onStep(() => physics.step());
shell.onFrame((dt) => {
  spinningCube.rotation.x += dt * 0.7;
  spinningCube.rotation.y += dt * 1.1;
  const p = physics.boxBody.translation();
  const q = physics.boxBody.rotation();
  physicsCube.position.set(p.x, p.y, p.z);
  physicsCube.quaternion.set(q.x, q.y, q.z, q.w);
});

camera.position.set(4, 3.2, 6);
camera.lookAt(0, 1.2, 0);
sun.position.set(5, 8, 4);
shell.start();
