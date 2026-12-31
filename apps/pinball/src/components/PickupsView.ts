import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { $, children, useFrame } from "justdom-three";
import { component, onCleanup } from "justdom-signal";
import { KINDS, LEAVING, type Pickup, type Pickups, TAKEN } from "../game/Pickups.ts";
import { PART_HEIGHT } from "../machine/frame.ts";
import { palette } from "../palette.ts";
import { overlay } from "./LampsView.ts";

/**
 * The coins and the drones, drawn in `TableView`'s frame from the slots
 * `game/Pickups.ts` keeps.
 *
 * Every slot has its meshes from the start, hidden while the slot is empty, and
 * a frame only poses them, with nothing allocated. All of the movement goes by
 * the slot's own time, which stands still while the game is paused. A coin
 * spins on its edge, and one picked up jumps and shrinks away. A drone hovers
 * and bobs, and one that is hit flashes and flies apart in `SHARDS` pieces.
 * Either has a shadow under it, grows as it appears, shrinks as it leaves, and
 * blinks for the last `WARNING` seconds of its stay. The blink goes by the
 * slot's time like the rest, so one whose stay stands still between two balls,
 * or on a tilted table, goes on blinking until the next ball. All of it stays
 * under the glass, which over a table of one level is `PART_HEIGHT` up.
 */

/** How long one takes to grow to its size, in seconds. */
const GROW = 0.25;

/** How long before its stay runs out one starts to blink, and how fast. */
const WARNING = 3;
const BLINK_RATE = 5;

/** A coin's thickness, its height over the playfield and its turns a second. */
const COIN_THICKNESS = 0.32;
const COIN_HEIGHT = 1.6;
const COIN_TURNS = 0.6;
const COIN_JUMP = 1.2;

/** A drone's height over the playfield, and how it bobs there. */
const DRONE_HEIGHT = 1.8;
const DRONE_BOB = 0.2;
const DRONE_BOB_RATE = 4;

/** The radius of the rod a rotor's guard is bent from. */
const GUARD = 0.13;

const SHARDS = 14;
/** How large a drone's pieces are, from the middle out. */
export const SHARD_RADIUS = 0.75;
/** How fast they leave, in centimetres a second, and fall. */
const SHARD_SPEED = 26;
const SHARD_FALL = 50;

/** How long the flash of a drone that is hit lasts, and how far it reaches. */
const FLASH = 0.25;
const FLASH_REACH = 3.2;

/** How far over the playfield a shadow lies, over the lamps. */
const SHADOW_LIFT = 0.08;

/**
 * How high the middle of a coin is, `taken` of the way through being picked up:
 * a jump that the shrinking coin makes with its top under the glass.
 */
export function coinHeight(taken: number): number {
  return COIN_HEIGHT + COIN_JUMP * taken * (2 - taken);
}

/**
 * How high the middle of a hit drone's piece is, thrown at `speed` upwards
 * `time` seconds ago and `size` of its full size: no lower than the playfield
 * and no higher than under the glass.
 */
export function shardHeight(speed: number, time: number, size: number): number {
  const flown = DRONE_HEIGHT + speed * time - SHARD_FALL * time * time;
  return Math.min(PART_HEIGHT - SHARD_RADIUS * size, Math.max(0.2, flown));
}

/** A coin on its edge, its face along +z, with a rim round it. */
function coinGeometry(radius: number): THREE.BufferGeometry {
  const rim = 0.16;
  return merged([
    new THREE.CylinderGeometry(radius - rim, radius - rim, COIN_THICKNESS * 0.6, 32).rotateX(
      Math.PI / 2,
    ),
    new THREE.TorusGeometry(radius - rim, rim, 8, 32),
    // The mark on its face: a square stood on its corner, proud on both sides.
    new THREE.BoxGeometry(radius * 0.7, radius * 0.7, COIN_THICKNESS).rotateZ(Math.PI / 4),
  ]);
}

/** A drone's four rotors, by where they stand on it. */
function rotorPlaces(radius: number): { x: number; z: number; ring: number }[] {
  const ring = radius * 0.36;
  const out = (radius - ring) * Math.SQRT1_2;
  return [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ x: x * out, z: z * out, ring })));
}

/** The body and the arms. */
function droneGeometry(radius: number): THREE.BufferGeometry {
  return merged([
    new THREE.SphereGeometry(radius * 0.44, 20, 12).scale(1, 0.7, 1),
    ...[1, -1].map((side) =>
      new THREE.BoxGeometry(radius * 1.3, 0.24, 0.4).rotateY((side * Math.PI) / 4),
    ),
  ]);
}

/** The guard round each rotor. */
function guardGeometry(radius: number): THREE.BufferGeometry {
  return merged(
    rotorPlaces(radius).map(({ x, z, ring }) =>
      new THREE.TorusGeometry(ring - GUARD, GUARD, 6, 20)
        .rotateX(Math.PI / 2)
        .translate(x, 0.15, z),
    ),
  );
}

/** The rotors as the discs they blur into. */
function rotorGeometry(radius: number): THREE.BufferGeometry {
  return merged(
    rotorPlaces(radius).map(({ x, z, ring }) =>
      new THREE.CircleGeometry(ring - GUARD, 20).rotateX(-Math.PI / 2).translate(x, 0.2, z),
    ),
  );
}

/** One geometry out of `parts`, which are done with. */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) {
    part.dispose();
  }
  return geometry;
}

/**
 * How large one is drawn, as a share of its size. One that is taken has its own
 * end to play.
 */
export function sizeOf({ state, time, left }: Pickup): number {
  switch (state) {
    case "empty":
      return 0;
    case "out":
      if (left < WARNING && (time * BLINK_RATE) % 1 < 0.35) {
        return 0;
      }
      return Math.min(1, time / GROW);
    case "leaving":
      return Math.max(0, 1 - time / LEAVING);
    case "taken":
      return Math.max(0, 1 - time / TAKEN);
  }
}

const PickupsView = component((ctx: WeakKey, { slots }: Pickups) => {
  const droneRadius = KINDS.drone.radius;
  const geometries = {
    coin: coinGeometry(KINDS.coin.radius),
    drone: droneGeometry(droneRadius),
    guards: guardGeometry(droneRadius),
    rotors: rotorGeometry(droneRadius),
    eye: new THREE.SphereGeometry(droneRadius * 0.24, 12, 8),
    // A centimetre in radius, for each kind to scale.
    shadow: new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
    shard: new THREE.TetrahedronGeometry(SHARD_RADIUS),
    flash: new THREE.SphereGeometry(1, 20, 14),
  };
  const materials = {
    coin: new THREE.MeshStandardMaterial({
      color: palette.coin,
      emissive: palette.coin,
      emissiveIntensity: 0.35,
      metalness: 0.7,
      roughness: 0.3,
    }),
    drone: new THREE.MeshStandardMaterial({
      color: palette.drone,
      metalness: 0.2,
      roughness: 0.45,
    }),
    guards: new THREE.MeshStandardMaterial({ color: palette.droneGuard, roughness: 0.4 }),
    rotors: new THREE.MeshBasicMaterial({
      color: palette.droneRotor,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    eye: new THREE.MeshBasicMaterial({ color: palette.droneEye, toneMapped: false }),
    shadow: overlay({ color: 0x000000, opacity: 0.35 }),
    shard: new THREE.MeshBasicMaterial({ color: palette.droneSpark, toneMapped: false }),
    flash: new THREE.MeshBasicMaterial({
      color: palette.droneSpark,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    }),
  };

  const place = new THREE.Object3D();

  /** A slot's shadow on the playfield, `radius` in radius at full size. */
  const createShadow = (radius: number) => {
    const mesh = new THREE.Mesh(geometries.shadow, materials.shadow);
    const pose = ({ state, target }: Pickup, size: number) => {
      mesh.visible = size > 0 && state !== "taken";
      mesh.position.set(target.at[0], SHADOW_LIFT, -target.at[1]);
      mesh.scale.setScalar(Math.max(radius * size, Number.EPSILON));
    };
    return { mesh, pose };
  };

  const coinPoser = (slot: Pickup) => {
    const mesh = new THREE.Mesh(geometries.coin, materials.coin);
    const shadow = createShadow(KINDS.coin.radius * 0.7);
    const pose = () => {
      const { state, time, target } = slot;
      const taken = state === "taken" ? time / TAKEN : 0;
      const size = sizeOf(slot);
      shadow.pose(slot, size);
      mesh.visible = size > 0;
      mesh.position.set(target.at[0], coinHeight(taken), -target.at[1]);
      // Turning faster once it is picked up.
      mesh.rotation.y = 2 * Math.PI * time * COIN_TURNS * (state === "taken" ? 6 : 1);
      mesh.scale.setScalar(Math.max(size, Number.EPSILON));
    };
    return { objects: [shadow.mesh, mesh], pose, dispose: () => {} };
  };

  const dronePoser = (slot: Pickup) => {
    const drone = new THREE.Group();
    const eye = new THREE.Mesh(geometries.eye, materials.eye);
    eye.position.set(0, droneRadius * 0.16, droneRadius * 0.3);
    drone.add(
      new THREE.Mesh(geometries.drone, materials.drone),
      new THREE.Mesh(geometries.guards, materials.guards),
      new THREE.Mesh(geometries.rotors, materials.rotors),
      eye,
    );
    const shadow = createShadow(droneRadius * 0.8);
    const shards = new THREE.InstancedMesh(geometries.shard, materials.shard, SHARDS);
    const flash = new THREE.Mesh(geometries.flash, materials.flash);
    // The shards leave the box three would cull them by.
    shards.frustumCulled = false;
    const pose = () => {
      const { state, time, target } = slot;
      const size = sizeOf(slot);
      const x = target.at[0];
      const z = -target.at[1];
      const whole = size > 0 && state !== "taken";
      shadow.pose(slot, size);
      drone.visible = whole;
      shards.visible = state === "taken";
      flash.visible = state === "taken" && time < FLASH;
      if (whole) {
        const bob = Math.sin(time * DRONE_BOB_RATE);
        drone.position.set(x, DRONE_HEIGHT + DRONE_BOB * bob, z);
        drone.rotation.z = 0.12 * Math.sin(time * DRONE_BOB_RATE * 0.6);
        drone.scale.setScalar(size);
      } else if (state === "taken") {
        flash.position.set(x, DRONE_HEIGHT, z);
        const reach = Math.max(FLASH_REACH * Math.sin((Math.PI * time) / FLASH), Number.EPSILON);
        // Flattened under the glass.
        flash.scale.set(reach, Math.min(reach, PART_HEIGHT - DRONE_HEIGHT), reach);
        for (let i = 0; i < SHARDS; i++) {
          // Spread round by the golden angle, alternately low and high.
          const angle = i * 2.4;
          const out = SHARD_SPEED * (0.5 + 0.5 * ((i * 0.618) % 1)) * time;
          const up = SHARD_SPEED * (i % 2 === 0 ? 0.35 : 0.8);
          place.position.set(
            x + Math.cos(angle) * out,
            shardHeight(up, time, size),
            z + Math.sin(angle) * out,
          );
          place.rotation.set(time * 9 + i, time * 7 + i, 0);
          place.scale.setScalar(Math.max(size, Number.EPSILON));
          place.updateMatrix();
          shards.setMatrixAt(i, place.matrix);
        }
        shards.instanceMatrix.needsUpdate = true;
      }
    };
    return { objects: [shadow.mesh, drone, shards, flash], pose, dispose: () => shards.dispose() };
  };

  const views = slots.map((slot) =>
    slot.target.kind === "coin" ? coinPoser(slot) : dronePoser(slot),
  );
  onCleanup(() => {
    for (const view of views) {
      view.dispose();
    }
    for (const kept of [...Object.values(geometries), ...Object.values(materials)]) {
      kept.dispose();
    }
  });
  useFrame(ctx, () => {
    for (const view of views) {
      view.pose();
    }
  });

  return $(new THREE.Group(), [
    children(...views.flatMap(({ objects }) => objects.map((object) => $(object)))),
  ]);
});

export default PickupsView;
