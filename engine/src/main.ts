import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import "./style.css";
import { installBenchOverlay } from "./debug/bench-overlay";
import { parseParams } from "./core/params";
import { describeProfile, resolveProfile } from "./core/profiles";
import { createFailurePanel, createShell } from "./core/shell";
import { createPhysicsDemo } from "./physics/init";
import { loadCityPack } from "./world/city-pack";
import { ChunkStreamer } from "./world/chunk-streamer";
import { GroundLayer } from "./world/ground-layer";
import { paintFacadeAtlas } from "./world/facade-atlas";
import { assignFacadeMaterials, createFacadeMaterial } from "./world/facade-material";
import { createPhysicsWorld } from "./world/physics-world";
import {
  ChunkColliders,
  chunkColliderData,
  collectColliderMeshes,
} from "./world/chunk-colliders";

const params = parseParams(window.location.search);
const profile = resolveProfile(params.profile || "desktop");

const container = document.getElementById("app");
if (!container) throw new Error("missing #app container");

const shell = createShell(profile);
const physicsWorld = await createPhysicsWorld();
const physics = await createPhysicsDemo(physicsWorld.world);
shell.onStep(() => physics.step());
const { scene, camera, sun } = shell;

// Small physics demo markers (A0 scaffold sanity: loop + Rapier still run
// alongside the streamed city).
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

// A2.2: load the city pack and stream chunks around the camera focus.
const cityId = params.city === "fixture" ? "_fixture" : params.city;
void (async () => {
  try {
    const pack = await loadCityPack(cityId);
    const streamer = new ChunkStreamer(pack, undefined, {
      l0Distance: profile.l0Distance,
      l1Distance: profile.l1Distance,
    });
    scene.add(streamer.object);

    // A2.3: terrain ground under the streamed chunks.
    const groundLayer = new GroundLayer(pack, scene);
    const offLoaded = streamer.on("chunk:loaded", (e) => void groundLayer.add(e.id));
    const offUn = streamer.on("chunk:unloaded", (e) => groundLayer.remove(e.id));
    void offLoaded;
    void offUn;

    // A3.1: static colliders for chunks at L0 (~300 m around the focus).
    const colliders = new ChunkColliders(physicsWorld.world, physicsWorld.worldGroups);
    const offColl = streamer.on("chunk:loaded", (e) => {
      if (e.lod !== "l0") return;
      void (async () => {
        const data = await chunkColliderData(pack, e.id);
        colliders.add(e.id, data, collectColliderMeshes(e.object));
      })();
    });
    const offCollUn = streamer.on("chunk:unloaded", (e) => colliders.remove(e.id));
    void offColl;
    void offCollUn;
    window.__colliders = () => colliders.size;

    // A2.4: facade + roof material on the streamed wall/roof meshes.
    // Temporary night rig (scene-wide time of day is A2.8; this only
    // makes the lit windows verifiable until then).
    const night = params.time === "night";
    if (night) {
      scene.background = new THREE.Color(0x0c1320);
      shell.setNight();
    }
    const facadeCanvas = document.createElement("canvas");
    facadeCanvas.width = 8 * 128;
    facadeCanvas.height = 3 * 128;
    paintFacadeAtlas(facadeCanvas.getContext("2d")!);
    const facadeAtlas = new THREE.CanvasTexture(facadeCanvas);
    facadeAtlas.flipY = false;
    facadeAtlas.colorSpace = THREE.SRGBColorSpace;
    facadeAtlas.minFilter = THREE.LinearFilter;
    facadeAtlas.generateMipmaps = false;
    // night lit windows: `?time=night` (values: day default, dusk, night)
    const litRatio = night ? 0.38 : params.time === "dusk" ? 0.12 : 0;
    const facadeMat = createFacadeMaterial({ atlas: facadeAtlas, litRatio });

    // Frame the shadow frustum over the built chunk bounds.
    const s = pack.manifest.chunkSize;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of pack.manifest.chunks) {
      minX = Math.min(minX, c.ix * s);
      maxX = Math.max(maxX, (c.ix + 1) * s);
      minZ = Math.min(minZ, c.iz * s);
      maxZ = Math.max(maxZ, (c.iz + 1) * s);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const shadow = sun.shadow.camera;
    shadow.near = 50;
    shadow.far = 2000;   // sun sits ~800 m out; default far 500 clips the city
    shadow.left = -(maxX - minX) / 2;
    shadow.right = (maxX - minX) / 2;
    shadow.top = (maxZ - minZ) / 2;
    shadow.bottom = -(maxZ - minZ) / 2;
    shadow.updateProjectionMatrix();
    sun.shadow.normalBias = 0.5; // large ortho: avoid acne on flat ground
    sun.position.set(cx + 0.4 * (maxX - minX), 600, cz + 0.3 * (maxZ - minZ));
    sun.target.position.set(cx, 0, cz);
    scene.add(sun.target);

    const ext = Math.max(maxX - minX, maxZ - minZ);
    // Low oblique view across the city — street-ish first impression
    // instead of a 250 m aerial that reads as specks.
    camera.position.set(cx, Math.max(50, 0.06 * ext), cz + 0.26 * ext);
    camera.lookAt(cx, 8, cz - 0.12 * ext);

    // Interactive look-around (touch: 1 finger orbit, 2 pinch/pan).
    const controls = new OrbitControls(camera, shell.domElement);
    controls.target.set(cx, 8, cz);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49; // keep the camera above ground
    controls.minDistance = 30;
    controls.maxDistance = ext * 1.4;
    shell.onFrame(() => controls.update());

    const focus = new THREE.Vector2(cx, cz);
    shell.onFrame(() => streamer.update(focus));

    let facadeMeshes = 0;
    const offFacadeCount = streamer.on("chunk:loaded", (e) => {
      facadeMeshes += assignFacadeMaterials(e.object, facadeMat);
    });
    void offFacadeCount;

    installBenchOverlay();
    if (params.debug) {
      window.__cam = camera; // test API: camera manipulation in debug mode
      window.__scene = scene;
    }
    const total = pack.manifest.chunks.length;
    window.__benchInfo = () => {
      const st = streamer.stats();
      return (
        `three r${THREE.REVISION} · ${describeProfile(profile)} · ` +
        `${pack.manifest.city} v${pack.manifest.version} · ` +
        `chunks ${st.visible}/${total} (pending ${st.pending}, ` +
        `cached ${st.cached}) · facades ${facadeMeshes} · colliders ${colliders.size}`
      );
    };
    window.__benchInfo(); // populate before the first bench sample
  } catch (err) {
    createFailurePanel(
      `Could not load city "${cityId}": ` +
        (err instanceof Error ? err.message : String(err)),
    );
  }
})();

shell.onFrame((dt) => {
  spinningCube.rotation.x += dt * 0.7;
  spinningCube.rotation.y += dt * 1.1;
  const p = physics.boxBody.translation();
  const q = physics.boxBody.rotation();
  physicsCube.position.set(p.x, p.y, p.z);
  physicsCube.quaternion.set(q.x, q.y, q.z, q.w);
});
shell.start();
