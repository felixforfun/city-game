// Street life for the Three.js build — everything here is data-driven or
// photo-grounded, no invented content:
//   * Shop signs use the real POI names/positions from OSM (assets/osm-scene.json),
//     matched to the nearest street-facing LoD2 wall. All sign faces share one
//     canvas atlas => one draw call for all signs.
//   * Furniture (lamps, benches, planters, bins, café parasols, fountains) is
//     styled after the licensed Maximilianstraße reference photos in
//     references/commons/ (white-globe lamps, wooden slat benches, stone
//     planters with red flowers, steel bin trio, yellow café parasols).
//   * Trees come from real OSM natural=tree nodes (assets/osm-trees.json).
// Geometry is accumulated into one merged mesh per material to keep draw calls
// low on iPad (same batching strategy as main-three.js).
import * as THREE from 'three';

const SIGN_SKIP = /brunnen|rathaus/i;
const PX_PER_M = 200; // atlas canvas scale: 200 px = 1 m in world space

function hash01(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h / 4294967296; }

// Merged-geometry batch: repeated copies of one template geometry, transformed,
// accumulated into a single BufferGeometry (one draw call per material).
function makeBatch(template) {
  const t = template.index ? template.toNonIndexed() : template;
  const tp = t.attributes.position.array, tn = t.attributes.normal.array, count = tp.length / 3;
  const pos = [], nor = [], idx = []; let base = 0;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nMat = new THREE.Matrix3();
  function addMatrix(m) {
    nMat.getNormalMatrix(m);
    for (let i = 0; i < tp.length; i += 3) {
      v.set(tp[i], tp[i + 1], tp[i + 2]).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.set(tn[i], tn[i + 1], tn[i + 2]).applyMatrix3(nMat).normalize(); nor.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < count; i++) idx.push(base + i);
    base += count;
  }
  return {
    add(tx, ty, tz, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
      addMatrix(new THREE.Matrix4().compose(
        new THREE.Vector3(tx, ty, tz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz)));
    },
    addMatrix,
    build(material, cast = true) {
      if (!base) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      return mesh;
    },
  };
}

// One atlas canvas holding every shop sign; returns {texture, rects}.
// rect.w/.h are the world-space size of the sign face ( metres ).
function makeSignAtlas(names) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.textBaseline = 'middle';
  const rects = []; let cx = 8, cy = 8, rowH = 0;
  for (const name of names) {
    const fs = 40; ctx.font = `600 ${fs}px Georgia, 'Times New Roman', serif`;
    let tw = ctx.measureText(name).width;
    if (tw > 620) { ctx.font = `600 ${Math.floor(fs * 620 / tw)}px Georgia, 'Times New Roman', serif`; tw = 620; }
    const w = Math.ceil(tw) + 44, h = 68;
    if (cx + w + 8 > 2048) { cx = 8; cy += rowH + 8; rowH = 0; }
    if (cy + h > 1024) break; // atlas full — remaining names skipped
    const dark = hash01(name) > .55;
    // board
    ctx.fillStyle = dark ? '#2f3a2e' : '#f1e9d6';
    ctx.strokeStyle = dark ? '#c9b98a' : '#4a4034'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(cx + 2, cy + 2, w - 4, h - 4, 7); ctx.fill(); ctx.stroke();
    // text
    ctx.fillStyle = dark ? '#e8dcbc' : '#332e26';
    ctx.fillText(name, cx + w / 2 - tw / 2, cy + h / 2 + 2);
    rects.push({ u0: cx / 2048, v1: 1 - cy / 1024, u1: (cx + w) / 2048, v0: 1 - (cy + h) / 1024, w: w / PX_PER_M, h: h / PX_PER_M });
    cx += w + 8; rowH = Math.max(rowH, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { texture: tex, rects };
}

export function isCorridorPoi(p) {
  return !!(p.name && !SIGN_SKIP.test(p.name) && !p.leisure
    && (p.shop || p.amenity || p.tourism || p.historic)
    && Math.abs(p.position[0]) < 30 && Math.abs(p.position[1]) < 120);
}

// Match corridor POIs to street-facing LoD2 walls. Exported so main-three can
// skip ground-floor window rows under planned storefronts.
export function planSigns(places, walls) {
  const candidates = walls.filter(w => Math.abs(w.x) < 40 && (w.maxZ - w.minZ) >= 3.2 && w.maxY - w.minY > 3.4);
  const pois = places.filter(isCorridorPoi).map(p => ({ ...p, side: p.position[0] >= 0 ? 1 : -1 }));
  const plans = []; const usedWallZ = new Set();
  for (const p of pois) {
    const [px, pz] = p.position;
    let best = null, bd = 1e9;
    for (const w of candidates) {
      if (Math.sign(w.x) !== p.side) continue;
      // OSM nodes sit anywhere in the footprint — the z-gap to the wall's span
      // decides, x only has to agree on the street side.
      const zGap = Math.max(w.minZ - pz, pz - w.maxZ, 0);
      const d = .15 * Math.abs(w.x - px) + zGap;
      if (d < bd) { bd = d; best = w; }
    }
    if (!best || bd >= 14) continue;
    const z = Math.min(Math.max(pz, best.minZ + 1.2), best.maxZ - 1.2);
    const key = `${best.x.toFixed(1)}|${Math.round(z / 1.5)}`;
    if (usedWallZ.has(key)) continue;
    usedWallZ.add(key);
    plans.push({ name: p.name, wall: best, z });
  }
  return plans;
}

export function buildStreetLife({ scene, terrainAt, places = [], trees = [], walls = [], plans = null, flowerBoxes = [] }) {
  const out = { signs: 0 };
  if (!places.length && !trees.length) return out;
  const T = (x, z) => terrainAt(x, z);

  // ---- materials (palette from the reference photos) ----
  const std = (hex, rough, opts = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0, ...opts });
  const lampPostM = std(0x2f4a3c, .55, { metalness: .3 });
  const lampGlobeM = std(0xf5f2e6, .35, { emissive: 0xfff3d0, emissiveIntensity: .5 });
  const woodM = std(0x8a5f3c, .8);
  const doorWoodM = std(0x4a3626, .75);
  const steelM = std(0x9fa3a5, .4, { metalness: .85 });
  const darkMetalM = std(0x3a3f42, .5, { metalness: .7 });
  const stoneM = std(0x9a948a, .95);
  const foliageMs = [std(0x4d7a38, .9), std(0x3c6130, .9), std(0x6e7f3a, .9)];
  const flowerMs = [std(0xc0392e, .8), std(0xd97b3c, .8), std(0xd4b13a, .8)];
  const trunkM = std(0x5d4630, .95);
  const trunkDarkM = std(0x4a3826, .95);
  const parasolMs = [std(0xd9b23a, .85), std(0xb0563c, .85), std(0x40584a, .85), std(0x8a6d3b, .85)];
  const shopGlassM = std(0x10171a, .08, { metalness: .3, envMapIntensity: 1.6, transparent: true, opacity: .38 });
  // warm interior backing behind shop glazing — reads as a lit room at street level
  const shopInteriorM = std(0x5a4430, .9);
  shopInteriorM.emissive = new THREE.Color(0xffca7a); shopInteriorM.emissiveIntensity = .8;
  const waterM = std(0x31505a, .15, { metalness: .1, envMapIntensity: 1.6 });
  // glazed ceramic of the Maximilianstraße 20 drinking fountain (photo: jm70870)
  const ceramicM = std(0x2c4a78, .32, { metalness: .08, envMapIntensity: 1.2 });
  const awningColors = [0xe9dfc6, 0xf1e7d2, 0xdcd2b8, 0xd4c8ac]; // cream cloth, like the photos
  const awningMs = awningColors.map(c => std(c, .88));

  // template geometries
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cyl = new THREE.CylinderGeometry(.5, .5, 1, 10);
  const globe = new THREE.SphereGeometry(.5, 12, 8);
  const cone = new THREE.ConeGeometry(.5, 1, 9);
  const blob = new THREE.IcosahedronGeometry(.5, 1);
  const boxB = makeBatch(box), lampPostB = makeBatch(cyl), globeB = makeBatch(globe);
  const woodBs = [makeBatch(box), makeBatch(box), makeBatch(box)]; // two wood tones + dark painted
  const steelB = makeBatch(cyl), darkMetalB = makeBatch(box);
  const stoneB = makeBatch(cyl), stoneBoxB = makeBatch(box);
  const foliageBs = foliageMs.map(() => makeBatch(blob)), flowerBs = flowerMs.map(() => makeBatch(blob));
  const trunkBs = [makeBatch(cyl), makeBatch(cyl)], parasolBs = parasolMs.map(() => makeBatch(cone)), waterB = makeBatch(cyl);
  const ceramicB = makeBatch(cyl);
  const glassB = makeBatch(box), doorB = makeBatch(box);
  const frameB = makeBatch(box), interiorB = makeBatch(box);
  const awningBs = awningMs.map(() => makeBatch(box));

  // ---- shop signs: atlas + one merged quad mesh ----
  const signPlans = plans || planSigns(places, walls);
  const { texture: atlas, rects } = makeSignAtlas(signPlans.map(p => p.name));
  const quads = { pos: [], nor: [], uv: [], idx: [] }; let qi = 0;

  signPlans.forEach((plan, i) => {
    const rect = rects[i]; if (!rect) return;
    const { wall, z, name } = plan;
    const dir = wall.out, minY = wall.minY;
    out.signs++;
    const y = minY + 2.62, x = wall.x + dir * .09;
    const hw = rect.w / 2;
    // quad along z, facing ±x; winding + u orientation depend on the face side
    quads.pos.push(x, y, z - hw, x, y, z + hw, x, y + rect.h, z + hw, x, y + rect.h, z - hw);
    for (let k = 0; k < 4; k++) quads.nor.push(dir, 0, 0);
    const uL = dir > 0 ? rect.u1 : rect.u0;  // texture-left lands on viewer-left
    const uR = dir > 0 ? rect.u0 : rect.u1;
    quads.uv.push(uL, rect.v0, uR, rect.v0, uR, rect.v1, uL, rect.v1);
    if (dir > 0) quads.idx.push(qi, qi + 2, qi + 1, qi, qi + 3, qi + 2);
    else quads.idx.push(qi, qi + 1, qi + 2, qi, qi + 2, qi + 3);
    qi += 4;
    // storefront with layered depth: warm interior backing just off the wall,
    // glazing in front of it, dark frame reveal proud of the glass — fakes the
    // recessed bays the photo-facade games build as real geometry
    const span = Math.min(rect.w + .9, wall.maxZ - wall.minZ - .6);
    interiorB.add(wall.x + dir * .05, minY + 1.15, z, .03, 1.9, span);
    glassB.add(wall.x + dir * .1, minY + 1.15, z, .04, 2.0, span);
    // door in the middle of the glazing
    doorB.add(wall.x + dir * .12, minY + 1.1, z, .16, 2.2, 1.0);
    // dark frame: two piers + head
    frameB.add(wall.x + dir * .16, minY + 1.15, z - span / 2 + .09, .32, 2.35, .18);
    frameB.add(wall.x + dir * .16, minY + 1.15, z + span / 2 - .09, .32, 2.35, .18);
    frameB.add(wall.x + dir * .16, minY + 2.38, z, .32, .2, span + .28);
    // cream cloth awning sloping out over the pavement, valance at the hem
    const aw = awningBs[Math.floor(hash01(name) * awningMs.length) % awningMs.length];
    aw.add(x + dir * .52, minY + 3.02, z, 1.15, .05, span + .25, 0, 0, -dir * .38);
    aw.add(wall.x + dir * 1.02, minY + 2.78, z, .08, .24, span + .25);
  });
  if (qi) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(quads.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(quads.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(quads.uv, 2));
    g.setIndex(quads.idx);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      map: atlas, roughness: .65, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    scene.add(m);
  }

  // ---- fountains (OSM fountain nodes standing on Maximilianstraße) ----
  // OSM has exactly two in the corridor, both compact street fountains —
  // NOT basins: the glazed-ceramic drinking fountain at Maximilianstraße 20
  // (photo: Brunnen_Maximilianstra_e_20, references/commons/) and nothing else
  // mid-street. Named fountains beyond the building line (Trommlerbrunnen,
  // Narrenbrunnen) are off the street and stay out.
  for (const p of places) {
    const isFountain = p.leisure === 'fountain' || /brunnen/i.test(p.name || '');
    if (!isFountain) continue;
    const [px, pz0] = p.position;
    if (Math.abs(px) > 8 || Math.abs(pz0) > 112) continue;
    const y = T(px, pz0);
    // stacked glazed-ceramic column, bowl top with an arched carry handle
    ceramicB.add(px, y + .12, pz0, .6, .24, .6);         // base
    ceramicB.add(px, y + .45, pz0, .46, .42, .46);       // column 1
    ceramicB.add(px, y + .74, pz0, .54, .18, .54);       // ring
    ceramicB.add(px, y + .95, pz0, .44, .26, .44);       // column 2
    ceramicB.add(px, y + 1.18, pz0, .74, .26, .74);      // top bowl
    waterB.add(px, y + 1.29, pz0, .62, .05, .62);        // bowl water
    for (const dx of [-.24, .24]) ceramicB.add(px + dx, y + 1.42, pz0, .06, .3, .06); // handle posts
    ceramicB.add(px, y + 1.58, pz0, .54, .06, .08);      // handle bar
    waterB.add(px, y + 1.42, pz0, .05, .26, .05);        // jet under the arch
  }

  // ---- geranium boxes under street-facing window sills (photo detail) ----
  // Positions come from the building window pass; sills are absolute heights.
  for (const fb of (flowerBoxes || [])) {
    const fx = fb.x; // already street-proud of the wall from the window pass
    darkMetalB.add(fx, fb.y, fb.z, .22, .24, .95);        // planter hung on the sill
    foliageBs[1].add(fx, fb.y + .2, fb.z, .85, .2, .8);   // greenery strip
    for (const dz of [-.32, 0, .32]) {
      const fl = flowerBs[Math.floor(hash01(`g${fb.z.toFixed(1)}${dz}`) * 3) % 3];
      fl.add(fx, fb.y + .32, fb.z + dz, .17, .16, .17);
    }
  }

  // ---- regular furniture: lamps, benches, planters, bin trio ----
  // White-globe lamps on dark green posts (photo: jm67148 / 9932223773).
  // The lamp family stays uniform like the real street, but globe size steps.
  const lampZ = [-102, -54, -6, 42, 90];
  const lampZL = [-78, -30, 18, 66, 108];
  for (const [side, zs] of [[1, lampZ], [-1, lampZL]]) {
    for (const z of zs) {
      const x = side * 6.98, y = T(x, z);
      const g = (Math.floor(Math.abs(z) / 24) % 2) ? .3 : .38;
      lampPostB.add(x, y + 1.62, z, .11, 3.24, .11);
      globeB.add(x, y + 3.36, z, g, g * 1.12, g);
    }
  }
  // Benches: two lengths, two wood tones, alternating orientation —
  // most face the street from the building line, some sit along the edge.
  const benchZ = [[1, [-90, -42, 6, 54]], [-1, [-66, -18, 30, 78]]];
  let bi = 0;
  for (const [side, zs] of benchZ) {
    for (const z of zs) {
      const h = hash01(`b${bi++}${z}`);
      const x = side * 6.55, y = T(x, z);
      const len = h > .5 ? 2.0 : 1.5;
      const faceStreet = h > .25; // else the bench backs onto the street edge
      const b = woodBs[Math.floor(h * 3) % 3];
      for (const dz of [-len / 2 + .28, len / 2 - .28]) darkMetalB.add(x, y + .2, z + dz, .5, .4, .1);
      b.add(x, y + .44, z, .5, .06, len);                              // seat
      const backDx = faceStreet ? side * .2 : 0;
      const backDz = faceStreet ? 0 : (h > .75 ? len / 2 - .08 : -(len / 2 - .08));
      if (faceStreet) {
        darkMetalB.add(x + side * .2, y + .55, z, .06, .55, len);
        for (const dz of [-len / 2 + .2, len / 2 - .2]) b.add(x + side * .18, y + .78, z + dz, .3, .1, .12);
      } else {
        darkMetalB.add(x, y + .55, z + backDz, len * .8, .55, .06);
        for (const dx of [-.45, .45]) b.add(x + dx, y + .78, z + backDz, .12, .1, .3);
      }
    }
  }
  // Stone planters with bushes + red flowers (photo: jm67148 foreground).
  // Two sizes, three bush greens, three flower colours, mixed by hash.
  const planterZ = [[1, [-87, -39, 9, 57]], [-1, [-63, -15, 33, 81]]];
  let pi = 0;
  for (const [side, zs] of planterZ) {
    for (const z of zs) {
      const h = hash01(`p${pi++}${z}`);
      const x = side * 5.9, y = T(x, z);
      const len = h > .5 ? 1.7 : 1.3;
      stoneBoxB.add(x, y + .27, z, .95, .54, len);
      const fb = foliageBs[Math.floor(h * 3) % 3];
      fb.add(x, y + .82, z, 1.15, .8, len * .85);
      foliageBs[(Math.floor(h * 3) + 1) % 3].add(x + .2, y + .6, z + len * .28, .75, .5, len * .5);
      const fl = flowerBs[Math.floor(h * 27) % 3];
      for (const [fx, fz] of [[-.3, -.5], [.25, .45], [.05, 0]]) {
        fl.add(x + fx, y + 1.05, z + fz * len * .6, .14, .14, .14);
        fl.add(x + fx * .6, y + 1.18, z + fz * len * .42, .11, .11, .11);
      }
    }
  }
  // The three steel litter bins from the photo, grouped as in reality.
  {
    const x = 6.85, z = -46, y = T(x, z);
    for (let i = 0; i < 3; i++) steelB.add(x - i * .55, y + .38, z + (i % 2) * .12, .36, .76, .36);
  }

  // ---- café parasols + a table at real café/restaurant POIs ----
  // Only venues standing ON Maximilianstraße (|x| ≤ 7.2): POIs on parallel
  // streets or courtyards would otherwise drop parasols inside buildings.
  // Four canopy colours and two sizes, picked per venue.
  for (const p of places) {
    if (!['cafe', 'restaurant', 'fast_food', 'ice_cream'].includes(p.amenity)) continue;
    const [px, pz0] = p.position;
    if (Math.abs(px) > 7.2 || Math.abs(pz0) > 112) continue;
    const h = hash01(p.name || String(p.id));
    const side = px >= 0 ? 1 : -1;
    const x = Math.min(Math.abs(px), 5.2) * side;
    const z = pz0, y = T(x, z);
    const pb = parasolBs[Math.floor(h * 4) % 4];
    const r = h > .5 ? 1.25 : 1.05;
    for (const dz of [-1.1, 1.1]) {
      pb.add(x, y + 2.18, z + dz, r * 2, .8, r * 2);              // canopy
      lampPostB.add(x, y + 1.25, z + dz, .05, 2.5, .05);          // pole
      steelB.add(x, y + .72, z + dz, .8, .05, .8);                // table top
      lampPostB.add(x, y + .36, z + dz, .07, .72, .07);           // table leg
      darkMetalB.add(x - side * .75, y + .24, z + dz + .3, .45, .48, .45); // chair
      darkMetalB.add(x - side * .75, y + .62, z + dz + .45, .45, .55, .07); // chair back
    }
  }

  // ---- trees from OSM natural=tree nodes ----
  // canopy green varies, trunk tone varies
  for (const t of trees) {
    const h = hash01(String(t.id));
    const [x, z] = t.position, y = T(x, z);
    const th = 3.2 + h * 1.6;
    trunkBs[h > .5 ? 0 : 1].add(x, y + th * .3, z, .19, th * .6, .19);
    const r = 1.15 + hash01('c' + t.id) * .5;
    foliageBs[Math.floor(h * 3) % 3].add(x, y + th * .78, z, r * 2, r * 2.1, r * 2);
    foliageBs[(Math.floor(h * 3) + 2) % 3].add(x + r * .5, y + th * .62, z - r * .4, r * 1.4, r * 1.3, r * 1.4);
  }

  // ---- build: one mesh per material ----
  const add = (batch, mat) => { const m = batch.build(mat); if (m) scene.add(m); };
  add(boxB, stoneM); add(stoneBoxB, stoneM); add(steelB, steelM); add(lampPostB, lampPostM);
  add(globeB, lampGlobeM); add(darkMetalB, darkMetalM);
  woodBs.forEach((b, i) => add(b, [woodM, std(0x6e4a30, .8), std(0x3f4a44, .7)][i]));
  foliageBs.forEach((b, i) => add(b, foliageMs[i]));
  flowerBs.forEach((b, i) => add(b, flowerMs[i]));
  trunkBs.forEach((b, i) => add(b, i ? trunkDarkM : trunkM));
  parasolBs.forEach((b, i) => add(b, parasolMs[i]));
  add(waterB, waterM); add(ceramicB, ceramicM);
  add(frameB, darkMetalM); add(interiorB, shopInteriorM);
  add(glassB, shopGlassM); add(doorB, doorWoodM);
  awningBs.forEach((b, i) => add(b, awningMs[i]));
  return out;
}
