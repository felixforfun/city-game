import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import "./style.css";
import { installBenchOverlay } from "./debug/bench-overlay";
import { installGameApi, installPositionPicker } from "./core/game-api";
import { installShotMode } from "./core/shot-mode";
import { parseParams, resolveSessionSeed } from "./core/params";
import { describeProfile, resolveProfile } from "./core/profiles";
import { createFailurePanel, createShell, FIXED_STEP_HZ } from "./core/shell";
import { createPhysicsDemo } from "./physics/init";
import { loadCityPack } from "./world/city-pack";
import { ChunkStreamer } from "./world/chunk-streamer";
import { GroundLayer } from "./world/ground-layer";
import { paintFacadeAtlas } from "./world/facade-atlas";
import { assignRoadMaterials, createRoadMaterials } from "./world/roads-material";
import { PropsLayer } from "./world/props-layer";
import { BusinessSignLayer } from "./world/business-signs";
import { WaterLayer } from "./world/water-layer";
import { resolveWorldSpawn } from "./world/spawn";
import { SkyDome, parseSkyPanorama, parseTimeParam, type TimeOfDay } from "./world/sky";
import { nearestNamedStreet } from "./world/street-hud";
import { installMinimap } from "./world/minimap";
import { parseHarbor } from "./world/harbor";
import { parseSeagullFlocks, SeagullLayer } from "./world/seagulls";
import { parseZeppelins, ZeppelinLayer } from "./world/zeppelins";
import { HarborLayer } from "./world/harbor-layer";
import { assignFacadeMaterials, createFacadeMaterial } from "./world/facade-material";
import { createRoofMaterial } from "./world/roof-material";
import { createPhysicsWorld } from "./world/physics-world";
import {
  ChunkColliders,
  chunkColliderData,
  collectColliderMeshes,
} from "./world/chunk-colliders";
import {
  FEET_OFFSET, OnFootController, groundSpeedFromDisplacement,
} from "./world/character-controller";
import { FollowCamera } from "./world/spring-arm";
import { createInputBindings } from "./input/bindings";
import { installDriving, type Driving } from "./vehicles/driving";
import { ParkedCarManager } from "./vehicles/parked-cars";
import { installDrivingHud } from "./vehicles/driving-hud";
import { AmbientLife } from "./life/ambient-life";
import type { LifeHazard } from "./life/avoidance";
import { loadLifeModels } from "./life/models";
import { createPlayerNpc, parsePlayerNpc, type PlayerNpc } from "./life/player-npc";
import { parseLiveliness } from "./life/liveliness";
import { PlayerAvatar } from "./player/avatar";
import { loadLandmarkOverrides } from "./landmarks/visuals";
import { LandmarkDecorLayer, loadLandmarkDecor } from "./landmarks/decor";
import {
  LandmarkModelLayer,
  loadExternalLandmarks,
} from "./landmarks/external";
import { loadSurfaceTextures } from "./world/surface-textures";
import type { RoadGraph } from "./life/road-network";
import { createDrivingAudio } from "./audio/driving-audio";
import { GameEventBus } from "./gameplay/events";
import { TimerSystem } from "./gameplay/timers";
import {
  createPlaceIndex,
  PlaceResolver,
  type LandmarkContent,
  type PlaceChunkMeta,
} from "./gameplay/places";
import {
  createActivityRuntime,
  fetchActivity,
  type ActivityApi,
  type ActivityRuntime,
} from "./gameplay/activity-runtime";
import type { StorageLike } from "./gameplay/activity-host";

const params = parseParams(window.location.search);
const profile = resolveProfile(params.profile || "desktop");

const container = document.getElementById("app");
if (!container) throw new Error("missing #app container");

// Loading overlay: the world streams in asynchronously after the renderer
// starts, so show progress instead of a frozen empty sky/terrain frame.
const loadingEl = document.createElement("div");
loadingEl.id = "loading-overlay";
loadingEl.style.cssText =
  "position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;" +
  "align-items:center;justify-content:center;gap:14px;" +
  "background:rgba(14,20,26,0.82);color:#eef4f7;" +
  "font:600 15px/1.4 system-ui,sans-serif;text-align:center;padding:24px;" +
  "transition:opacity 0.25s ease;";
const spinnerEl = document.createElement("div");
spinnerEl.style.cssText =
  "width:34px;height:34px;border-radius:50%;" +
  "border:3px solid rgba(255,255,255,0.22);border-top-color:#eef4f7;" +
  "animation:cg-spin 0.9s linear infinite;";
const loadingText = document.createElement("div");
loadingText.textContent = params.lang === "de" || !params.lang
  ? "Stadt wird geladen …" : "Loading city …";
loadingEl.append(spinnerEl, loadingText);
const styleEl = document.createElement("style");
styleEl.textContent = "@keyframes cg-spin{to{transform:rotate(360deg)}}";
document.head.appendChild(styleEl);
document.body.appendChild(loadingEl);
let loadingHidden = false;
const hideLoading = () => {
  if (loadingHidden) return;
  loadingHidden = true;
  loadingEl.style.opacity = "0";
  window.setTimeout(() => loadingEl.remove(), 300);
};

const shell = createShell(profile);
const { scene, camera, sun } = shell;
const physicsWorld = await createPhysicsWorld();
const physics = await createPhysicsDemo(physicsWorld.world);
// A3.4: once driving is installed the vehicle system owns world.step (it needs
// the contact-force queue for damage); until then the A0 demo step runs.
let driving: Driving | null = null;
shell.onStep(() => { if (!driving) physics.step(); });

/** Absolute frame-y floor below any terrain (terrain sits around 0 in the
 * city frame): falling below this means the colliders were escaped. */
const VOID_Y = -25;

// A3.2: the player. Spawned once the city loads (on the terrain).
const player = new OnFootController(
  physicsWorld.world,
  physicsWorld.playerGroups,
  physicsWorld.playerQueryGroups,
);
const playerAvatar = new PlayerAvatar();
void playerAvatar.load();
scene.add(playerAvatar.root);
playerAvatar.setVisible(false);
let playerMoveX = 0;
let playerMoveZ = 0;
let playerRunning = false;
/** Horizontal speed from the last fixed simulation step (stable at any render rate). */
let playerGroundSpeed = 0;
const input = createInputBindings();

// Small physics demo markers (A0 scaffold sanity: loop + Rapier still run
// alongside the streamed city). Real cities don't get them: they sit in
// the streamed world otherwise.
const demoMarkers = params.city === "fixture";
const spinningCube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0x4f9dde, roughness: 0.45 }),
);
spinningCube.position.set(-1.2, 2.2, 0);
if (demoMarkers) scene.add(spinningCube);

const physicsCube = new THREE.Mesh(
  new THREE.BoxGeometry(0.6, 0.6, 0.6),
  new THREE.MeshStandardMaterial({ color: 0xe08a3c, roughness: 0.5 }),
);
physicsCube.castShadow = true;
if (demoMarkers) scene.add(physicsCube);

// A2.2: load the city pack and stream chunks around the camera focus.
const cityId = params.city === "fixture" ? "_fixture" : params.city;
void (async () => {
  try {
    const lang = params.lang || "de";
    const pack = await loadCityPack(cityId, {
      langs: Array.from(new Set(["de", "en", lang])),
    });
    const worldSpawn = resolveWorldSpawn(pack.content.world, params.spawn);
    const sessionSeed = resolveSessionSeed(params.seed);
    const events = new GameEventBus();
    const timers = new TimerSystem(events);
    // Optional road graph, shared by the street-name HUD and ambient life.
    const graphPromise: Promise<RoadGraph | null> = pack.manifest.roadGraph
      ? fetch(pack.file(pack.manifest.roadGraph))
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null);
    const streamer = new ChunkStreamer(pack, undefined, {
      l0Distance: profile.l0Distance,
      l1Distance: profile.l1Distance,
    });
    scene.add(streamer.object);

    const surfacePromise = loadSurfaceTextures();
    const modelsPromise = loadLifeModels();
    const overridesPromise = loadLandmarkOverrides(pack);

    // A2.3: terrain ground under the streamed chunks.
    const groundLayer = new GroundLayer(pack, scene, await surfacePromise);
    const offLoaded = streamer.on("chunk:loaded", (e) => void groundLayer.add(e.id));
    const offUn = streamer.on("chunk:unloaded", (e) => groundLayer.remove(e.id));
    void offLoaded;
    void offUn;

    // A2.6-thin: baked water meshes at their body level, water shader.
    const waterLayer = new WaterLayer(pack, scene);
    const waterPromise = waterLayer.loadAll().catch(() => 0);
    void waterPromise;

    // Data-driven harbor vessels and jetties at the resolved water level.
    const harborSpec = parseHarbor(pack.content.harbor);
    const harborWater = pack.manifest.water?.find(
      (w) => w.id === harborSpec.waterBody,
    ) ?? pack.manifest.water?.find((w) => w.id.startsWith("r/"));
    const harborLayer = new HarborLayer({
      spec: harborSpec,
      waterLevel: harborWater?.level ?? 0,
      scene,
    });
    const seagullLayer = new SeagullLayer(
      scene,
      parseSeagullFlocks(pack.content.harbor),
      harborWater?.level ?? 0,
    );
    const zeppelinLayer = new ZeppelinLayer(
      scene,
      parseZeppelins(pack.content.world),
    );

    // Unobtrusive minimap from the build's raster tiles (top-left).
    let minimapStreet = "";
    const minimapDir = new THREE.Vector3();
    const minimap = installMinimap({
      pack,
      visible: () => !shotActive && (playerSpawned || !!driving?.isDriving),
      streetName: () => minimapStreet,
      target: () => {
        const car = driving?.isDriving ? driving.system.driven : null;
        if (car) {
          const st = car.state();
          const rad = (st.headingDeg * Math.PI) / 180;
          return {
            x: st.position.x,
            z: st.position.z,
            dirX: Math.sin(rad),
            dirZ: -Math.cos(rad),
            speed: st.speedMs,
          };
        }
        if (!playerSpawned) return null;
        const p = player.body.translation();
        camera.getWorldDirection(minimapDir);
        return {
          x: p.x,
          z: p.z,
          dirX: minimapDir.x,
          dirZ: minimapDir.z,
          speed: Math.hypot(player.body.linvel().x, player.body.linvel().z),
        };
      },
    });

    // A2.7-thin: instanced simple props (tree / lamp / bench) per chunk.
    const propsLayer = new PropsLayer(pack, scene);
    const offProps = streamer.on("chunk:loaded", (e) => void propsLayer.add(e.id));
    const offPropsUn = streamer.on("chunk:unloaded", (e) => propsLayer.remove(e.id));
    void offProps;
    void offPropsUn;

    // A3.2 spawn handshake: window.__game.ready() resolves on first spawn.
    let signalSpawned: () => void = () => {};
    const spawnPromise = new Promise<boolean>((resolve) => {
      signalSpawned = () => resolve(true);
    });

    // A3.1: static colliders for chunks at L0 (~300 m around the focus).
    const colliders = new ChunkColliders(physicsWorld.world, physicsWorld.worldGroups);
    const decorLayer = new LandmarkDecorLayer(scene);
    void loadLandmarkDecor(pack).then((d) => decorLayer.set(d));
    const landmarkModels = new LandmarkModelLayer(scene);
    void loadExternalLandmarks(pack).then((models) => {
      landmarkModels.set(models);
      landmarkModels.group.updateWorldMatrix(true, true);
      for (const model of models) {
        colliders.addStatic(`landmark:${model.id}`, model.colliderMeshes);
      }
      landmarkModels.sync((x, z) => colliders.terrainHeight(x, z));
    });
    const businessSigns = new BusinessSignLayer(scene, pack.content.businesses);
    let playerSpawned = false;
    // `?activity=<id>` may start outside the initial city-centre chunks;
    // keep the streamer focused on that place until its collider exists so
    // the player never spawns over missing terrain.
    let activityFocus: { x: number; z: number } | null = null;
    const pendingGround: Array<{ x: number; z: number; run: () => void }> = [];
    const flushPendingGround = () => {
      for (let i = pendingGround.length - 1; i >= 0; i--) {
        const item = pendingGround[i]!;
        if (colliders.terrainHeight(item.x, item.z) === null) continue;
        pendingGround.splice(i, 1);
        item.run();
      }
    };
    const offColl = streamer.on("chunk:loaded", (e) => {
      if (e.lod !== "l0") return;
      void (async () => {
        const data = await chunkColliderData(pack, e.id);
        colliders.add(e.id, data, collectColliderMeshes(e.object));
        businessSigns.sync((x, z) => colliders.terrainHeight(x, z));
        landmarkModels.sync((x, z) => colliders.terrainHeight(x, z));
        flushPendingGround();
        // A3.2: spawn the player on the terrain at the configured start
        // point once the chunk holding that point has colliders ready.
        if (!playerSpawned && data) {
          const s = pack.manifest.chunkSize;
          const chunk = pack.manifest.chunks.find((c) => c.id === e.id)!;
          if (spawnX >= chunk.ix * s && spawnX < (chunk.ix + 1) * s &&
              spawnZ >= chunk.iz * s && spawnZ < (chunk.iz + 1) * s) {
            const spawnH = colliders.terrainHeight(spawnX, spawnZ);
            if (spawnH !== null) {
              player.spawn(spawnX, spawnH, spawnZ);
              const carH = colliders.terrainHeight(carSpawn.x, carSpawn.z) ?? spawnH;
              driving?.spawnCar(
                carSpawn.x, carH, carSpawn.z, carSpawn.headingDeg,
                worldSpawn.vehicleType,
              );
              playerAvatar.setVisible(true);
              controls.target.set(spawnX, spawnH + 1.2, spawnZ);
              camera.position.set(spawnX + 14, spawnH + 9, spawnZ + 26);
              playerSpawned = true;
              signalSpawned();
              if (!params.activity) hideLoading();
            }
          }
        }
      })();
    });
    const offCollUn = streamer.on("chunk:unloaded", (e) => colliders.remove(e.id));
    void offColl;
    void offCollUn;
    window.__colliders = () => colliders.size;

    // Dedicated original-player NPC near spawn, from content/world.json.
    // It is not part of the ambient crowd or the crowd template pool.
    const npcSpec = parsePlayerNpc(pack.content.world);
    let playerNpc: PlayerNpc | null = null;
    void modelsPromise.then((models) => {
      if (!npcSpec || !models.playerNpc) return;
      playerNpc = createPlayerNpc(models.playerNpc, npcSpec);
      scene.add(playerNpc.root);
    });

    // Street-name HUD (optional) and ambient city life (optional): both
    // derive from the road graph; failures are silent.
    let ambientLife: AmbientLife | null = null;
    void graphPromise.then(async (graph) => {
      if (!graph?.edges) return;
      const models = await modelsPromise;
      await waterPromise;
      // Current street name is drawn inside the mini map, not a separate HUD.
      let streetName = "";
      let streetTimer = 0;
      shell.onFrame((dt) => {
        streetTimer += dt;
        if (streetTimer < 0.2) return;
        streetTimer = 0;
        if (!playerSpawned) return;
        const c = driving?.carPosition();
        const pos = c ?? (() => {
          const p = player.body.translation();
          return { x: p.x, z: p.z };
        })();
        streetName = nearestNamedStreet(pos.x, pos.z, graph, 25)?.name ?? "";
        minimapStreet = streetName;
      });

      const cs = pack.manifest.chunkSize;
      let bMinX = Infinity, bMaxX = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
      for (const c of pack.manifest.chunks) {
        bMinX = Math.min(bMinX, c.ix * cs);
        bMaxX = Math.max(bMaxX, (c.ix + 1) * cs);
        bMinZ = Math.min(bMinZ, c.iz * cs);
        bMaxZ = Math.max(bMaxZ, (c.iz + 1) * cs);
      }
      if (Number.isFinite(bMinX)) {
        const hotspots = parseLiveliness(pack.content.liveliness);
        ambientLife = new AmbientLife({
          scene,
          graph,
          bounds: { minX: bMinX, maxX: bMaxX, minZ: bMinZ, maxZ: bMaxZ },
          focus: [(bMinX + bMaxX) / 2, (bMinZ + bMaxZ) / 2],
          heightAt: (x, z) => colliders.terrainHeight(x, z),
          models,
          hotspots,
          seed: sessionSeed,
          isWater: (x, z) => waterLayer.isWaterNear(x, z, 0.35),
          physics: {
            world: physicsWorld.world,
            vehicleGroups: physicsWorld.vehicleGroups,
          },
        });
      }
    });

    // A2.4: facade + roof material on the streamed wall/roof meshes.
    // A2.8-thin: fixed time of day — sky dome, fog colour, light levels
    // (?time=day|dusk|night); the dome also drives the facade lit windows.
    const time: TimeOfDay = parseTimeParam(params.time);
    const sky = new SkyDome(
      scene, profile.farPlane * 0.9, time,
      parseSkyPanorama(pack.content.world),
    );
    sky.apply(time, { fog: scene.fog as THREE.Fog, hemi: shell.hemi, sun: shell.sun });
    const night = time === "night";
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
    const facadeMat = createFacadeMaterial({
      atlas: facadeAtlas,
      litRatio,
      overrides: await overridesPromise,
    });
    const identity = pack.content.identity as
      | { palettes?: { roofs?: { colors?: string[] } } }
      | undefined;
    const roofMat = createRoofMaterial({
      palette: identity?.palettes?.roofs?.colors,
    });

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
    const spawnX = worldSpawn.player?.x ?? cx;
    const spawnZ = worldSpawn.player?.z ?? cz;
    const spawnHeadingDeg = worldSpawn.player?.headingDeg ?? 0;
    const carSpawn = worldSpawn.vehicle ??
      { x: spawnX + 6, z: spawnZ, headingDeg: 0 };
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

    // Interactive look-around: OrbitControls owns the free orbit mode.
    const controls = new OrbitControls(camera, shell.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49; // keep the camera above ground
    controls.minDistance = 1.2;
    controls.maxDistance = ext * 1.4;

    // A3.3: third-person spring arm / first-person; C cycles modes.
    const followCam = new FollowCamera(camera, physicsWorld.world, player.collider, {
      distance: 4.5,
    });
    driving = installDriving({
      scene, camera, physics: physicsWorld, player,
      groundQuery: (x, z) => colliders.terrainHeight(x, z),
      voidY: VOID_Y,
    });
    const drivingHud = installDrivingHud(() => {
      const car = driving?.isDriving ? driving.system.driven : null;
      if (!car) return null;
      const st = car.state();
      return {
        speedKmh: st.speedKmh,
        health: st.health,
        damageLevel: st.damageLevel,
      };
    });
    // Drivable parked cars from OSM parking spots in loaded L0 chunks, with
    // a deterministic mix of body styles and per-type handling/audio.
    const parkedCars = driving ? new ParkedCarManager({
      driving,
      seed: sessionSeed,
      exclude: [
        { x: spawnX, z: spawnZ, radius: 3.6 },
        { x: carSpawn.x, z: carSpawn.z, radius: 4.6 },
      ],
    }) : null;
    if (parkedCars) {
      const offParkedLoad = streamer.on("chunk:loaded", (e) => {
        if (e.lod !== "l0") return;
        const chunk = pack.manifest.chunks.find((c) => c.id === e.id);
        const propsFile = chunk?.files.props;
        if (!propsFile) return;
        void fetch(pack.file(propsFile))
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { instances?: Record<string, number[][]> } | null) => {
            parkedCars.addChunk(e.id, data?.instances?.car_parked);
          })
          .catch(() => {});
      });
      const offParkedUnload = streamer.on("chunk:unloaded", (e) => {
        parkedCars.removeChunk(e.id);
      });
      void offParkedLoad;
      void offParkedUnload;
    }

    // Fictional shop signs on loaded chunk facades.
    const signChunks = new Set<string>();
    const offSignLoad = streamer.on("chunk:loaded", (e) => {
      if (signChunks.has(e.id)) return;
      const chunk = pack.manifest.chunks.find((c) => c.id === e.id);
      const metaFile = chunk?.files.meta;
      if (!metaFile) return;
      signChunks.add(e.id);
      void fetch(pack.file(metaFile))
        .then((r) => (r.ok ? r.json() : null))
        .then((meta) => {
          if (!meta || !signChunks.has(e.id)) return;
          businessSigns.setChunk(e.id, meta);
          businessSigns.sync((x, z) => colliders.terrainHeight(x, z));
        })
        .catch(() => {});
    });
    const offSignUnload = streamer.on("chunk:unloaded", (e) => {
      signChunks.delete(e.id);
      businessSigns.removeChunk(e.id);
    });
    void offSignLoad;
    void offSignUnload;

    // A5.1/A5.4/A5.6-thin: resolve content places from chunk metadata and
    // start `?activity=<id>` once the player has spawned.
    let activityRuntime: ActivityRuntime | null = null;
    let activityApi: ActivityApi | null = null;
    if (params.activity) {
      try {
        const metaPromises = pack.manifest.chunks
          .filter((c) => !!c.files.meta)
          .map(async (c) => {
            const resp = await fetch(pack.file(c.files.meta!));
            if (!resp.ok) throw new Error(`chunk meta ${c.id}: ${resp.status}`);
            return (await resp.json()) as PlaceChunkMeta;
          });
        const chunkMetas = await Promise.all(metaPromises);
        const landmarks = (pack.content.landmarks as { landmarks?: LandmarkContent[] } | undefined)
          ?.landmarks ?? [];
        const index = createPlaceIndex({
          chunkMetas,
          landmarks,
          heightAt: (x, z) => colliders.terrainHeight(x, z),
        });
        const places = new PlaceResolver(index);
        const activity = await fetchActivity(pack, params.activity);
        const dict = pack.i18n[lang] ?? pack.i18n.en ?? {};
        const fallbackDict = pack.i18n.en ?? {};
        const translate = (key: string, fallback?: string) =>
          dict[key] ?? fallbackDict[key] ?? fallback ?? key;
        let storage: StorageLike | undefined;
        try {
          if (window.localStorage) storage = window.localStorage;
        } catch {
          /* private mode / storage disabled: session-only bests */
        }
        const runtime = createActivityRuntime(activity, {
          cityId,
          pack,
          activityId: activity.id,
          places,
          events,
          timers,
          getPlayerPosition: () => {
            const p = player.body.translation();
            return { x: p.x, y: p.y, z: p.z };
          },
          getVehicle: () => {
            if (!driving?.isDriving || !driving.system.driven) return null;
            const st = driving.system.driven.state();
            return {
              position: st.position,
              speedMs: st.speedMs,
              damage: Math.max(0, 100 - st.health),
            };
          },
          isInVehicle: () => !!driving?.isDriving,
          teleport: (pos) => {
            if (driving?.isDriving) driving.toggle();
            const h = colliders.terrainHeight(pos.x, pos.z);
            player.spawn(pos.x, h ?? pos.y, pos.z);
          },
          translate,
          storage,
        });
        activityRuntime = runtime;
        activityApi = runtime.api;
        if (params.debug) {
          window.__activity = runtime;
          window.__events = events;
        }
        void spawnPromise.then(() => {
          if (!activityRuntime || activityRuntime.host.hasStarted) return;
          const start = activityRuntime.host.resolve(activity.start);
          const begin = () => {
            if (!activityRuntime || activityRuntime.host.hasStarted) return;
            activityFocus = null;
            activityRuntime.api.start();
            hideLoading();
          };
          if (colliders.terrainHeight(start.x, start.z) !== null) {
            begin();
            return;
          }
          activityFocus = { x: start.x, z: start.z };
          pendingGround.push({ x: start.x, z: start.z, run: begin });
        });
      } catch (err) {
        console.error("activity:", err);
        hideLoading();
        const msg = document.createElement("div");
        msg.textContent =
          `Activity "${params.activity}" could not start: ` +
          (err instanceof Error ? err.message : String(err));
        msg.style.cssText =
          "position:fixed;left:50%;top:56px;transform:translateX(-50%);" +
          "padding:8px 12px;border-radius:8px;background:rgba(120,24,24,0.85);" +
          "color:#fff;font:600 13px system-ui,sans-serif;z-index:70;";
        document.body.appendChild(msg);
      }
    }
    // A5.10-thin: synthesized engine pitch + one CC0 ambience bed.
    const drivingAudio = createDrivingAudio({
      ambienceUrl: new URL("../assets/audio/ambience-oldtown.wav", import.meta.url).href,
      harborUrl: new URL("../assets/audio/ambience-harbor.wav", import.meta.url).href,
    });
    // A3 step 6 safety net on foot: last safe spot + void floor.
    player.setSafety((x, z) => colliders.terrainHeight(x, z), VOID_Y);
    // Face the spawn heading; the third-person boom sits opposite it.
    followCam.yaw = -THREE.MathUtils.degToRad(spawnHeadingDeg);
    followCam.pitch = 0.25;
    controls.enabled = false;

    // look: drag rotates the follow camera (any pointer, incl. the
    // right half of the screen); two-finger pinch zooms.
    const dragLook = new Map<number, { x: number; y: number }>();
    const pinchDist = () => {
      const pts = [...dragLook.values()];
      return pts.length < 2 ? 0
        : Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0),
          (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0));
    };
    let lastPinch = 0;
    const onPointerDown = (e: PointerEvent) => {
      dragLook.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (dragLook.size === 2) lastPinch = pinchDist();
    };
    const onPointerMove = (e: PointerEvent) => {
      const prev = dragLook.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      dragLook.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (followCam.mode === "orbit") return;
      if (dragLook.size === 1) {
        followCam.look(dx, dy);
      } else if (dragLook.size === 2) {
        const d = pinchDist();
        if (lastPinch > 0 && d > 0) followCam.zoom(lastPinch / d);
        lastPinch = d;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      dragLook.delete(e.pointerId);
      lastPinch = 0;
    };
    shell.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    const onWheel = (e: WheelEvent) => {
      if (followCam.mode !== "orbit") {
        followCam.zoom(1 + e.deltaY * 0.001);
      }
    };
    shell.domElement.addEventListener("wheel", onWheel, { passive: true });

    // camera mode action (C) cycles follow → first → orbit
    const applyCameraMode = () => {
      const orbit = followCam.mode === "orbit";
      controls.enabled = orbit;
      if (orbit) {
        const p = player.body.translation();
        controls.target.set(p.x, p.y + 0.4, p.z);
      }
      return followCam.mode;
    };
    shell.onStep(() => {
      const fired = input.takeActions();
      // Touch has no separate enter key: the ACT button fires "interact",
      // which currently means entering/exiting a vehicle (A5 will make it
      // context-sensitive once interactables exist).
      if (fired.includes("enter") || fired.includes("interact")) {
        const wasDriving = !!driving?.isDriving;
        driving?.toggle();
        if (!wasDriving && driving?.isDriving) {
          events.emit("vehicleEnter", { vehicleId: "car_compact" });
        } else if (wasDriving && !driving?.isDriving) {
          events.emit("vehicleExit", { vehicleId: "car_compact" });
        }
        if (!driving?.isDriving) applyCameraMode();
      }
      if (fired.includes("interact")) {
        events.emit("interact", { targetId: driving?.isDriving ? "car_compact" : "world" });
      }
      if (fired.includes("camera")) {
        if (driving?.isDriving) driving.cam.cycleMode();
        else applyCameraMode();
      }
    });

    // fixed-step controller update; camera-relative wish direction
    const wish = new THREE.Vector3();
    const right = new THREE.Vector3();
    shell.onStep(() => {
      const st = input.state;
      camera.getWorldDirection(wish);
      wish.y = 0;
      wish.normalize();
      right.set(-wish.z, 0, wish.x);
      if (driving) {
        driving.step(1 / FIXED_STEP_HZ, st); // drives the car and steps the world
        colliders.knockLampsForCars(driving.system.cars);
      }
      if (driving?.isDriving) { // the on-foot body is disabled while driving
        playerGroundSpeed = 0;
        return;
      }
      playerMoveX = wish.x * st.moveY + right.x * st.moveX;
      playerMoveZ = wish.z * st.moveY + right.z * st.moveX;
      playerRunning = st.run;
      const before = player.body.translation();
      const walked = player.update(1 / FIXED_STEP_HZ, {
        moveX: playerMoveX,
        moveZ: playerMoveZ,
        run: st.run,
        jump: st.jump,
      });
      playerGroundSpeed = groundSpeedFromDisplacement(
        walked.x - before.x, walked.z - before.z, 1 / FIXED_STEP_HZ,
      );
    });

    // Stream around what is actually moving: the driven car, else the
    // player capsule. A fixed focus left L0 chunks (and their colliders)
    // behind once the player walked or drove past ~300 m from spawn —
    // visible ground with no physics underneath, so vehicles fell
    // through into an abyss.
    const focus = new THREE.Vector2(spawnX, spawnZ);
    const focusVel = new THREE.Vector2();
    let harborAudioLevel = 0;
    const lastFocus = new THREE.Vector2(spawnX, spawnZ);
    let shotActive = false;
    let avatarFaced = false;
    const avatarFacing = new THREE.Vector3();
    // Activity host/HUD update after movement in the fixed-step loop.
    const activityForward = new THREE.Vector3();
    let lastPlayerX = 0;
    let lastPlayerZ = 0;
    let haveLastPlayer = false;
    shell.onStep((dt) => {
      if (!activityRuntime) return;
      const car = driving?.isDriving ? driving.system.driven : null;
      const carState = car?.state();
      const p = player.body.translation();
      const activePos = carState ? carState.position : { x: p.x, y: p.y, z: p.z };
      camera.getWorldDirection(activityForward);
      activityForward.y = 0;
      if (activityForward.lengthSq() < 1e-8) activityForward.set(0, 0, -1);
      activityForward.normalize();
      let speedKmh = carState?.speedKmh ?? 0;
      if (!carState) {
        if (haveLastPlayer) {
          const dist = Math.hypot(p.x - lastPlayerX, p.z - lastPlayerZ);
          speedKmh = dist < 5 ? (dist / dt) * 3.6 : 0;
        }
        lastPlayerX = p.x;
        lastPlayerZ = p.z;
        haveLastPlayer = true;
      }
      activityRuntime.update(
        dt,
        activePos,
        { x: activityForward.x, z: activityForward.z },
        speedKmh,
      );
      if (activityRuntime.host.hasStarted) hideLoading();
    });
    shell.onFrame((dt: number) => {
      const p = player.body.translation();
      const carP = driving?.carPosition();
      // Before the spawn handshake the capsule still sits at the origin;
      // stream around the configured spawn point until then. An activity
      // waiting for its start collider overrides the focus.
      const fx = activityFocus ? activityFocus.x : carP ? carP.x : playerSpawned ? p.x : spawnX;
      const fz = activityFocus ? activityFocus.z : carP ? carP.z : playerSpawned ? p.z : spawnZ;
      if (dt > 1e-4) {
        focusVel.set((fx - lastFocus.x) / dt, (fz - lastFocus.y) / dt);
        if (focusVel.length() > 60) focusVel.setLength(60);
      }
      lastFocus.set(fx, fz);
      focus.set(fx, fz);
      streamer.update(focus, focusVel);
      parkedCars?.update(dt, { x: fx, z: fz }, playerSpawned);
      const drivenCar = driving?.isDriving ? driving.system.driven : null;
      if (ambientLife) {
        const hazards: LifeHazard[] = [];
        if (playerSpawned) {
          const pv = player.body.linvel();
          hazards.push({
            x: p.x, z: p.z, radius: 0.55,
            vx: pv.x, vz: pv.z, kind: "player",
          });
        }
        if (drivenCar) {
          const hs = drivenCar.state();
          const cv = drivenCar.body.linvel();
          hazards.push({
            x: hs.position.x, z: hs.position.z, radius: 1.6,
            vx: cv.x, vz: cv.z, kind: "vehicle",
          });
        }
        ambientLife.update(dt, hazards);
        // Hitting an ambient car damages the driven car based on closing
        // speed (kinetic energy) and bleeds speed, so crashes scale with
        // impact speed instead of costing a flat amount.
        const impactRel2 = ambientLife.consumeImpacts();
        if (drivenCar && impactRel2 > 0) {
          // Both cars share the crumple energy; the player's half is
          // 0.5 * m * v_rel² * 0.5.
          const energy = 0.25 * drivenCar.def.mass * impactRel2;
          drivenCar.impactEnergy(energy);
          const lv = drivenCar.body.linvel();
          drivenCar.body.setLinvel(
            { x: lv.x * 0.45, y: lv.y, z: lv.z * 0.45 }, true,
          );
        }
        if (drivenCar) {
          for (const ev of drivenCar.consumeCrashEvents()) {
            drivingAudio.crash(ev.severity);
          }
        }
        ambientLife.sync();
        // Harbor ambience needs both a lively hotspot and shoreline
        // proximity, so the water bed does not follow the player inland.
        const camPos = camera.position;
        const crowd = ambientLife.livelinessAt(camPos.x, camPos.z);
        const shore = waterLayer.shoreProximityAt(camPos.x, camPos.z);
        harborAudioLevel = crowd * shore;
      }
      drivingAudio.update(
        dt, !!drivenCar, drivenCar?.state().speedMs ?? 0, harborAudioLevel,
        drivenCar?.def.audio ?? null, drivenCar?.handbrakeSkidLevel() ?? 0,
      );
      drivingHud.update();
      minimap.update();
      harborLayer.update(dt);
      seagullLayer.update(dt);
      zeppelinLayer.update(dt);
      decorLayer.sync((x, z) => colliders.terrainHeight(x, z));
      playerNpc?.update(dt, (x, z) => colliders.terrainHeight(x, z));
      colliders.syncKnockedLamps((chunkId, index, pos, quat) => {
        propsLayer.updateLamp(chunkId, index, pos, quat);
      });
      sky.follow(camera);
      if (shotActive) return; // shot mode owns the camera
      // player avatar + camera follow the capsule
      const speed = playerGroundSpeed;
      const showAvatar =
        playerSpawned && !shotActive && !driving?.isDriving && followCam.mode !== "first";
      if (playerSpawned && !avatarFaced) {
        followCam.forward(avatarFacing);
        playerAvatar.face(avatarFacing.x, avatarFacing.z);
        avatarFaced = true;
      }
      playerAvatar.update(dt, {
        x: p.x,
        yFeet: p.y - FEET_OFFSET,
        z: p.z,
        speed,
        moveX: playerMoveX,
        moveZ: playerMoveZ,
        grounded: player.isGrounded,
        running: playerRunning,
        visible: showAvatar,
      });
      if (driving?.frame(dt)) {
        controls.enabled = false;
      } else if (followCam.mode === "orbit") {
        controls.target.set(p.x, p.y + 0.4, p.z);
        controls.update();
      } else {
        followCam.update(dt, new THREE.Vector3(p.x, p.y, p.z));
      }
    });

    let facadeMeshes = 0;
    const offFacadeCount = streamer.on("chunk:loaded", (e) => {
      facadeMeshes += assignFacadeMaterials(e.object, facadeMat, roofMat);
    });
    void offFacadeCount;

    // A2.5-thin: asphalt + cobble on the streamed road meshes.
    let roadMeshes = 0;
    const roadMats = createRoadMaterials(await surfacePromise);
    const offRoadCount = streamer.on("chunk:loaded", (e) => {
      roadMeshes += assignRoadMaterials(e.object, roadMats);
    });
    void offRoadCount;
    const roadCount = () => roadMeshes;

    // A2.13-thin: `?shot=<id>` pins the camera and reports SHOT_READY.
    void installShotMode(pack, camera, {
      streamerIdle: () => streamer.stats().pending === 0,
      onRendered: (fn) => shell.onFrame(() => fn()),
    }).then((active) => {
      shotActive = active;
      if (active) playerAvatar.setVisible(false);
    });

    installBenchOverlay();
    if (params.debug) {
      window.__cam = camera; // test API: camera manipulation in debug mode
      window.__scene = scene;
      window.__player = player;
      window.__playerAvatar = playerAvatar;
      window.__playerNpc = () => playerNpc;
      window.__input = input.state;
      window.__world = physicsWorld.world;
      window.__rapier = RAPIER;
      window.__followCam = followCam;
      window.__driving = driving ?? undefined;
      window.__audio = drivingAudio;
      window.__seagulls = () => ({ count: seagullLayer.count, baseY: seagullLayer.baseY });
      window.__zeppelins = () => ({ count: zeppelinLayer.count, ships: zeppelinLayer.snapshot() });
      window.__waterAt = (x: number, z: number) => waterLayer.isWaterAt(x, z);
      window.__pedestrians = () => ambientLife?.pedestrians.snapshotPedestrians() ?? [];
      window.__ambientCarColliders = () => ambientLife?.crashedCarColliderCount() ?? 0;
      window.__v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

      // A2.12-thin: game test API + click position picker.
      let fpsAccum = 0;
      let fpsFrames = 0;
      let fpsValue = 0;
      shell.onFrame((dt) => {
        fpsAccum += dt;
        fpsFrames++;
        if (fpsAccum >= 1) {
          fpsValue = Math.round(fpsFrames / fpsAccum);
          fpsAccum = 0;
          fpsFrames = 0;
        }
      });
      installGameApi({
        playerSpawned: () => spawnPromise,
        terrainHeight: (x, z) => colliders.terrainHeight(x, z),
        spawn: (x, yFeet, z) => player.spawn(x, yFeet, z),
        playerPos: () => player.body.translation(),
        grounded: () => player.isGrounded,
        streamerStats: () => streamer.stats(),
        facadeCount: () => facadeMeshes,
        roadCount,
        lifeStats: () => ambientLife?.stats() ?? null,
        propCount: () => propsLayer.meshCount,
        fps: () => fpsValue,
        groundMeshes: () => groundLayer.objects(),
        activity: () => activityApi,
      });
      installPositionPicker(
        shell.renderer.domElement,
        camera,
        { groundMeshes: () => groundLayer.objects() },
      );
    }
    const total = pack.manifest.chunks.length;
    window.__benchInfo = () => {
      const st = streamer.stats();
      const failed = groundLayer.failedIds();
      return (
        `three r${THREE.REVISION} · ${describeProfile(profile)} · ` +
        `WebGL2 ${shell.renderer.capabilities.isWebGL2 ? "yes" : "NO"} ` +
        `maxTex ${shell.renderer.capabilities.maxTextureSize} · ` +
        `${pack.manifest.city} v${pack.manifest.version} · ` +
        `chunks ${st.visible}/${total} (pending ${st.pending}, ` +
        `cached ${st.cached}) · facades ${facadeMeshes} · colliders ${colliders.size}` +
        ` · ground ${groundLayer.count}` +
        (failed.length ? ` (FAILED ${failed.join(",")})` : "")
      ) +
      ` · player ${player.body.translation().x.toFixed(0)},` +
      `${player.body.translation().y.toFixed(1)},` +
      `${player.body.translation().z.toFixed(0)} ` +
      `${player.isGrounded ? "ground" : "air"}`;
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
  if (demoMarkers) {
    spinningCube.rotation.x += dt * 0.7;
    spinningCube.rotation.y += dt * 1.1;
    const p = physics.boxBody.translation();
    const q = physics.boxBody.rotation();
    physicsCube.position.set(p.x, p.y, p.z);
    physicsCube.quaternion.set(q.x, q.y, q.z, q.w);
  }
});
shell.start();
