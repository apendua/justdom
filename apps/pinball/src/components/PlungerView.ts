import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { $, children, useFrame } from "justdom-three";
import { component, onCleanup } from "justdom-signal";
import { laneFloor, slab, WALL_THICKNESS } from "../machine/geometry.ts";
import type { Machine } from "../machine/types.ts";
import type { PlungerRod } from "../plunger.ts";
import type { PartColors } from "../style/types.ts";

/**
 * The plunger, in `TableView`'s frame: a steel rod along the lane's middle
 * line, level with the ball's middle. Its tip reaches through the lane's floor
 * to the ball, and its knob hangs out past the playfield's near edge. A spring
 * round the rod is held between a collar on it and a stop on the playfield, so
 * that pulling the knob squeezes the spring.
 *
 * It is drawn and nothing more. The ball rests on the lane's floor, and
 * `Table.launch` shoots it. `plunger.ts` says where the rod stands, and each
 * frame only moves it there and squeezes the spring to fit.
 *
 * Lengths are in centimetres. The parts that move are built along `z`, towards
 * the player, from the tip at 0.
 */

/** How far back a full pull draws the rod. */
export const TRAVEL = 3.5;

const ROD_RADIUS = 0.4;
const TIP_RADIUS = 0.6;
const TIP_LENGTH = 0.5;
/** How far the tip's face is under the floor's top, or the two would flicker. */
const TIP_SUNK = 0.05;

/**
 * The collar, far enough under the lane's floor that the rod's swing past its
 * rest does not drive it into the floor.
 */
const COLLAR_AT = WALL_THICKNESS + 1.1;
const COLLAR_LENGTH = 0.4;
const COLLAR_RADIUS = 1;

/** The spring at rest, which a full pull squeezes by `TRAVEL`. */
const SPRING_AT = COLLAR_AT + COLLAR_LENGTH;
const SPRING_LENGTH = 7.4;
const SPRING_RADIUS = 0.75;
const SPRING_TURNS = 10;
const WIRE_RADIUS = 0.13;

/** The hole in the lane's floor that the tip goes through, in a steel ring. */
const HOLE_RADIUS = 0.72;
const RING_RADIUS = 0.95;
const RING_LENGTH = 0.15;

/** The stop and the plate the rod goes out through, as boxes. */
const STOP_WIDTH = 2.6;
const STOP_LENGTH = 0.6;

/**
 * The knob, and how far past the slab's near edge its neck starts. It hangs
 * over the cabinet's rim, close enough in that the page's camera still has it
 * in sight when it is pulled.
 */
const KNOB_RADIUS = 1.25;
const KNOB_LENGTH = 2.2;
const NECK_GAP = 2;

/** The line of the spring's wire at rest, from its collar end. */
function coil(): THREE.Curve<THREE.Vector3> {
  const count = SPRING_TURNS * 8;
  return new THREE.CatmullRomCurve3(
    Array.from({ length: count + 1 }, (_, i) => {
      const turn = (2 * Math.PI * SPRING_TURNS * i) / count;
      return new THREE.Vector3(
        SPRING_RADIUS * Math.cos(turn),
        SPRING_RADIUS * Math.sin(turn),
        (SPRING_LENGTH * i) / count,
      );
    }),
  );
}

/** A solid turned about `z`, from its `[radius, z]` outline, tip end first. */
function turned(...outline: readonly (readonly [number, number])[]): THREE.BufferGeometry {
  // A lathe turns about y. Listed against y, its faces look outwards.
  return new THREE.LatheGeometry(
    outline.map(([radius, z]) => new THREE.Vector2(radius, -z)).reverse(),
    20,
  ).rotateX(-Math.PI / 2);
}

/** A cylinder along `z`, as `turned` takes it. */
function cylinder(radius: number, from: number, to: number): THREE.BufferGeometry {
  return turned([0, from], [radius, from], [radius, to], [0, to]);
}

/** Several geometries as one, with the parts let go. */
function joined(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries(parts);
  for (const part of parts) {
    part.dispose();
  }
  return whole;
}

/** `steel` is the table's own, and `rod` where the rod stands. */
const PlungerView = component(
  (
    ctx: WeakKey,
    machine: Machine,
    steel: THREE.Material,
    { flipper }: PartColors,
    rod: Readonly<PlungerRod>,
  ) => {
    const tipAt = laneFloor(machine);
    // From the tip to the near edge of the slab, and to the knob.
    const edge = tipAt - slab(machine).min[1];
    const neck = edge + NECK_GAP;

    const steelGeometry = joined(
      cylinder(ROD_RADIUS, TIP_LENGTH, neck),
      cylinder(COLLAR_RADIUS, COLLAR_AT, SPRING_AT),
    );
    const colouredGeometry = joined(
      turned(
        [0, TIP_SUNK],
        [TIP_RADIUS * 0.8, TIP_SUNK],
        [TIP_RADIUS, 0.15],
        [TIP_RADIUS, TIP_LENGTH],
        [0, TIP_LENGTH],
      ),
      turned(
        [0, neck],
        [KNOB_RADIUS * 0.5, neck],
        [KNOB_RADIUS * 0.55, neck + KNOB_LENGTH * 0.3],
        [KNOB_RADIUS, neck + KNOB_LENGTH * 0.5],
        [KNOB_RADIUS, neck + KNOB_LENGTH * 0.8],
        [KNOB_RADIUS * 0.8, neck + KNOB_LENGTH],
        [0, neck + KNOB_LENGTH],
      ),
    );
    const standHeight = machine.ballRadius + STOP_WIDTH / 2;
    const stand = (from: number) =>
      new THREE.BoxGeometry(STOP_WIDTH, standHeight, STOP_LENGTH).translate(
        0,
        standHeight / 2 - machine.ballRadius,
        from + STOP_LENGTH / 2,
      );
    const ringEnd = WALL_THICKNESS + RING_LENGTH;
    const standsGeometry = joined(
      stand(SPRING_AT + SPRING_LENGTH),
      stand(edge - STOP_LENGTH),
      turned(
        [HOLE_RADIUS, WALL_THICKNESS],
        [RING_RADIUS, WALL_THICKNESS],
        [RING_RADIUS, ringEnd],
        [HOLE_RADIUS, ringEnd],
      ),
    );
    // A disc over the floor's near side, which the rod goes through.
    const holeGeometry = new THREE.CircleGeometry(HOLE_RADIUS, 20).translate(
      0,
      0,
      WALL_THICKNESS + 0.02,
    );
    const springGeometry = new THREE.TubeGeometry(coil(), SPRING_TURNS * 16, WIRE_RADIUS, 6);
    const dark = new THREE.MeshBasicMaterial({ color: "black" });
    const coloured = new THREE.MeshStandardMaterial({ color: flipper, roughness: 0.35 });
    onCleanup(() => {
      for (const geometry of [
        steelGeometry,
        colouredGeometry,
        standsGeometry,
        springGeometry,
        holeGeometry,
      ]) {
        geometry.dispose();
      }
      dark.dispose();
      coloured.dispose();
    });

    const moving = new THREE.Group();
    const spring = new THREE.Mesh(springGeometry, steel);
    useFrame(ctx, () => {
      const back = rod.at * TRAVEL;
      moving.position.z = back;
      spring.position.z = SPRING_AT + back;
      spring.scale.z = 1 - back / SPRING_LENGTH;
    });

    const whole = new THREE.Group();
    whole.position.set(machine.plunger.rest[0], machine.ballRadius, -tipAt);
    return $(whole, [
      children(
        $(moving, [
          children(
            $(new THREE.Mesh(steelGeometry, steel)),
            $(new THREE.Mesh(colouredGeometry, coloured)),
          ),
        ]),
        $(spring),
        $(new THREE.Mesh(standsGeometry, steel)),
        $(new THREE.Mesh(holeGeometry, dark)),
      ),
    ]);
  },
);

export default PlungerView;
