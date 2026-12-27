/** City life bundle: ambient traffic + pedestrians over the road graph. */

import type { World as RapierWorld } from "@dimforge/rapier3d-compat";
import type * as THREE from "three";

import { AmbientCarColliders } from "./ambient-car-colliders";
import { AmbientLifeLayer } from "./ambient-life-layer";
import { PedestrianSim } from "./pedestrian-sim";
import type { LifeHazard } from "./avoidance";
import { LivelinessProps } from "./liveliness-props";
import {
  livelinessAt as computeLiveliness,
  type LivelinessHotspot,
} from "./liveliness";
import type { LifeModels } from "./models";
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
  /** Optional CC0 GLB models; missing sets keep procedural meshes. */
  models?: LifeModels;
  /** Optional lively hotspots (crowd density + performers). */
  hotspots?: readonly LivelinessHotspot[];
  /** Optional point-in-water predicate; pedestrians/crowds stay on land. */
  isWater?: (x: number, z: number) => boolean;
  /** Optional physics world: crashed ambient cars get kinematic colliders. */
  physics?: { world: RapierWorld; vehicleGroups: number };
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
  private readonly hotspots: readonly LivelinessHotspot[];
  private readonly props: LivelinessProps;
  private readonly heightAt: (x: number, z: number) => number | null;
  private readonly carColliders: AmbientCarColliders | null;

  constructor(opts: AmbientLifeOptions) {
    this.hotspots = opts.hotspots ?? [];
    this.heightAt = opts.heightAt;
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
      hotspots: this.hotspots,
      isWater: opts.isWater,
    });
    this.layer = new AmbientLifeLayer(
      opts.scene, this.traffic, this.pedestrians, opts.heightAt, opts.models,
      this.hotspots, opts.seed,
    );
    this.props = new LivelinessProps(this.hotspots);
    opts.scene.add(this.props.group);
    this.props.sync(this.heightAt);
    this.carColliders = opts.physics
      ? new AmbientCarColliders(opts.physics.world, opts.physics.vehicleGroups)
      : null;
  }

  /** 0..1 proximity to lively hotspots, used to fade harbor ambience. */
  livelinessAt(x: number, z: number): number {
    return computeLiveliness(this.hotspots, x, z);
  }

  update(dt: number, hazards: readonly LifeHazard[] = []): void {
    this.traffic.update(dt, hazards);
    this.pedestrians.update(dt, hazards);
    this.layer.advance(dt);
  }


  /** Sum of squared closing speeds (m²/s²) of vehicle impacts since the last
   * call (for driven-car collision energy). */
  consumeImpacts(): number {
    return this.traffic.consumeImpacts();
  }

  sync(): void {
    this.layer.sync();
    this.props.sync(this.heightAt);
    this.carColliders?.sync(this.traffic.cars, this.heightAt);
  }

  /** Number of crashed ambient cars that currently carry a solid collider. */
  crashedCarColliderCount(): number {
    return this.carColliders?.count ?? 0;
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
    this.carColliders?.clear();
    this.layer.dispose();
    this.props.dispose();
  }
}
