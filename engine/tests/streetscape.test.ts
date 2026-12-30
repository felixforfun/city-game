import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import {
  buildPropGeometries,
  PROCEDURAL,
  RENDERED_PROP_SET,
  RENDERED_PROP_TYPES,
  VARIANT_COUNTS,
  variantFor,
} from "../src/world/prop-registry";
import { PropsLayer, UMBRELLA_VARIANTS, BOLLARD_VARIANTS } from "../src/world/props-layer";
import {
  buildBeerTableSetGeometry,
  buildBollardGeometry,
  buildCafeCanopyStallGeometry,
  buildCafeChairGeometry,
  buildCafeTableGeometry,
  buildDirectoryPylonGeometry,
  buildDisplayRackGeometry,
  buildPlanterGeometry,
  buildTrafficSignGeometry,
  buildUmbrellaVariant,
  buildWasteBasketGeometry,
  PLANTER_KINDS,
  TERRACE_BARRIER_VARIANTS,
  TRAFFIC_SIGN_VARIANTS,
  TREE_PIT_VARIANTS,
  UMBRELLA_COLOURS,
} from "../src/world/street-prop-geometry";
import {
  buildAwningGeometry,
  buildFlowerBoxGeometry,
  buildHangingBasketGeometry,
  buildLampVariantGeometry,
  buildManholeGeometry,
  buildMenuCaseGeometry,
  buildStormDrainGeometry,
  buildTerraceBarrierGeometry,
  buildTreePitGeometry,
  buildWallLanternGeometry,
} from "../src/world/street-detail-geometry";
import { PROP_SHAPES } from "../src/world/chunk-colliders";
import {
  SIGN_STYLES,
  clampFasciaWidth,
  clampMenuCaseMountY,
} from "../src/world/sign-styles";
import {
  BusinessSignLayer,
  parseBusinesses,
  placeBusinessSigns,
  type SignMeta,
} from "../src/world/business-signs";
import {
  FACADE_STYLES,
  FACADE_VARIANTS,
  FACADE_VARIANT_ROW,
  FACADE_VARIANT_ROWS,
  SHOPFRONT_STYLE_FRACTIONS,
  SHOPFRONT_VARIANT_ROW,
} from "../src/world/facade-styles";
import { FACADE_CELL_PX, paintFacadeAtlas } from "../src/world/facade-atlas";
import { createFacadeMaterial } from "../src/world/facade-material";
import { assignRoadMaterials, createRoadMaterials } from "../src/world/roads-material";
import { loadSurfaceTextures } from "../src/world/surface-textures";
import {
  MODEL_BY_TYPE,
  PROP_MODEL_SPECS,
  PROP_MODEL_URLS,
  loadPropModel,
  modelKeyFor,
} from "../src/world/prop-model-catalog";
import type { CityPack, Manifest } from "../src/world/city-pack";

function bounds(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return {
    min: b.min.clone(), max: b.max.clone(),
    w: b.max.x - b.min.x, h: b.max.y - b.min.y, d: b.max.z - b.min.z,
  };
}

function colours(g: THREE.BufferGeometry): string {
  const c = g.getAttribute("color");
  const out: string[] = [];
  for (let i = 0; i < c.count; i++) {
    out.push(`${c.getX(i).toFixed(3)},${c.getY(i).toFixed(3)},${c.getZ(i).toFixed(3)}`);
  }
  return out.join("|");
}

function hasColour(g: THREE.BufferGeometry, hex: number): boolean {
  const target = new THREE.Color(hex);
  const c = g.getAttribute("color");
  for (let i = 0; i < c.count; i++) {
    if (Math.abs(c.getX(i) - target.r) < 1e-3
        && Math.abs(c.getY(i) - target.g) < 1e-3
        && Math.abs(c.getZ(i) - target.b) < 1e-3) return true;
  }
  return false;
}

function packWith(): CityPack {
  const manifest: Manifest = {
    city: "_fixture", version: "test",
    frame: { crs: "EPSG:25832", origin: [500000, 5300000], h0: 100 },
    chunkSize: 250,
    chunks: [{
      id: "c_0_0", ix: 0, iz: 0, tier: "hero", district: "",
      files: { props: "chunks/c_0_0/props.json" },
    }],
  };
  return {
    manifest, content: {}, i18n: {},
    url: (rel: string) => `http://test/${rel}`,
    file: (rel: string) => `http://test/build/${rel}`,
  };
}

function withFetch(
  handler: (url: string) => Promise<Response>,
): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL) => handler(String(input))) as typeof fetch;
  return () => { globalThis.fetch = real; };
}

describe("ER-002..ER-025 prop registry and geometry", () => {
  it("builds grounded geometry for every rendered prop type", () => {
    const built = buildPropGeometries();
    const expected = [...RENDERED_PROP_TYPES].sort();
    expect(Object.keys(PROCEDURAL).sort()).toEqual(expected);
    expect(Object.keys(built).sort()).toEqual(expected);
    for (const type of RENDERED_PROP_TYPES) {
      expect(RENDERED_PROP_SET.has(type)).toBe(true);
      const geo = built[type]!;
      expect(geo.getAttribute("position").count).toBeGreaterThan(0);
      expect(geo.getAttribute("normal")).toBeTruthy();
      const b = bounds(geo);
      expect(Number.isFinite(b.min.y) && Number.isFinite(b.max.y)).toBe(true);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.1);
      expect(b.max.y).toBeGreaterThan(0.02);
    }
    // Negative control: unrendered legacy rows stay outside the registry.
    expect(RENDERED_PROP_SET.has("car_parked")).toBe(false);
    expect(PROCEDURAL.car_parked).toBeUndefined();
  });

  it("ER-002/007: umbrella variants and table/chair dimensions", () => {
    expect(UMBRELLA_VARIANTS).toBe(8);
    expect(UMBRELLA_COLOURS).toHaveLength(4);
    expect(VARIANT_COUNTS.cafe_umbrella).toBe(UMBRELLA_VARIANTS);
    for (let v = 0; v < 4; v++) {
      const b = bounds(buildUmbrellaVariant(v));
      expect(b.w).toBeGreaterThan(2.8);       // open canopy radius 1.55
      expect(b.max.y).toBeGreaterThan(2.4);
    }
    for (let v = 4; v < 8; v++) {
      const b = bounds(buildUmbrellaVariant(v));
      expect(b.w).toBeLessThan(0.8);          // bound closed folds over base
      expect(b.d).toBeLessThan(0.8);
      expect(b.max.y).toBeLessThan(2.5);
    }
    expect(colours(buildUmbrellaVariant(0))).not.toBe(colours(buildUmbrellaVariant(1)));
    expect(variantFor("cafe_umbrella", [1, 0, 2, 0, 1]))
      .toBe(variantFor("cafe_umbrella", [1, 0, 2, 0, 1]));
    expect(variantFor("cafe_umbrella", [1, 0, 2, 0, 1])).toBeLessThan(4);
    expect(variantFor("cafe_umbrella", [1, 0, 2, 0, 1, 5])).toBe(5);
    expect(bounds(buildCafeTableGeometry(0)).max.y).toBeGreaterThan(0.7);
    expect(bounds(buildCafeChairGeometry(0)).max.y).toBeGreaterThan(0.7);
  });

  it("ER-006/015/019/020: planter, bollard, sign and pylon variants", () => {
    const heights = PLANTER_KINDS.map((_, i) => bounds(buildPlanterGeometry(i, 1)).max.y);
    expect(heights[1]!).toBeGreaterThan(2.2); // tree box
    expect(heights[2]!).toBeGreaterThan(2.2); // topiary tub
    expect(heights[0]!).toBeLessThan(0.9);    // trough
    expect(heights[3]!).toBeLessThan(0.9);    // low box
    expect(heights[4]!).toBeLessThan(1.0);    // potted
    expect(colours(buildPlanterGeometry(0, 1))).toBe(colours(buildPlanterGeometry(0, 1)));
    expect(colours(buildPlanterGeometry(0, 1))).not.toBe(colours(buildPlanterGeometry(0, 2)));

    expect(BOLLARD_VARIANTS).toBe(5);
    expect(VARIANT_COUNTS.bollard).toBe(BOLLARD_VARIANTS);
    for (let v = 0; v < BOLLARD_VARIANTS; v++) {
      const b = bounds(buildBollardGeometry(v));
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.max.y).toBeGreaterThan(0.78);
      expect(b.max.y).toBeLessThan(1.12);
    }
    expect(hasColour(buildBollardGeometry(3), 0xc9312e)).toBe(true);
    expect(hasColour(buildBollardGeometry(3), 0xf2efe8)).toBe(true);
    expect(hasColour(buildBollardGeometry(0), 0xc9312e)).toBe(false);

    expect(TRAFFIC_SIGN_VARIANTS).toBe(5);
    const signDigests = new Set<string>();
    for (let v = 0; v < TRAFFIC_SIGN_VARIANTS; v++) {
      const g = buildTrafficSignGeometry(v);
      const b = bounds(g);
      expect(b.w).toBeGreaterThan(0.35);
      expect(b.w).toBeLessThan(0.7);
      expect(b.max.y).toBeGreaterThan(2.4);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      signDigests.add(colours(g) + "|" + g.getAttribute("position").count);
    }
    expect(signDigests.size).toBeGreaterThanOrEqual(4);
    expect(bounds(buildTrafficSignGeometry(99)).max.y).toBeCloseTo(
      bounds(buildTrafficSignGeometry(4)).max.y, 4,
    ); // unknown variant wraps
    expect(variantFor("traffic_sign", [0, 0, 0, 0, 1, 7])).toBe(2);

    const count = (panels: number) => buildDirectoryPylonGeometry(panels).getAttribute("position").count;
    expect(count(2)).toBe(count(3));           // clamped to 3..5
    expect(count(6)).toBe(count(5));
    expect(count(4)).toBeGreaterThan(count(3));
    expect(count(5)).toBeGreaterThan(count(4));
    expect(bounds(buildDirectoryPylonGeometry(4)).max.y).toBeGreaterThan(2.5);
    expect(bounds(buildDirectoryPylonGeometry(4)).w).toBeGreaterThan(0.7);
    expect(PROCEDURAL.directory_pylon!(0).getAttribute("position").count).toBe(count(3));
    expect(PROCEDURAL.directory_pylon!(2).getAttribute("position").count).toBe(count(5));
  });

  it("ER-016/017/018: furniture, stall, rack and waste/detail dimensions", () => {
    for (let v = 0; v < 3; v++) {
      const r = bounds(buildDisplayRackGeometry(v));
      expect(r.h).toBeGreaterThan(0.8);
      expect(bounds(buildWasteBasketGeometry(v)).h).toBeGreaterThan(0.85);
    }
    expect(colours(buildWasteBasketGeometry(0))).not.toBe(colours(buildWasteBasketGeometry(1)));
    const stall = bounds(buildCafeCanopyStallGeometry());
    expect(stall.w).toBeGreaterThanOrEqual(2.9);
    expect(stall.h).toBeGreaterThan(2.3);
    expect(stall.d).toBeGreaterThan(2.0);
    expect(stall.min.y).toBeGreaterThanOrEqual(-0.01);
    const beer = bounds(buildBeerTableSetGeometry());
    expect(beer.w).toBeCloseTo(2.2, 1);
    expect(beer.h).toBeCloseTo(0.8, 1);
    expect(beer.d).toBeGreaterThan(1.5);
    const vending = bounds(PROCEDURAL.vending_machine!(0));
    expect(vending.h).toBeGreaterThan(1.7);
    expect(vending.w).toBeCloseTo(0.9, 1);
    const postBox = bounds(PROCEDURAL.post_box!(0));
    expect(postBox.h).toBeGreaterThan(1.3);
    expect(postBox.w).toBeCloseTo(0.6, 1);
    const rack = bounds(PROCEDURAL.bicycle_parking!(0));
    expect(rack.h).toBeGreaterThan(0.7);
    expect(bounds(PROCEDURAL.bicycle!(0)).d).toBeGreaterThan(1.0);
  });

  it("ER-011/021/022/023/024/025: facade, barrier and ground details", () => {
    const lantern = buildWallLanternGeometry();
    const lb = bounds(lantern);
    expect(lb.max.y).toBeGreaterThan(3.2);
    expect(lb.max.z).toBeGreaterThan(0.6);
    const pos = lantern.getAttribute("position");
    const col = lantern.getAttribute("color");
    const glass = new THREE.Color(0xf1d489);
    let gy = 0; let gz = 0; let gn = 0;
    for (let i = 0; i < col.count; i++) {
      if (Math.abs(col.getX(i) - glass.r) < 1e-3
          && Math.abs(col.getY(i) - glass.g) < 1e-3) {
        gy += pos.getY(i); gz += pos.getZ(i); gn++;
      }
    }
    expect(gn).toBeGreaterThan(0);
    expect(gy / gn).toBeCloseTo(2.74, 2); // 3.1 mount - 0.36
    expect(gz / gn).toBeCloseTo(0.55, 2);
    const awning = bounds(buildAwningGeometry(2.4, 0));
    expect(awning.w).toBeCloseTo(2.4, 1);
    expect(awning.max.y).toBeGreaterThan(2.8);
    expect(awning.max.y).toBeLessThan(3.1);
    expect(awning.max.z).toBeGreaterThan(1.1);
    expect(colours(buildAwningGeometry(2.4, 0))).not.toBe(colours(buildAwningGeometry(2.4, 1)));
    const box = bounds(buildFlowerBoxGeometry(1.2, 0));
    expect(box.w).toBeCloseTo(1.2, 2);
    expect(colours(buildFlowerBoxGeometry(1.2, 0))).toBe(colours(buildFlowerBoxGeometry(1.2, 0)));
    expect(colours(buildFlowerBoxGeometry(1.2, 0))).not.toBe(colours(buildFlowerBoxGeometry(1.2, 1)));
    const basket = bounds(buildHangingBasketGeometry());
    expect(basket.max.y).toBeGreaterThan(2.8);
    expect(basket.max.z).toBeGreaterThan(0.5);
    const menu = bounds(buildMenuCaseGeometry());
    expect(menu.w).toBeCloseTo(0.5, 2);
    expect(menu.h).toBeCloseTo(0.8, 2);
    expect((menu.min.y + menu.max.y) / 2).toBeCloseTo(1.55, 2);
    expect(menu.max.z).toBeLessThan(0.16);
    expect(clampMenuCaseMountY(0.5)).toBe(1.4);
    expect(clampMenuCaseMountY(3)).toBe(1.7);
    expect(clampFasciaWidth(10, 5)).toBeLessThanOrEqual(4.7);
    expect(clampFasciaWidth(0.1, 10)).toBe(0.6);

    expect(TERRACE_BARRIER_VARIANTS).toBe(3);
    for (let v = 0; v < TERRACE_BARRIER_VARIANTS; v++) {
      const b = bounds(buildTerraceBarrierGeometry(v));
      expect(b.w).toBeCloseTo(1.2, 1);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.min.y).toBeLessThan(0.2);
    }
    expect(bounds(buildTerraceBarrierGeometry(1)).max.y).toBeLessThan(0.7);
    expect(bounds(buildTerraceBarrierGeometry(0)).max.y).toBeGreaterThan(0.85);
    expect(bounds(buildTerraceBarrierGeometry(2)).max.y).toBeGreaterThan(0.85);

    expect(TREE_PIT_VARIANTS).toBe(3);
    expect(bounds(buildTreePitGeometry(0)).w).toBeCloseTo(1.2, 1);
    expect(bounds(buildTreePitGeometry(1)).max.y).toBeLessThan(0.2);
    expect(bounds(buildTreePitGeometry(2)).max.y).toBeGreaterThan(0.75);

    const round = bounds(buildManholeGeometry(0));
    const square = bounds(buildManholeGeometry(2));
    expect(round.w).toBeCloseTo(0.72, 1);
    expect(square.w).toBeCloseTo(0.62, 1);
    expect(square.d).toBeCloseTo(0.5, 1);
    const drain = bounds(buildStormDrainGeometry());
    expect(drain.w).toBeCloseTo(0.5, 1);
    expect(drain.d).toBeCloseTo(0.38, 2);
    const lamp0 = buildLampVariantGeometry(0);
    const lamp1 = buildLampVariantGeometry(1);
    expect(bounds(lamp0).max.y).toBeGreaterThan(4.5);
    expect(bounds(lamp1).max.y).toBeGreaterThan(4.8);
    expect(hasColour(lamp1, 0xf1d489)).toBe(true);
    expect(hasColour(lamp0, 0xf1d489)).toBe(false);
    expect(VARIANT_COUNTS.lamp_street).toBe(2);
    expect(variantFor("lamp_street", [0, 0, 0, 0, 1])).toBe(0);
    expect(variantFor("lamp_street", [0, 0, 0, 0, 1, 1])).toBe(1);
  });

  it("ER-013/014/015/016/018/024: solid street props have colliders", () => {
    const required = [
      "cafe_table", "cafe_chair", "planter", "sandwich_board", "display_rack",
      "waste_basket", "bollard", "vending_machine", "post_box",
      "bicycle_parking", "bicycle", "beer_table_set", "cafe_canopy_stall",
      "bar_stool", "traffic_sign", "directory_pylon", "terrace_barrier",
      "advertising_column", "newsstand_kiosk", "tree", "lamp_street",
    ];
    for (const type of required) {
      const shape = PROP_SHAPES[type];
      expect(shape, type).toBeTruthy();
      expect(shape!.kind === "cylinder" || shape!.kind === "cuboid").toBe(true);
      expect(shape!.a).toBeGreaterThan(0);
      expect(shape!.b).toBeGreaterThan(0);
      expect(shape!.h).toBeGreaterThan(0);
    }
    // Negative control: facade/ground decals stay collider-free.
    for (const type of ["wall_lantern", "menu_case", "awning", "flower_box",
      "hanging_basket", "manhole_cover", "storm_drain", "tree_grate"]) {
      expect(PROP_SHAPES[type], type).toBeUndefined();
    }
  });
});

describe("ER-002..ER-025 PropsLayer rendering", () => {
  it("renders every generated row incl. labelled boards and menu cases", async () => {
    const rows: Record<string, unknown[][]> = {};
    RENDERED_PROP_TYPES.forEach((type, i) => {
      if (type === "wall") rows[type] = [[10, 2, 4, 30, 5.5, 2.5]];
      else if (type === "sandwich_board") rows[type] = [[i, 0, i, 0, 1, 0, "Frisches Brot"]];
      else if (type === "menu_case") rows[type] = [[i, 0, i, 0, 1, 0, "Tageskarte"]];
      else rows[type] = [[i, 0, i, 0, 1, 0]];
    });
    const restore = withFetch(async (url) => url.endsWith("props.json")
      ? new Response(JSON.stringify({ instances: rows }))
      : new Response("{}", { status: 404 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith(), scene);
      const added = await layer.add("c_0_0");
      expect(added).toBe(RENDERED_PROP_TYPES.length);
      expect(scene.children).toHaveLength(RENDERED_PROP_TYPES.length);
      for (const child of scene.children) {
        if (child instanceof THREE.InstancedMesh) {
          expect(child.count).toBeGreaterThan(0);
          expect(child.geometry.getAttribute("position").count).toBeGreaterThan(0);
        } else if (child instanceof THREE.Mesh) {
          expect(child.geometry.getAttribute("position").count).toBeGreaterThan(0);
        }
      }
      const board = scene.children.find((c) => c.name === "props:sandwich_board") as THREE.Mesh;
      expect(board).toBeInstanceOf(THREE.Mesh);
      expect(board.geometry.getAttribute("position").count).toBeGreaterThan(0);
      const menu = scene.children.find((c) => c.name === "props:menu_case") as THREE.Group;
      expect(menu).toBeInstanceOf(THREE.Group);
      expect(menu.children.map((c) => c.name)).toEqual([
        "props:menu_case:frame", "props:menu_case:paper",
      ]);
      const paper = menu.children[1] as THREE.Mesh;
      const pg = (paper.geometry as THREE.PlaneGeometry).parameters;
      expect(pg.width).toBeCloseTo(0.42, 2);
      expect(pg.height).toBeCloseTo(0.72, 2);
      expect(paper.position.y).toBeCloseTo(1.55, 2);
      expect(await layer.add("c_0_0")).toBe(0);
      layer.remove("c_0_0");
      expect(layer.meshCount).toBe(0);

      // Negative control: empty/unknown chunks render nothing.
      restore();
      const real = withFetch(async (url) => url.endsWith("props.json")
        ? new Response(JSON.stringify({
          instances: { unknown_type: [[0, 0, 0, 0, 1]], car_parked: [[1, 0, 1, 0, 1]] },
        }))
        : new Response("{}", { status: 404 }));
      try {
        const scene2 = new THREE.Scene();
        const empty = new PropsLayer(packWith(), scene2);
        expect(await empty.add("c_0_0")).toBe(0);
        expect(scene2.children).toHaveLength(0);
        expect(await empty.add("missing")).toBe(0);
      } finally { real(); }
    } finally {
      restore();
      warn.mockRestore();
    }
  }, 20000);

  it("uses selected model materials and shared resources in PropsLayer", async () => {
    const restore = withFetch(async (url) => url.endsWith("props.json")
      ? new Response(JSON.stringify({ instances: { planter: [[1, 0, 2, 0, 1, 0]] } }))
      : new Response("{}", { status: 404 }));
    const matA = new THREE.MeshStandardMaterial({ color: 0xaa3322 });
    const matB = new THREE.MeshStandardMaterial({ color: 0x2233aa });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    geo.addGroup(0, 3, 0);
    const model = { geometry: geo, materials: [matA, matB] };
    geo.userData.propModelShared = true;
    matA.userData.propModelShared = true;
    matB.userData.propModelShared = true;
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith(), scene, async () => model);
      expect(await layer.add("c_0_0")).toBe(1);
      const inst = scene.children[0] as THREE.InstancedMesh;
      expect(inst.material).toEqual([matA, matB]);
      expect(inst.geometry).toBe(geo);
      // Negative control: shared model materials are not disposed on unload.
      layer.remove("c_0_0");
      expect(matA.userData.propModelShared).toBe(true);
      expect(scene.children).toHaveLength(0);
    } finally { restore(); }
  });

  it("renders optional label boards for labelled cafe canopy stalls", async () => {
    const restore = withFetch(async (url) => url.endsWith("props.json")
      ? new Response(JSON.stringify({ instances: {
        cafe_canopy_stall: [[2, 0, 3, 0, 1, 0, "Kaffeewagen"]],
      } }))
      : new Response("{}", { status: 404 }));
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith(), scene);
      expect(await layer.add("c_0_0")).toBe(2); // stall + label board
      const label = scene.children.find((c) => c.name === "props:cafe_canopy_stall:label") as THREE.Mesh;
      expect(label).toBeInstanceOf(THREE.Mesh);
      const pg = (label.geometry as THREE.PlaneGeometry).parameters;
      expect(pg.width).toBeCloseTo(1.5, 2);
      expect(pg.height).toBeCloseTo(0.36, 2);
      expect(label.position.x).toBeCloseTo(2, 2);
      expect(label.position.z).toBeCloseTo(4.24, 2);
      expect(label.position.y).toBeCloseTo(2.05, 2);
      layer.remove("c_0_0");
      expect(layer.meshCount).toBe(0);
    } finally { restore(); }
  });

  it("scales facade props on X and other props uniformly", async () => {
    const restore = withFetch(async (url) => url.endsWith("props.json")
      ? new Response(JSON.stringify({ instances: {
        awning: [[1, 0, 2, 0, 2.4, 1]],
        flower_box: [[3, 0, 4, 0, 0.9, 2]],
        bench: [[5, 0, 6, 0, 1.5]],
      } }))
      : new Response("{}", { status: 404 }));
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith(), scene);
      expect(await layer.add("c_0_0")).toBe(3);
      const scaleOf = (name: string) => {
        const mesh = scene.children.find((c) => c.name === name) as THREE.InstancedMesh;
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(0, m);
        const s = new THREE.Vector3();
        m.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
        return s;
      };
      const expectScale = (name: string, x: number, y: number, z: number) => {
        const s = scaleOf(name);
        expect(s.x).toBeCloseTo(x, 4);
        expect(s.y).toBeCloseTo(y, 4);
        expect(s.z).toBeCloseTo(z, 4);
      };
      expectScale("props:awning", 2.4, 1, 1);
      expectScale("props:flower_box", 0.9, 1, 1);
      expectScale("props:bench", 1.5, 1.5, 1.5);
    } finally { restore(); }
  });
});

describe("ER-003/012/025 business sign rendering and styles", () => {
  it("places fascia, hanging and menu-case signs with correct geometry", () => {
    const meta: SignMeta = {
      buildings: [
        { id: "b1", poi: "poi_fascia", centroid: [0, 0],
          walls: [{ mid: [5, 0], dir: [0, 10], length: 10 }] },
        { id: "b2", poi: "poi_hanging", centroid: [10, 0],
          walls: [{ mid: [15, 0], dir: [0, 10], length: 10 }] },
        { id: "b3", poi: "poi_menu", centroid: [20, 0],
          walls: [{ mid: [25, 0], dir: [0, 10], length: 10 }] },
      ],
      pois: [
        { id: "poi_fascia", pos: [5.1, 0, 0] },
        { id: "poi_hanging", pos: [15.1, 0, 0] },
        { id: "poi_menu", pos: [25.1, 0, 0] },
      ],
    };
    expect(SIGN_STYLES.fascia.height).toBeGreaterThanOrEqual(0.55);
    expect(SIGN_STYLES.fascia.height).toBeLessThanOrEqual(0.75);
    const scene = new THREE.Scene();
    const layer = new BusinessSignLayer(scene, {
      businesses: [
        { poi: "poi_fascia", name: "Brezlwinkl", category: "bakery",
          fictional: true, sign_style: "fascia", sign_bg: "#112233", sign_fg: "#ffffff" },
        { poi: "poi_hanging", name: "Gilde", category: "pub",
          fictional: true, sign_style: "hanging" },
        { poi: "poi_menu", name: "Karte", category: "cafe",
          fictional: true, sign_style: "menu_case" },
      ],
    });
    expect(layer.setChunk("c1", meta)).toBe(3);
    expect(layer.count()).toBe(1);

    const fascia = layer.group.getObjectByName("sign:poi_fascia") as THREE.Group;
    expect(fascia.userData.style).toBe("fascia");
    expect(fascia.userData.mountY).toBeCloseTo(2.95, 4);
    expect(fascia.position.x).toBeCloseTo(5.06, 4);
    expect(fascia.position.z).toBeCloseTo(0, 4);
    const board = fascia.children[0] as THREE.Mesh;
    const bp = (board.geometry as THREE.BoxGeometry).parameters;
    expect(bp.height).toBeCloseTo(0.65, 2);
    expect(bp.width).toBeLessThanOrEqual(4.2);
    expect(bp.depth).toBeLessThanOrEqual(0.08);
    expect((board.material as THREE.MeshStandardMaterial).side).toBe(THREE.DoubleSide);

    const hanging = layer.group.getObjectByName("sign:poi_hanging") as THREE.Group;
    expect(hanging.userData.mountY).toBeCloseTo(3.2, 4);
    expect(hanging.position.x).toBeCloseTo(15.54, 4); // offset 0.14 + 0.8/2
    expect(hanging.position.z).toBeCloseTo(0, 4);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(hanging.quaternion);
    expect(normal.x).toBeCloseTo(0, 4);
    expect(normal.z).toBeCloseTo(1, 4); // board faces along wall tangent
    expect(hanging.children.map((c) => c.name).sort()).toEqual([
      "sign:poi_hanging:board", "sign:poi_hanging:bracket",
      "sign:poi_hanging:faceA", "sign:poi_hanging:faceB",
    ]);
    const faceA = hanging.children.find((c) => c.name === "sign:poi_hanging:faceA") as THREE.Mesh;
    const faceB = hanging.children.find((c) => c.name === "sign:poi_hanging:faceB") as THREE.Mesh;
    expect(faceA.position.z).toBeCloseTo(0.022, 4);
    expect(faceB.position.z).toBeCloseTo(-0.022, 4);
    expect((faceA.material as THREE.MeshStandardMaterial).side).toBe(THREE.DoubleSide);
    const bracket = hanging.children.find((c) => c.name === "sign:poi_hanging:bracket") as THREE.Mesh;
    expect((bracket.geometry as THREE.BoxGeometry).parameters.depth).toBeCloseTo(0.54, 4);
    expect(bracket.position.x).toBeCloseTo(-0.27, 4);
    expect(bracket.rotation.y).toBeCloseTo(Math.PI / 2, 4);
    expect(3.2 - 0.58 / 2).toBeGreaterThanOrEqual(2.4);

    const menu = layer.group.getObjectByName("sign:poi_menu") as THREE.Group;
    expect(menu.userData.style).toBe("menu_case");
    expect(menu.userData.mountY).toBeGreaterThanOrEqual(1.4);
    expect(menu.userData.mountY).toBeLessThanOrEqual(1.7);
    expect(menu.position.x).toBeCloseTo(25.05, 4);
    expect(menu.children.map((c) => c.name)).toEqual([
      "sign:poi_menu:case", "sign:poi_menu:menu",
    ]);
    const paper = menu.children[1] as THREE.Mesh;
    const pg = (paper.geometry as THREE.PlaneGeometry).parameters;
    expect(pg.width).toBeCloseTo(0.42, 2);
    expect(pg.height).toBeCloseTo(0.72, 2);
    expect(paper.position.z).toBeCloseTo(0.032, 3);

    // Unknown style falls back to painted_board.
    const fallback = parseBusinesses({ businesses: [{
      poi: "p", name: "Laden", category: "shop", fictional: true,
      sign_style: "neon",
    }] })[0]!;
    expect(fallback.sign_style).toBe("painted_board");
    expect(placeBusinessSigns([fallback], { pois: [], buildings: [] })).toEqual([]);
    layer.removeChunk("c1");
    expect(layer.count()).toBe(0);
    layer.dispose();
  });
});

describe("ER-009 facade atlas and ER-010 paving materials", () => {
  it("paints all 8x6 atlas cells incl. glazed shopfront rows", () => {
    const s = FACADE_CELL_PX;
    const hits = new Set<string>();
    const ctx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1,
      fillRect(x: number, y: number, w: number, h: number) {
        hits.add(`${Math.floor((x + w / 2) / s)},${Math.floor((y + h / 2) / s)}`);
      },
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    };
    paintFacadeAtlas(ctx as unknown as CanvasRenderingContext2D);
    expect(FACADE_STYLES).toHaveLength(8);
    expect(FACADE_VARIANT_ROWS).toBe(6);
    expect(FACADE_VARIANTS).toEqual([
      "window", "shopfront", "door", "shop_wide", "shop_door_sidelight", "shop_transom",
    ]);
    expect(FACADE_VARIANT_ROW.shop_wide).toBe(3);
    expect(FACADE_VARIANT_ROW.shop_door_sidelight).toBe(4);
    expect(FACADE_VARIANT_ROW.shop_transom).toBe(5);
    expect(SHOPFRONT_STYLE_FRACTIONS).toEqual([0.1, 0.2, 0.3]);
    expect(SHOPFRONT_VARIANT_ROW).toEqual({ 0: 1, 1: 3, 2: 4, 3: 5 });
    for (let col = 0; col < 8; col++) {
      for (let row = 0; row < 6; row++) {
        expect(hits.has(`${col},${row}`), `cell ${col},${row}`).toBe(true);
      }
    }
    // Negative control: no cells painted outside the 8x6 atlas grid.
    for (const key of hits) {
      const [col, row] = key.split(",").map(Number);
      expect(col!).toBeGreaterThanOrEqual(0);
      expect(col!).toBeLessThan(8);
      expect(row!).toBeGreaterThanOrEqual(0);
      expect(row!).toBeLessThan(6);
    }
    const mat = createFacadeMaterial({ atlas: new THREE.Texture(), litRatio: 0 });
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: "void main() { #include <begin_vertex> }",
      fragmentShader: "void main() { #include <map_fragment> #include <color_fragment> #include <emissivemap_fragment> }",
    };
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uFacadeAtlas!.value).toBeInstanceOf(THREE.Texture);
    expect(shader.fragmentShader).toContain("float shopFrac = fract(vStyle + 0.001);");
    expect(shader.fragmentShader).toContain("shopRow = 3.0");
    expect(shader.fragmentShader).toContain("shopRow = 4.0");
    expect(shader.fragmentShader).toContain("shopRow = 5.0");
    expect(shader.fragmentShader).toContain("/ float(6)");
    expect(shader.fragmentShader).toContain("ER-009");
  });

  it("assigns paving surfaces per tagged mesh and keeps asphalt roads", () => {
    const mats = createRoadMaterials();
    expect(mats.fanCobble.name).toBe("road-fan-cobble");
    expect(mats.smallSetts.name).toBe("road-small-setts");
    expect(mats.slabs.name).toBe("road-slabs");
    const mesh = (name: string, surface?: string, onGeometry = false) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      m.name = name;
      if (surface) {
        if (onGeometry) m.geometry.userData.surface = surface;
        else m.userData.surface = surface;
      }
      return m;
    };
    const root = new THREE.Group();
    const plaza = mesh("plazas", "fan_cobble", true);
    const footway = mesh("sidewalks_2", "small_setts");
    const taggedRoad = mesh("roads", "slabs", true);
    const plainRoad = mesh("roads_2");
    const plainPlaza = mesh("plazas_2");
    const bogus = mesh("sidewalks_3", "bogus");
    root.add(plaza, footway, taggedRoad, plainRoad, plainPlaza, bogus);
    expect(assignRoadMaterials(root, mats)).toBe(6);
    expect(plaza.material).toBe(mats.fanCobble);
    expect(footway.material).toBe(mats.smallSetts);
    expect(taggedRoad.material).toBe(mats.slabs);
    expect(plainRoad.material).toBe(mats.asphalt); // negative: default asphalt
    expect(plainPlaza.material).toBe(mats.cobble);
    expect(bogus.material).toBe(mats.cobble);
    // Negative control: unrelated meshes stay untouched.
    const stranger = mesh("traffic_cones");
    root.add(stranger);
    const before = stranger.material;
    assignRoadMaterials(root, mats);
    expect(stranger.material).toBe(before);
  });

  it("loads ER-010 paving textures independently", async () => {
    const loader = { loadAsync: async () => new THREE.Texture() } as unknown as THREE.TextureLoader;
    const tex = await loadSurfaceTextures(loader);
    expect(tex.groundAtlas).toBeTruthy();
    expect(tex.asphalt).toBeTruthy();
    expect(tex.cobble).toBeTruthy();
    expect(tex.fanCobble?.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.smallSetts).toBeTruthy();
    expect(tex.slabs).toBeTruthy();
  });
});

describe("ER-002..ER-025 selected GLB catalogue", () => {
  it("maps variants to committed model files with joined per-file URLs", () => {
    const dir = new URL("../assets/models/props/", import.meta.url);
    for (const [key, spec] of Object.entries(PROP_MODEL_SPECS)) {
      const file = fileURLToPath(new URL(spec.file, dir));
      expect(fs.existsSync(file), `${key}: ${spec.file}`).toBe(true);
      expect(fs.statSync(file).size).toBeGreaterThan(1000);
      const url = PROP_MODEL_URLS[key];
      expect(url, key).toBeTruthy();
      expect(url, key).toMatch(new RegExp(`/assets/models/props/${spec.file.replace(/[.]/g, "\\.")}$`));
      // Negative control for the Vite trailing-slash rewrite: a directory
      // base without the slash would produce `/assets/models/props<file>`.
      expect(url, key).not.toContain(`/assets/models/props${spec.file}`);
    }
    expect(Object.keys(PROP_MODEL_URLS).sort()).toEqual(Object.keys(PROP_MODEL_SPECS).sort());
    expect(modelKeyFor("planter", 0)).toBe("planter_box_02");
    expect(modelKeyFor("planter", 3)).toBe("planter_box_01");
    expect(modelKeyFor("planter", 4)).toBe("potted_plant_04");
    expect(modelKeyFor("planter", 5)).toBe("planter_box_02"); // wrap by cycle
    expect(modelKeyFor("planter", 2)).toBeUndefined();         // tub procedural
    expect(modelKeyFor("wall_lantern", 0)).toBeUndefined();
    expect(Object.values(MODEL_BY_TYPE).every((m) =>
      Object.values(m).every((k) => k in PROP_MODEL_SPECS))).toBe(true);
  });

  it("normalizes geometry and preserves GLB materials and texture maps", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const raw = new THREE.Mesh(
        new THREE.BoxGeometry(18.2, 46.03, 21.77),
        new THREE.MeshStandardMaterial({ color: 0xd7a514, roughness: 0.8 }),
      );
      const root = new THREE.Group();
      root.add(raw);
      const seen: string[] = [];
      const loader = {
        loadAsync: async (url: string) => {
          seen.push(url);
          return { scene: root };
        },
      } as unknown as import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader;
      const model = await loadPropModel("german_post_box", loader);
      expect(seen).toEqual([PROP_MODEL_URLS.german_post_box]);
      expect(model).toBeTruthy();
      const geo = model!.geometry;
      const b = bounds(geo);
      expect(b.min.y).toBeCloseTo(0, 3);
      expect(b.max.y).toBeCloseTo(1.38, 2);
      expect(b.min.x + b.max.x).toBeCloseTo(0, 3);
      expect(b.min.z + b.max.z).toBeCloseTo(0, 3);
      expect(geo.getAttribute("uv")).toBeTruthy();
      expect(geo.getAttribute("normal")).toBeTruthy();
      expect(model!.materials).toHaveLength(1);
      expect(model!.materials[0]).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect((model!.materials[0] as THREE.MeshStandardMaterial).color.getHex())
        .toBe(0xd7a514);
      expect(model!.materials[0]!.userData.propModelShared).toBe(true);
      expect(geo.userData.propModelShared).toBe(true);

      // Multi-material model: groups index the preserved materials in order.
      const red = new THREE.MeshStandardMaterial({ color: 0xaa3322 });
      const texture = new THREE.Texture();
      const blue = new THREE.MeshStandardMaterial({ color: 0x3344aa, map: texture });
      const a = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), red);
      const bmesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 4), blue);
      bmesh.position.set(2, 0, -1);
      const multiRoot = new THREE.Group();
      multiRoot.add(a, bmesh);
      const multiLoader = {
        loadAsync: async () => ({ scene: multiRoot }),
      } as unknown as import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader;
      const multi = await loadPropModel("planter_box_02", multiLoader);
      expect(multi).toBeTruthy();
      expect(multi!.materials).toEqual([red, blue]);
      expect(multi!.materials[1]).toBe(blue);
      expect((multi!.materials[1] as THREE.MeshStandardMaterial).map).toBe(texture);
      expect(multi!.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
      expect(multi!.geometry.groups[0]!.start).toBe(0);
      expect(multi!.geometry.groups[1]!.start)
        .toBe(multi!.geometry.groups[0]!.count);
      expect(multi!.geometry.groups.reduce((n, g) => n + g.count, 0))
        .toBe(multi!.geometry.getAttribute("position").count);

      // Negative controls: unknown key and failed load fall back.
      expect(await loadPropModel("missing_key", loader)).toBeNull();
      const failing = {
        loadAsync: async () => { throw new Error("offline"); },
      } as unknown as import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader;
      expect(await loadPropModel("planter_box_02", failing)).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });
});
