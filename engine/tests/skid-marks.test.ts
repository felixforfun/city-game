import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { SkidMarkLayer, rearWheelContacts } from "../src/vehicles/skid-marks";
import { makeRig, settle } from "./helpers/vehicle-rig";

describe("handbrake tyre marks", () => {
  it("emits ground quads under the rear tyres while the handbrake skids", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    const root = new THREE.Scene();
    const layer = new SkidMarkLayer(root);
    rig.launch(20);
    rig.car.setInput({ handbrake: true });
    let emitted = 0;
    for (let i = 0; i < 36; i++) {
      rig.step();
      emitted += layer.update(rig.car);
    }
    expect(emitted).toBeGreaterThan(4);
    expect(layer.segments).toBe(emitted);
    const geo = layer.mesh.geometry;
    expect(geo.drawRange.count).toBe(emitted * 6);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    // Marks sit just above the ground and span both rear tyres.
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < emitted * 6; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(minY).toBeGreaterThan(0);
    expect(maxY).toBeLessThan(0.5);
    expect(root.children).toContain(layer.group);
    expect(rearWheelContacts(rig.car).length).toBe(2);
    layer.dispose();
    expect(root.children).not.toContain(layer.group);
  });

  it("negative controls: ordinary driving and parked handbrake leave no marks", async () => {
    const driving = await makeRig();
    settle(driving, 1);
    const layer = new SkidMarkLayer(null, { maxSegments: 8 });
    driving.launch(20);
    driving.car.setInput({ throttle: 0.5, handbrake: false });
    for (let i = 0; i < 30; i++) {
      driving.step();
      expect(layer.update(driving.car)).toBe(0);
    }
    expect(layer.segments).toBe(0);

    const parked = await makeRig();
    settle(parked, 1);
    parked.car.setInput({ handbrake: true });
    for (let i = 0; i < 60; i++) {
      parked.step();
      expect(layer.update(parked.car)).toBe(0);
    }
    expect(layer.segments).toBe(0);
    layer.dispose();
  });

  it("caps the ring buffer and resets trails without erasing existing marks", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    const layer = new SkidMarkLayer(null, { maxSegments: 3 });
    rig.launch(20);
    rig.car.setInput({ handbrake: true });
    for (let i = 0; i < 30; i++) {
      rig.step();
      layer.update(rig.car);
    }
    expect(layer.segments).toBe(3);
    expect(layer.mesh.geometry.drawRange.count).toBe(3 * 6);
    layer.resetTrails();
    expect(layer.segments).toBe(3); // old marks stay visible
    layer.clear();
    expect(layer.segments).toBe(0);
    expect(layer.mesh.geometry.drawRange.count).toBe(0);
    layer.dispose();
  });
});
