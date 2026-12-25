/** City life bundle: ambient traffic + pedestrians over the road graph. */

import type * as THREE from "three";

import { AmbientLifeLayer } from "./ambient-life-layer";
import { PedestrianSim } from "./pedestrian-sim";
import type { RoadGraph, WorldBounds } from "./road-network";
import { TrafficSim } from "./traffic-sim";

export interface AmbientLifeOptions {
  scene: THREE.Scene;
  graph: RoadGraph;
  bounds: WorldBounds;
  focus?: [number, number];
  heightAt: (x: number, z: number) => number | null;
  carCount?: number;
  pedCount?: number;
  seed?: number;
}

export interface AmbientLifeStats {
  cars: number;
  pedestrians: number;
  visibleCars: number;
  visiblePedestrians: number;
}

export class AmbientLife {
  readonly traffic: TrafficSim;
  readonly pedestrians: PedestrianSim;
  readonly layer: AmbientLifeLayer;

  constructor(opts: AmbientLifeOptions) {
    this.traffic = new TrafficSim(opts.graph, {
      bounds: opts.bounds,
      count: opts.carCount ?? 14,
      seed: opts.seed,
      focus: opts.focus,
    });
    this.pedestrians = new PedestrianSim(opts.graph, {
      bounds: opts.bounds,
      count: opts.pedCount ?? 34,
      seed: opts.seed === undefined ? undefined : opts.seed ^ 0x9e3779b9,
      focus: opts.focus,
    });
    this.layer = new AmbientLifeLayer(
      opts.scene, this.traffic, this.pedestrians, opts.heightAt,
    );
  }

  update(dt: number): void {
    this.traffic.update(dt);
    this.pedestrians.update(dt);
  }

  sync(): void {
    this.layer.sync();
  }

  stats(): AmbientLifeStats {
    return {
      cars: this.traffic.cars.length,
      pedestrians: this.pedestrians.pedestrians.length,
      visibleCars: this.layer.visibleCars,
      visiblePedestrians: this.layer.visiblePedestrians,
    };
  }

  dispose(): void {
    this.layer.dispose();
  }
}
