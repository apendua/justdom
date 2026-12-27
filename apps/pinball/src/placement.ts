import { DEGREES } from "./machine/geometry.ts";
import type { Machine } from "./machine/types.ts";

/**
 * Where everything stands in the room, in metres from the player's head: the
 * session's reference space puts its origin there, and the flat page's camera
 * is put there too, so the one set of numbers serves both.
 */

export type Vec3 = readonly [number, number, number];

/**
 * The drain end of the playfield: 62 cm under the eyes and 42 cm out, which is
 * the glass of a cabinet to someone standing at it.
 */
export const TABLE_AT: Vec3 = [0, -0.62, -0.42];

/** The backglass stands just past the far end of the playfield, upright. */
export function backglassAt(machine: Machine): Vec3 {
  const length = machine.length / 100;
  const tilt = machine.tilt * DEGREES;
  return [
    TABLE_AT[0],
    TABLE_AT[1] + length * Math.sin(tilt) + 0.14,
    TABLE_AT[2] - length * Math.cos(tilt) - 0.1,
  ];
}

/** The control panel floats to the right of the table, turned to the player. */
export const CONTROLS_AT: Vec3 = [0.58, -0.45, -0.95];
export const CONTROLS_TURN: Vec3 = [-0.3, -0.55, 0];

/**
 * The flat page's camera: where the head is, looking down at the table as a
 * player at a cabinet does. Pitched rather than moved, so what the page shows
 * is what a headset's first frame shows.
 */
export const PAGE_CAMERA_PITCH = -0.62;
