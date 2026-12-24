import * as THREE from "three";
import "./style.css";
import { installBenchOverlay } from "./debug/bench-overlay";
import { createPhysicsDemo } from "./physics/init";

const container = document.getElementById("app");
if (!container) throw new Error("missing #app container");

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12171b);

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  100,
);
camera.position.set(4, 3.2, 6);
camera.lookAt(0, 1.2, 0);

scene.add(new THREE.HemisphereLight(0xdfe9f2, 0x6b6055, 1.2));
const sun = new THREE.DirectionalLight(0xffe0b0, 2.2);
sun.position.set(5, 8, 4);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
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
scene.add(physicsCube);

installBenchOverlay();
window.__benchInfo = () => `three r${THREE.REVISION}`;

const physics = await createPhysicsDemo();
const fixedStep = 1 / 60;
let accumulator = 0;
let lastTime = performance.now();

function animate(now: number): void {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  spinningCube.rotation.x += dt * 0.7;
  spinningCube.rotation.y += dt * 1.1;

  accumulator += dt;
  while (accumulator >= fixedStep) {
    physics.step();
    accumulator -= fixedStep;
  }
  const p = physics.boxBody.translation();
  const q = physics.boxBody.rotation();
  physicsCube.position.set(p.x, p.y, p.z);
  physicsCube.quaternion.set(q.x, q.y, q.z, q.w);

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
