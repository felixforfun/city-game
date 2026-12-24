// Three.js port of the Maximilianstraße engine-benchmark scene.
// Same data (Bavarian LoD2 CityGML, DGM1 terrain, OSM overlays), same materials
// and lighting intent, same first-person touch controls as src/main.js — so the
// two builds can be compared on-device. The procedural fallback street is not
// ported; the benchmark runs on the real imported data (assets/*.json).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildStreetLife, planSigns } from './streetlife.js';

(() => {
  'use strict';

  const canvas = document.getElementById('renderCanvas');
  const loading = document.getElementById('loading');
  const intro = document.getElementById('intro');
  const statusEl = document.getElementById('sceneStatus');
  const distanceEl = document.getElementById('distance');
  const errorPanel = document.getElementById('errorPanel');

  const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
  const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 1.8);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  } catch (err) {
    console.error('WebGL initialisation failed', err);
    errorPanel.hidden = false; errorPanel.textContent = 'This browser could not initialise WebGL. Update Safari or try a newer iPad.';
    loading.classList.add('done'); return;
  }
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.73, 0.81, 0.84);
  scene.fog = new THREE.FogExp2(new THREE.Color(0.73, 0.81, 0.84).getHex(), 0.00155);

  // Prefiltered environment map gives glass and metal reflections (matches the
  // Babylon build's environmentIntensity of 0.38).
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    if ('environmentIntensity' in scene) scene.environmentIntensity = 0.38;
    pmrem.dispose();
  } catch (_) { /* lights-only fallback */ }

  const camera = new THREE.PerspectiveCamera(0.93 * 180 / Math.PI, innerWidth / innerHeight, 0.08, 360);
  camera.position.set(0, 1.68, 105);
  camera.rotation.order = 'YXZ';

  const hemi = new THREE.HemisphereLight(0xdfe9f2, 0x6b6055, 0.85);
  scene.add(hemi);
  // low, warm late-afternoon sun — the light the Maximilianstraße photos are in
  const sun = new THREE.DirectionalLight(0xffe0b0, 2.15);
  sun.position.set(70, 48, -40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isTouch ? 1024 : 1536, isTouch ? 1024 : 1536);
  const sc = sun.shadow.camera;
  sc.left = -110; sc.right = 110; sc.top = 150; sc.bottom = -150; sc.near = 1; sc.far = 320;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun); scene.add(sun.target);

  function seeded(seed) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }

  // LoD2 building ids are strings ('DEBYvAAAAABMkGj4') — hash them for stable
  // material variety. (Arithmetic on the string itself yields NaN, which
  // silently rendered every building with an undefined material.)
  function idHash(id) {
    const s = String(id); let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    // avalanche finisher (Math.imul: exact 32-bit multiplies — float64 would
    // overflow at these constants and destroy the low bits we select with)
    h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; h = Math.imul(h, 3266489909) >>> 0; h ^= h >>> 16;
    return h >>> 0;
  }

  // Procedural texture maps — same canvas painting as the Babylon build, wrapped
  // as THREE.CanvasTexture with sRGB colour space.
  function canvasTexture(canvas, repeat) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeat) t.repeat.set(repeat[0], repeat[1]);
    return t;
  }
  function makeCobbleTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 768; const ctx = c.getContext('2d');
    ctx.fillStyle = '#77766f'; ctx.fillRect(0, 0, 768, 768);
    const r = seeded(22418); const rows = 18; const h = 768 / rows;
    for (let y = -1; y < rows + 1; y++) {
      let x = (y % 2) * -22;
      while (x < 790) {
        const w = 34 + r() * 28; const hh = h * (0.63 + r() * 0.22);
        const shade = Math.floor(102 + r() * 55);
        ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 8})`;
        ctx.beginPath(); ctx.roundRect(x + 2, y * h + 2 + r() * 3, w - 3, hh, 3); ctx.fill();
        ctx.strokeStyle = 'rgba(32,34,32,.45)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(x + 5, y * h + 4, w * .55, 1.4);
        x += w;
      }
    }
    return canvasTexture(c, [2.4, 46]);
  }
  function makePlasterTexture(hex, seed) {
    const c = document.createElement('canvas'); c.width = c.height = 512; const ctx = c.getContext('2d');
    ctx.fillStyle = hex; ctx.fillRect(0, 0, 512, 512);
    const r = seeded(seed);
    for (let i = 0; i < 14500; i++) {
      const x = r() * 512, y = r() * 512, s = .3 + r() * 2.4;
      ctx.fillStyle = r() > .5 ? `rgba(255,255,255,${.018 + r() * .035})` : `rgba(71,58,43,${.012 + r() * .025})`;
      ctx.fillRect(x, y, s, s);
    }
    const g = ctx.createLinearGradient(0, 0, 512, 0); g.addColorStop(0, 'rgba(0,0,0,.045)'); g.addColorStop(.35, 'rgba(255,255,255,.025)'); g.addColorStop(1, 'rgba(0,0,0,.035)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    return canvasTexture(c);
  }
  function makeRoofTexture(base, seed) {
    const c = document.createElement('canvas'); c.width = c.height = 512; const ctx = c.getContext('2d');
    ctx.fillStyle = base; ctx.fillRect(0, 0, 512, 512); const r = seeded(seed);
    for (let row = 0; row < 30; row++) {
      const y = row * 18; const offset = row % 2 ? 0 : 15;
      for (let x = -25; x < 540; x += 31) { const v = Math.floor(r() * 22) - 11;
        ctx.fillStyle = `rgb(${Math.max(0, 118 + v)},${Math.max(0, 67 + v)},${Math.max(0, 49 + v)})`;
        ctx.fillRect(x + offset + 1, y + 1, 28, 15); ctx.strokeStyle = 'rgba(40,25,20,.55)'; ctx.lineWidth = 1; ctx.strokeRect(x + offset + 1, y + 1, 28, 15);
        ctx.fillStyle = 'rgba(255,230,205,.08)'; ctx.fillRect(x + offset + 3, y + 2, 18, 1);
      }
    }
    return canvasTexture(c, [2.2, 3.5]);
  }

  function standard(hex, rough = 0.9, map = null) {
    return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0, map });
  }
  function pbr(hex, rough = 0.82, metal = 0, map = null) {
    return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, map });
  }

  const mats = {};
  mats.road = pbr(0xffffff, .96, 0, makeCobbleTexture());
  mats.pavement = pbr(0xaaa395, .91);
  mats.curb = pbr(0x77766c, .86);
  mats.trim = standard(0xe4d8c3, .78);
  mats.darkTrim = standard(0x343633, .92);
  mats.base = standard(0x8f8a82, .92);            // granite plinth band
  // Window-interior atlas: 8 painted variants in a 4x2 grid (curtains, blinds,
  // lit rooms, reflections). Each 3-D pane samples one cell, so no two windows
  // read alike — the trick the photo-facade games use. Opaque: the interior
  // look lives in the texture, not in transparency.
  function makeWindowAtlas() {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
    const ctx = c.getContext('2d');
    const cell = (i, draw) => { ctx.save(); ctx.beginPath(); ctx.rect((i % 4) * 512, (i >> 2) * 512, 512, 512); ctx.clip(); ctx.translate((i % 4) * 512, (i >> 2) * 512); draw(); ctx.restore(); };
    const grad = (stops) => { const g = ctx.createLinearGradient(0, 0, 0, 512); for (const [o, col] of stops) g.addColorStop(o, col); ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512); };
    const rect = (x, y, w, h, col, a = 1) => { ctx.fillStyle = col; ctx.globalAlpha = a; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1; };
    cell(0, () => { grad([[0, '#d3e4ec'], [1, '#8fb0bd']]);                       // sky reflection
      for (const [x, y, r] of [[130, 120, 90], [330, 170, 70], [230, 90, 55]]) { ctx.fillStyle = '#ffffff'; ctx.globalAlpha = .3; ctx.beginPath(); ctx.ellipse(x, y, r, r * .45, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1; } });
    cell(1, () => { grad([[0, '#3b4046'], [1, '#565c62']]);                       // net curtain over dim room
      rect(0, 0, 512, 512, '#e8e4da', .5); rect(0, 0, 512, 512, '#ffffff', .22);
      for (let x = 10; x < 512; x += 34) rect(x, 0, 16, 512, '#f4f1e9', .5);
      rect(0, 470, 512, 42, '#d8d3c6', .8); });
    cell(2, () => { grad([[0, '#b5afa2'], [1, '#8f897c']]);                       // venetian blinds
      for (let y = 6; y < 512; y += 26) { rect(0, y, 512, 12, '#cfc9bc'); rect(0, y + 12, 512, 4, '#6f6a5f', .5); } });
    cell(3, () => { grad([[0, '#ffdf9e'], [.45, '#e8a75c'], [1, '#6e4326']]);      // warm lit room
      rect(60, 330, 130, 182, '#4a2c18', .85); rect(300, 300, 150, 212, '#3f2413', .8); rect(230, 380, 60, 60, '#ffd98f', .5); });
    cell(4, () => { grad([[0, '#33383d'], [1, '#181b1e']]);                       // dark unlit
      rect(0, 0, 170, 512, '#9fb4bc', .12); rect(330, 0, 182, 512, '#9fb4bc', .08); });
    cell(5, () => { grad([[0, '#31363b'], [1, '#4b5055']]);                       // curtains drawn aside
      for (let y = 0; y < 512; y += 30) { ctx.fillStyle = '#e9e4d8'; ctx.globalAlpha = .85; ctx.beginPath(); ctx.ellipse(70, y, 60, 22, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(442, y, 60, 22, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1; } });
    cell(6, () => { grad([[0, '#a8a398'], [1, '#8c877c']]);                       // half-lowered roller shutter
      for (let y = 6; y < 256; y += 24) { rect(0, y, 512, 11, '#b7b2a6'); rect(0, y + 11, 512, 4, '#63605a', .5); }
      rect(0, 256, 512, 256, '#b9cbd2', .9); rect(90, 280, 70, 220, '#ffffff', .22); });
    cell(7, () => { grad([[0, '#f4d9a0'], [.5, '#d8a866'], [1, '#7a4d2c']]);       // plant on the sill, warm light
      rect(0, 440, 512, 72, '#c9c2b2', .9);
      for (const [x, r] of [[120, 55], [200, 70], [300, 62], [390, 48]]) { ctx.fillStyle = '#2f4a2a'; ctx.beginPath(); ctx.ellipse(x, 430, r, r * 1.15, 0, 0, 7); ctx.fill(); } });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const windowAtlas = makeWindowAtlas();
  mats.glass = new THREE.MeshStandardMaterial({ map: windowAtlas, roughness: .38, metalness: .06, envMapIntensity: .8 });
  mats.glassLit = new THREE.MeshStandardMaterial({ map: windowAtlas, emissiveMap: windowAtlas, emissive: 0xffffff, emissiveIntensity: .5, roughness: .42, metalness: .04 });
  const roofMaterials = [
    pbr(0xffffff, .94, 0, makeRoofTexture('#7d4b3b', 77)),
    pbr(0xf3ead9, .94, 0, makeRoofTexture('#93614d', 103)),
  ];
  mats.roof = roofMaterials[0]; mats.roofLight = roofMaterials[1];
  mats.darkTrim.envMapIntensity = 0.3;

  const plasterPalette = ['#e2907c', '#dcbc8c', '#d08268', '#a3b3a4', '#a2bcc7', '#e7dccd', '#c99a7e', '#c2ad8f'];
  const plasterSets = ['painted_plaster_wall', 'grey_plaster_02', 'clay_plaster', 'damaged_plaster'];
  const plasterMaterials = plasterPalette.map((hex, i) => {
    const m = new THREE.MeshStandardMaterial({ roughness: .96, metalness: 0, map: makePlasterTexture(hex, 812 + i * 19) });
    m.map.colorSpace = THREE.SRGBColorSpace; return m;
  });
  // metres per texture tile per plaster set — sized so damaged plaster's brick
  // courses read ~7 cm (real weathered-brick scale); smoother stucco tiles
  // larger so repetition stays hidden
  const wallScale = new Map();
  {
    const tiles = { painted_plaster_wall: 2.6, grey_plaster_02: 2.2, clay_plaster: 2.0, damaged_plaster: 1.5 };
    plasterMaterials.forEach((m, i) => wallScale.set(m, tiles[plasterSets[i]] || 2.4));
  }

  // ---- PBR texture upgrade (Poly Haven CC0 sets, assets/textures/) ----
  // Procedural canvas textures above stay as fallback if the files can't load.
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');
  function loadTex(url, srgb = false) {
    return new Promise(res => texLoader.load(url, t => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      res(t);
    }, undefined, () => res(null)));
  }
  async function loadTextureSet(name) {
    const [diff, nor, arm] = await Promise.all([
      loadTex(`./assets/textures/${name}_diff.jpg`, true),
      loadTex(`./assets/textures/${name}_nor_gl.jpg`),
      loadTex(`./assets/textures/${name}_arm.jpg`),
    ]);
    return diff && nor ? { diff, nor, arm } : null;
  }
  function applyPbr(mat, set, opts = {}) {
    mat.map = set.diff; mat.normalMap = set.nor; mat.roughnessMap = set.arm || null;
    mat.normalScale = new THREE.Vector2(opts.normal ?? .7, opts.normal ?? .7);
    mat.roughness = opts.rough ?? 1;
    if (opts.color !== undefined) mat.color = new THREE.Color(opts.color);
    mat.needsUpdate = true;
    return mat;
  }
  // World-scale UVs only make sense once the tiled photo textures are in;
  // the procedural fallback keeps its normalised UVs and repeat settings.
  let roofWorldUv = false;

  // Sky gradient dome (same gradient as the Babylon build).
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#5e93bd'); g.addColorStop(.48, '#bfd4de'); g.addColorStop(1, '#eae0ca');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(330, 24, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false }));
    scene.add(sky);
  }

  let terrainGrid = null;
  function sampleTerrain(x, z) {
    if (!terrainGrid?.values?.length) return 0;
    const g = terrainGrid.grid;
    const gx = Math.min(Math.max((x - g.minX) / g.stepX, 0), g.columns - 1), gz = Math.min(Math.max((z - g.minZ) / g.stepZ, 0), g.rows - 1);
    const x0 = Math.floor(gx), z0 = Math.floor(gz), x1 = Math.min(g.columns - 1, x0 + 1), z1 = Math.min(g.rows - 1, z0 + 1), tx = gx - x0, tz = gz - z0;
    const a = terrainGrid.values[z0][x0], b = terrainGrid.values[z0][x1], c = terrainGrid.values[z1][x0], d = terrainGrid.values[z1][x1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  function patchGeometry(xMin, xMax, zMin, zMax, step = 1) {
    const nx = Math.max(1, Math.ceil((xMax - xMin) / step)), nz = Math.max(1, Math.ceil((zMax - zMin) / step));
    const positions = [], uvs = [], indices = [];
    for (let j = 0; j <= nz; j++) { const z = zMin + (zMax - zMin) * j / nz; for (let i = 0; i <= nx; i++) {
      const x = xMin + (xMax - xMin) * i / nx;
      positions.push(x, sampleTerrain(x, z), z); uvs.push(i / nx, j / nz);
    } }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, d = (j + 1) * (nx + 1) + i, c = d + 1;
      indices.push(a, c, b, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices); g.computeVertexNormals();
    return g;
  }

  // Box batching: transformed unit-box template accumulated into one geometry
  // per material (the three.js equivalent of the Babylon unbatchedBoxes flow).
  function makeBoxBatch() {
    const tpl = new THREE.BoxGeometry(1, 1, 1);
    const tp = tpl.attributes.position.array, tn = tpl.attributes.normal.array, tu = tpl.attributes.uv.array, ti = tpl.index.array;
    const buckets = new Map();
    function bucket(material) {
      let b = buckets.get(material);
      if (!b) { b = { pos: [], nor: [], idx: [], base: 0 }; buckets.set(material, b); }
      return b;
    }
    return {
      // uvRect = [u0, v0, uSpan, vSpan] maps the template's 0-1 face UVs into a
      // sub-rectangle (used by the window-interior atlas). Buckets that never
      // receive a uvRect stay UV-less, as before.
      add(cx, cy, cz, sx, sy, sz, material, uvRect) {
        const b = bucket(material);
        if (uvRect && !b.uv) b.uv = [];
        for (let i = 0; i < tp.length; i += 3) {
          b.pos.push(tp[i] * sx + cx, tp[i + 1] * sy + cy, tp[i + 2] * sz + cz);
          b.nor.push(tn[i], tn[i + 1], tn[i + 2]);
          if (uvRect) { const v = i / 3; b.uv.push(uvRect[0] + tu[v * 2] * uvRect[2], uvRect[1] + tu[v * 2 + 1] * uvRect[3]); }
        }
        for (let i = 0; i < ti.length; i++) b.idx.push(ti[i] + b.base);
        b.base += tp.length / 3;
      },
      buildAll() {
        for (const [material, b] of buckets) {
          if (!b.base) continue;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
          g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
          if (b.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
          g.setIndex(b.idx);
          // windows/curbs are flush with their wall — shadow casting from them
          // floods the shadow map for no visual gain (it cost ~half the frame)
          const m = new THREE.Mesh(g, material); m.castShadow = false; m.receiveShadow = true; scene.add(m);
        }
      }
    };
  }

  let street = null; const pavementMeshes = [], boxBatch = makeBoxBatch();
  function buildStreet() {
    const useTerrain = !!terrainGrid?.values?.length;
    const mk = (xMin, xMax, zMin, zMax, material) => {
      const g = useTerrain ? patchGeometry(xMin, xMax, zMin, zMax) : patchGeometry(xMin, xMax, zMin, zMax, 999);
      const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.castShadow = false; scene.add(m); return m;
    };
    if (useTerrain) {
      street = mk(-7.5, 7.5, -119, 119, mats.road); street.position.y = -0.035;
      for (const side of [-1, 1]) {
        pavementMeshes.push(mk(side < 0 ? -7.5 : 6.35, side < 0 ? -6.35 : 7.5, -119, 119, mats.pavement));
        boxBatch.add(side * 6.32, sampleTerrain(side * 6.32, 0) + .075, 0, .16, .15, 238, mats.curb);
      }
      statusEl.textContent = 'THREE.JS · BAVARIAN DGM1 TERRAIN';
    } else {
      street = mk(-7.5, 7.5, -119, 119, mats.road); street.position.y = -0.035;
      for (const side of [-1, 1]) {
        pavementMeshes.push(mk(side * 6.92 - .575, side * 6.92 + .575, -119, 119, mats.pavement));
        boxBatch.add(side * 6.32, .075, 0, .16, .15, 238, mats.curb);
      }
    }
  }

  // Per-surface UV mapping (matches the Babylon surfaceMesh logic) so merged
  // batches keep per-surface texture scale.
  function surfaceUVs(positions, material) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]); maxX = Math.max(maxX, positions[i]);
      minY = Math.min(minY, positions[i + 1]); maxY = Math.max(maxY, positions[i + 1]);
      minZ = Math.min(minZ, positions[i + 2]); maxZ = Math.max(maxZ, positions[i + 2]);
    }
    const vertical = (maxY - minY) > .5, uvs = [];
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      if (roofWorldUv && (material === mats.roof || material === mats.roofLight)) uvs.push(x / 1.3, z / 1.3);
      else if (material === mats.road || material === mats.roof || material === mats.roofLight) {
        uvs.push((x - minX) / Math.max(.01, maxX - minX), (z - minZ) / Math.max(.01, maxZ - minZ));
      } else if (vertical) {
        // world-scale wall UVs (m metres per tile per material)
        const s = wallScale.get(material) || 3;
        if (maxX - minX < maxZ - minZ) uvs.push(z / s, y / s); else uvs.push(x / s, y / s);
      } else uvs.push((x - minX) / 3, (z - minZ) / 3);
    }
    return uvs;
  }

  function addLoD2Windows(building, zones) {
    const all = (building.surfaces || []).flatMap(s => s.vertices || []); if (all.length < 3) return;
    const centroidX = all.reduce((a, p) => a + p[0], 0) / all.length, side = centroidX >= 0 ? 1 : -1;
    // emits one window recess: axisZ walls run along the street and face ±X,
    // axisX walls are cross-street gables facing ±Z (recess centred, glazed both sides)
    const put = (axisZ, cx, cz, wy, sgn, streetSide) => {
      // deterministic interior variant per window; ~30% read as lit rooms
      // (h % prime selectors — the hash's low bits are skewed, parity isn't uniform)
      const h = idHash(`w${Math.round(cx * 9)}|${Math.round(wy * 5)}|${Math.round(cz * 9)}`);
      const lit = h % 100 < 30, cell = h % 8;
      const uvR = [(cell % 4) * .25, (cell >> 2) * .5, .25, .5];
      // two-sided windows call put twice (sgn ±1); the recess box is shared,
      // so only the first call adds it — duplicates would z-fight
      const recess = streetSide || sgn === 1;
      if (axisZ) {
        if (recess) boxBatch.add(cx, wy, cz, .15, 1.72, 1.22, mats.darkTrim);    // dark recess
        boxBatch.add(cx - sgn * .085, wy, cz, .05, 1.46, .96, lit ? mats.glassLit : mats.glass, uvR); // glass
        for (const zOff of [-.57, .57]) boxBatch.add(cx - sgn * .13, wy, cz + zOff, .12, 1.8, .11, mats.trim); // jambs
        boxBatch.add(cx - sgn * .13, wy - .88, cz, .26, .13, 1.33, mats.trim);  // sill
        boxBatch.add(cx - sgn * .1, wy + .95, cz, .1, .15, 1.5, mats.trim);     // lintel
        if (streetSide && recess && flowerBoxes.length < 240 && h % 100 < 50) flowerBoxes.push({ x: cx - sgn * .1, y: wy - 1.02, z: cz, out: sgn });
      } else {
        if (recess) boxBatch.add(cx, wy, cz, 1.22, 1.72, .15, mats.darkTrim);
        boxBatch.add(cx, wy, cz - sgn * .085, .96, 1.46, .05, lit ? mats.glassLit : mats.glass, uvR);
        for (const xOff of [-.57, .57]) boxBatch.add(cx + xOff, wy, cz - sgn * .13, .11, 1.8, .12, mats.trim);
        boxBatch.add(cx, wy - .88, cz - sgn * .13, 1.33, .13, .26, mats.trim);
        boxBatch.add(cx, wy + .95, cz - sgn * .1, 1.5, .15, .1, mats.trim);
      }
    };
    // point-in-polygon (ray casting) — keeps windows off gable slopes and
    // prevents them floating outside the wall's actual outline
    const inRing = (u, v, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ui, vi] = ring[i], [uj, vj] = ring[j];
        if ((vi > v) !== (vj > v) && u < (uj - ui) * (v - vi) / (vj - vi) + ui) inside = !inside;
      }
      return inside;
    };
    for (const s of (building.surfaces || [])) {
      if (s.type !== 'WallSurface' || !s.vertices?.length) continue;
      const xs = s.vertices.map(p => p[0]), ys = s.vertices.map(p => p[1]), zs = s.vertices.map(p => p[2]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      // street-parallel walls and cross-street gables; the .7 m tolerance also
      // catches facades a few degrees off-axis (most of the street's stock)
      const alongZ = maxX - minX <= .7 && maxZ - minZ >= 2.0 && Math.abs((minX + maxX) / 2) < 40;
      const alongX = maxZ - minZ <= .7 && maxX - minX >= 2.0 && minX < 40 && maxX > -40;
      if (!alongZ && !alongX) continue;
      const ring2d = alongZ ? s.vertices.map(p => [p[2], p[1]]) : s.vertices.map(p => [p[0], p[1]]);
      const wallX = (minX + maxX) / 2, wallZ = (minZ + maxZ) / 2;
      // street face = the wall side pointing toward the street corridor
      // (east-side buildings face -X, west-side buildings face +X);
      // gables face a cross street, so their recess stays centred
      const streetFace = side > 0 ? wallX < centroidX - .6 : wallX > centroidX + .6;
      const face = alongZ && streetFace ? side : 0; // 0 = recess centred (visible from both sides)
      const floors = Math.max(1, Math.min(5, Math.floor((maxY - minY) / 3.1)));
      const span = alongZ ? maxZ - minZ : maxX - minX;
      const cols = Math.max(1, Math.min(6, Math.floor(span / 2.4)));
      for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
        const wy = minY + 1.35 + f * 3.05; if (wy + 1.0 > maxY - .25) continue;
        if (alongZ) {
          const wz = minZ + (c + .5) * span / cols;
          // planned storefronts replace the ground-floor window row
          if (f === 0 && face !== 0 && zones.some(z => Math.abs(z.x - wallX) < .5 && wz > z.minZ + .5 && wz < z.maxZ - .5)) continue;
          if (![[wz - .62, wy - .88], [wz + .62, wy - .88], [wz - .62, wy + .88], [wz + .62, wy + .88]]
            .every(([u, v]) => inRing(u, v, ring2d))) continue;
          const x = face !== 0 ? (face > 0 ? maxX : minX) - face * .07 : wallX;
          for (const sgn of (face !== 0 ? [face] : [1, -1])) put(true, x, wz, wy, sgn, face !== 0);
        } else {
          const wx = minX + (c + .5) * span / cols;
          if (![[wx - .62, wy - .88], [wx + .62, wy - .88], [wx - .62, wy + .88], [wx + .62, wy + .88]]
            .every(([u, v]) => inRing(u, v, ring2d))) continue;
          for (const sgn of [1, -1]) put(false, wx, wallZ, wy, sgn, false);
        }
      }
      // granite plinth band along the wall base (real Lindau Sockel)
      if (alongZ) boxBatch.add(wallX, minY + .3, wallZ, (maxX - minX) + .1, .6, span + .12, mats.base);
      else boxBatch.add(wallX, minY + .3, wallZ, span + .12, .6, (maxZ - minZ) + .1, mats.base);
      if (alongX) {
        // white stepped edging following the gable outline, as the photos show
        const steps = Math.max(2, Math.round(span / .45));
        for (let i = 0; i <= steps; i++) {
          const u = minX + (maxX - minX) * i / steps;
          let yTop = minY;
          for (let k = 0; k < ring2d.length; k++) {
            const a = ring2d[k], b2 = ring2d[(k + 1) % ring2d.length];
            if ((a[0] <= u) !== (b2[0] <= u)) {
              const t2 = (u - a[0]) / (b2[0] - a[0]);
              yTop = Math.max(yTop, a[1] + (b2[1] - a[1]) * t2);
            }
          }
          boxBatch.add(u, yTop + .02, wallZ, span / steps + .03, .13, (maxZ - minZ) + .16, mats.trim);
        }
      }
    }
  }

  async function loadJson(url) {
    try { const r = await fetch(url); if (!r.ok) return null; return await r.json(); }
    catch (_) { return null; }
  }

  async function useTerrain() {
    const data = await loadJson('./assets/terrain-grid.json'); if (!data?.values?.length) return false;
    terrainGrid = data;
    buildStreet();
    return true;
  }

  const storefrontWalls = [], flowerBoxes = [];
  async function useLoD2(places) {
    const data = await loadJson('./assets/lod2-buildings.json'); if (!data?.buildings?.length) return false;
    // pass 1: collect street-facing walls, then plan shop signs against the OSM POIs
    for (const building of data.buildings) {
      const all = (building.surfaces || []).flatMap(s => s.vertices || []);
      if (!all.length) continue;
      const centroidX = all.reduce((a, p) => a + p[0], 0) / all.length, side = centroidX >= 0 ? 1 : -1;
      for (const s of (building.surfaces || [])) {
        if (s.type !== 'WallSurface' || !s.vertices?.length) continue;
        const xs = s.vertices.map(p => p[0]), ys = s.vertices.map(p => p[1]), zs = s.vertices.map(p => p[2]);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const minZ = Math.min(...zs), maxZ = Math.max(...zs);
        if (maxX - minX < .22 && Math.abs((minX + maxX) / 2) < 40 && maxZ - minZ >= 3.2 && maxY - minY > 3.4) {
          storefrontWalls.push({ x: (minX + maxX) / 2, minY, maxY, minZ, maxZ, out: -side });
        }
      }
    }
    const plans = planSigns(places || [], storefrontWalls);
    // pass 2: merged geometry + windows (ground-floor rows skipped under planned storefronts)
    const batches = new Map();
    for (const building of data.buildings) {
      for (const s of (building.surfaces || [])) {
        if (!s.vertices?.length || !s.indices?.length) continue;
        const positions = []; for (const p of s.vertices) positions.push(p[0], p[1], p[2]);
        const material = s.type === 'RoofSurface' ? roofMaterials[idHash(building.id) % roofMaterials.length] : s.type === 'GroundSurface' ? mats.curb : plasterMaterials[idHash(building.id) % plasterMaterials.length];
        let batch = batches.get(material); if (!batch) { batch = { positions: [], indices: [], uvs: [] }; batches.set(material, batch); }
        const uvs = surfaceUVs(positions, material), base = batch.positions.length / 3;
        for (const p of positions) batch.positions.push(p);
        for (const i of s.indices) batch.indices.push(i + base);
        for (const uv of uvs) batch.uvs.push(uv);
      }
      addLoD2Windows(building, plans.map(p => p.wall));
      // rooftop clutter on every third building: TV antenna on the ridge
      const roofVs = (building.surfaces || []).filter(s => s.type === 'RoofSurface').flatMap(s => s.vertices || []);
      if (roofVs.length && idHash(building.id) % 3 === 0) {
        const top = Math.max(...roofVs.map(p => p[1]));
        const rx = roofVs.reduce((a, p) => a + p[0], 0) / roofVs.length, rz = roofVs.reduce((a, p) => a + p[2], 0) / roofVs.length;
        boxBatch.add(rx, top + .55, rz, .05, 1.15, .05, mats.darkTrim);   // mast
        boxBatch.add(rx, top + .92, rz, .66, .035, .035, mats.darkTrim); // upper crossbar
        boxBatch.add(rx, top + .62, rz, .38, .03, .03, mats.darkTrim);   // lower crossbar
      }
    }
    let n = 0;
    for (const [material, batch] of batches) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uvs, 2));
      g.setIndex(batch.indices); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, material); mesh.castShadow = true; mesh.receiveShadow = true;
      scene.add(mesh); n++;
    }
    statusEl.textContent = `THREE.JS · BAVARIAN LoD2 · ${data.buildings.length} BUILDINGS`;
    return plans;
  }

  async function useOsmPlaces() {
    const data = await loadJson('./assets/osm-scene.json'); if (!data) return null;
    const positions = [];
    for (const road of (data.roads || [])) {
      const raw = road.coordinates || []; if (!raw.length) continue;
      const mx = raw.reduce((a, p) => a + p[0], 0) / raw.length, mz = raw.reduce((a, p) => a + p[1], 0) / raw.length;
      if (Math.abs(mx) > 60 || Math.abs(mz) > 140) continue;
      if (raw.length < 2) continue;
      for (let i = 0; i < raw.length - 1; i++) {
        for (const p of [raw[i], raw[i + 1]]) positions.push(p[0], sampleTerrain(p[0], p[1]) + .04, p[1]);
      }
    }
    if (positions.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x73706a, transparent: true, opacity: .38 }));
      scene.add(lines);
    }
    return data;
  }

  // First-person controls — same state machine and tuning as the Babylon build.
  let yaw = 0, pitch = -.025, stickX = 0, stickY = 0, runHeld = false, lookPointer = null, lookX = 0, lookY = 0, dragging = false, mouseX = 0, mouseY = 0;
  const keys = Object.create(null); let started = false;
  const joystick = document.getElementById('joystick'), knob = document.getElementById('joystickKnob');
  function updateStick(e) { const r = joystick.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let dx = e.clientX - cx, dy = e.clientY - cy; const max = r.width * .34, len = Math.hypot(dx, dy); if (len > max) { dx = dx / len * max; dy = dy / len * max; } stickX = dx / max; stickY = dy / max; knob.style.transform = `translate(${dx}px,${dy}px)`; }
  joystick.addEventListener('pointerdown', e => { if (!started) return; e.preventDefault(); joystick.setPointerCapture(e.pointerId); updateStick(e); });
  joystick.addEventListener('pointermove', e => { if (e.buttons || e.pressure > 0) { e.preventDefault(); updateStick(e); } });
  function releaseStick() { stickX = 0; stickY = 0; knob.style.transform = 'translate(0px,0px)'; }
  joystick.addEventListener('pointerup', releaseStick); joystick.addEventListener('pointercancel', releaseStick); joystick.addEventListener('lostpointercapture', releaseStick);
  canvas.addEventListener('pointerdown', e => {
    if (!started) return;
    if (e.pointerType === 'touch') {
      if (e.clientX < innerWidth * .42) return;
      lookPointer = e.pointerId; lookX = e.clientX; lookY = e.clientY; canvas.setPointerCapture(e.pointerId);
    } else { dragging = true; mouseX = e.clientX; mouseY = e.clientY; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' && e.pointerId === lookPointer) { const dx = e.clientX - lookX, dy = e.clientY - lookY; lookX = e.clientX; lookY = e.clientY; yaw -= dx * .0046; pitch = Math.min(Math.max(pitch + dy * .0032, -.55), .34); }
    else if (dragging) { const dx = e.clientX - mouseX, dy = e.clientY - mouseY; mouseX = e.clientX; mouseY = e.clientY; yaw -= dx * .0034; pitch = Math.min(Math.max(pitch + dy * .0027, -.55), .34); }
  });
  function stopLook(e) { if (e.pointerId === lookPointer) lookPointer = null; dragging = false; }
  canvas.addEventListener('pointerup', stopLook); canvas.addEventListener('pointercancel', stopLook); canvas.addEventListener('lostpointercapture', stopLook);
  addEventListener('keydown', e => { keys[e.code] = true; }); addEventListener('keyup', e => { keys[e.code] = false; });
  const runButton = document.getElementById('runButton');
  runButton.addEventListener('pointerdown', e => { e.preventDefault(); runHeld = true; runButton.setPointerCapture(e.pointerId); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) runButton.addEventListener(ev, () => runHeld = false);
  document.getElementById('resetButton').addEventListener('click', () => { camera.position.set(0, 1.68, 105); yaw = 0; pitch = -.025; });
  document.getElementById('enterButton').addEventListener('click', () => { intro.classList.add('hidden'); started = true; });

  const clock = new THREE.Clock();
  let frameCount = 0, qualityTimer = 0, reduced = false;
  function render() {
    const dt = Math.min(.05, clock.getDelta());
    if (started) {
      let f = -stickY, s = stickX;
      if (keys.KeyW || keys.ArrowUp) f += 1; if (keys.KeyS || keys.ArrowDown) f -= 1;
      if (keys.KeyA || keys.ArrowLeft) s -= 1; if (keys.KeyD || keys.ArrowRight) s += 1;
      const len = Math.hypot(f, s); if (len > 1) { f /= len; s /= len; }
      const speed=(runHeld||keys.ShiftLeft||keys.ShiftRight)?7.4:4.15;
      const sinY=Math.sin(yaw),cosY=Math.cos(yaw);
      // Matches the Babylon build exactly: forward (sin yaw, -cos yaw), right (cos yaw, sin yaw).
      camera.position.x=Math.min(Math.max(camera.position.x+(sinY*f+cosY*s)*speed*dt,-6.55),6.55);
      camera.position.z=Math.min(Math.max(camera.position.z+(-cosY*f+sinY*s)*speed*dt,-114.5),114.5);
      if(terrainGrid?.values?.length)camera.position.y=sampleTerrain(camera.position.x,camera.position.z)+1.68;
      else camera.position.y=1.68;
      camera.rotation.set(pitch,-yaw,0);
      distanceEl.textContent = `${Math.round(115 - camera.position.z)} / 230 m`;
    }
    frameCount++;
    const now = performance.now();
    if (now - qualityTimer > 9000) {
      const avgFrame = frameCount ? 9000 / frameCount : 16;
      if (isTouch && avgFrame > 21 && !reduced) {
        renderer.setPixelRatio(dpr / 1.8); reduced = true;
        statusEl.textContent += ' · PERFORMANCE';
      }
      qualityTimer = now; frameCount = 0;
    }
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(render);

  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseStick(); });
  window.addEventListener('contextmenu', e => e.preventDefault());
  window.__benchInfo = () => `draws ${renderer.info.render.calls} · tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k`;

  (async () => {
    try {
      // Photo PBR textures first — geometry UVs depend on whether they loaded.
      const setNames = [...plasterSets, 'clay_roof_tiles_03', 'grey_roof_tiles', 'cobblestone_03'];
      const sets = await Promise.all(setNames.map(loadTextureSet));
      const plasterLoaded = sets.slice(0, plasterSets.length).filter(Boolean);
      if (plasterLoaded.length) {
        plasterMaterials.forEach((m, i) => applyPbr(m, plasterLoaded[i % plasterLoaded.length], { rough: .96, normal: 1.05 }));
      }
      const roofLoaded = sets.slice(plasterSets.length, plasterSets.length + 2).filter(Boolean);
      if (roofLoaded.length) {
        roofMaterials.forEach((m, i) => applyPbr(m, roofLoaded[i % roofLoaded.length], { color: i % 2 ? 0xf3ead9 : 0xffffff, normal: .7 }));
        roofWorldUv = true;
      }
      const cobbleSet = sets[sets.length - 1];
      if (cobbleSet) {
        // Road/pavement patches use normalised 0-1 UVs, so the world scale has
        // to be expressed as texture repeat. cobblestone_03 holds ~14 setts
        // per tile: a 2.1 m tile puts each sett at ~15 cm (real street size).
        const tile = 2.1;
        applyPbr(mats.road, cobbleSet, { rough: .95, normal: .8 });
        mats.road.map.repeat.set(15 / tile, 238 / tile);
        for (const k of ['normalMap', 'roughnessMap']) mats.road[k].repeat.set(15 / tile, 238 / tile);
        // pavement gets a clone of the same set, scaled for its 1.15 m strip
        const pav = { diff: cobbleSet.diff.clone(), nor: cobbleSet.nor.clone(), arm: cobbleSet.arm?.clone() };
        for (const t of [pav.diff, pav.nor, pav.arm]) if (t) { t.needsUpdate = true; t.repeat.set(1.15 / tile, 238 / tile); }
        mats.pavement = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .92, map: pav.diff, normalMap: pav.nor, roughnessMap: pav.arm || null, normalScale: new THREE.Vector2(.8, .8) });
      }
      // OSM data loads before LoD2: the sign plan decides which ground-floor
      // window rows get replaced by storefronts.
      const [osmData, treeData] = await Promise.all([
        loadJson('./assets/osm-scene.json'), loadJson('./assets/osm-trees.json'),
      ]);
      await useTerrain();
      const plans = await useLoD2(osmData?.places || []);
      boxBatch.buildAll(); // curbs + window boxes (batch spans both passes)
      useOsmPlaces();
      const life = buildStreetLife({
        scene, terrainAt: sampleTerrain,
        places: (osmData?.places || []), trees: (treeData?.trees || []), walls: storefrontWalls, plans, flowerBoxes,
      });
      if (plans) statusEl.textContent += ` · ${life.signs} SHOP SIGNS`;
      else statusEl.textContent = 'THREE.JS · NO LoD2 DATA (benchmark build; run scripts/import_lod2_citygml.py)';
      window.__benchBatchInfo = null;
      loading.classList.add('done'); setTimeout(() => loading.remove(), 650);
    } catch (err) { console.error(err); loading.classList.add('done'); }
  })();
})();
