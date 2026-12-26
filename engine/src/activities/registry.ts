/** Archetype registry used by the activity host. Full cards add the other
 * A6 archetypes here; each entry is a full module with schema and
 * requirements. */

import { deliveryRun } from "./delivery_run";
import type { ArchetypeModule } from "../gameplay/types";

const modules: Record<string, ArchetypeModule<unknown>> = {
  [deliveryRun.id]: deliveryRun as unknown as ArchetypeModule<unknown>,
};

export function getArchetype(id: string): ArchetypeModule<unknown> | null {
  return modules[id] ?? null;
}

export function listArchetypes(): string[] {
  return Object.keys(modules).sort();
}

export function registerArchetype<P>(module: ArchetypeModule<P>): void {
  modules[module.id] = module as unknown as ArchetypeModule<unknown>;
}
