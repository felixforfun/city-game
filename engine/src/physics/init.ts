import RAPIER from "@dimforge/rapier3d-compat";

export interface PhysicsDemo {
  world: RAPIER.World;
  boxBody: RAPIER.RigidBody;
  boxSize: number;
  step: () => void;
}

export async function createPhysicsDemo(
  shared?: RAPIER.World,
): Promise<PhysicsDemo> {
  await RAPIER.init();

  const world = shared ?? new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
  );
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10), groundBody);

  const boxSize = 0.6;
  const boxBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(1.2, 4, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(boxSize / 2, boxSize / 2, boxSize / 2),
    boxBody,
  );

  return {
    world,
    boxBody,
    boxSize,
    step: () => {
      world.step();
    },
  };
}
