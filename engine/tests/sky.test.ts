import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  parseSkyPanorama,
  parseTimeParam,
  ridgeElevationAt,
  SKY_PRESETS,
  SkyDome,
} from "../src/world/sky";

describe("sky panorama", () => {
  it("parses valid ridges and drops malformed entries", () => {
    const pano = parseSkyPanorama({
      panorama: {
        ridges: [
          { center_deg: 215, span_deg: 115, height_deg: 6.4, seed: 1.7, snow: true, color: "#7c93ad" },
          { center_deg: "bad", span_deg: 40, height_deg: 5, seed: 2 },
          { center_deg: 120, span_deg: 2, height_deg: 5 }, // negative: too narrow
          null,
        ],
      },
    });
    expect(pano.ridges).toHaveLength(1);
    expect(pano.ridges[0]!.centerDeg).toBe(215);
    expect(pano.ridges[0]!.snow).toBe(true);
    expect(pano.ridges[0]!.color).toBe(0x7c93ad);
    expect(parseSkyPanorama(null)).toEqual({ ridges: [] });
  });

  it("peaks near the ridge centre and falls to zero at the edges", () => {
    const ridge = {
      centerDeg: 215, spanDeg: 100, heightDeg: 6, seed: 1, snow: true, color: 0,
    };
    const peak = ridgeElevationAt(ridge, 215);
    expect(peak).toBeGreaterThan(3);
    expect(peak).toBeLessThan(6);
    expect(ridgeElevationAt(ridge, 215 - 50)).toBe(0);
    expect(ridgeElevationAt(ridge, 215 + 50)).toBe(0);
    expect(ridgeElevationAt(ridge, 215 + 40)).toBeLessThan(peak * 0.6);
    // negative control: opposite azimuth is flat
    expect(ridgeElevationAt(ridge, 35)).toBe(0);
  });

  it("keeps the gradient sky presets intact and wires ridge uniforms", () => {
    expect(parseTimeParam("dusk")).toBe("dusk");
    expect(parseTimeParam("bogus")).toBe("day");
    expect(Object.keys(SKY_PRESETS)).toEqual(["day", "dusk", "night"]);
    const scene = new THREE.Scene();
    const sky = new SkyDome(scene, 100, "day", parseSkyPanorama({
      panorama: { ridges: [
        { center_deg: 180, span_deg: 90, height_deg: 5, snow: true },
      ] },
    }));
    expect(sky.mesh.name).toBe("skydome");
    expect(sky.mesh.material).toBeInstanceOf(THREE.ShaderMaterial);
    const mat = sky.mesh.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uRidgeCount!.value).toBe(1);
    expect(mat.uniforms.uRidgeLight!.value).toBe(1);
    const fog = new THREE.Fog(0);
    const hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    sky.apply("night", { fog, hemi, sun });
    expect(mat.uniforms.uRidgeLight!.value).toBeLessThan(0.5);
    // negative control: empty panorama keeps ridge count zero
    const plain = new SkyDome(new THREE.Scene(), 100, "day");
    expect((plain.mesh.material as THREE.ShaderMaterial).uniforms.uRidgeCount!.value).toBe(0);
  });
});
