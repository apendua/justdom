import { DEGREES, FLOOR_THICKNESS, slab } from "./machine/geometry.ts";
import type { Machine } from "./machine/types.ts";

/**
 * Where everything stands in the room, in metres from the player's head: the
 * session's reference space puts its origin there, and the flat page's camera
 * is put there too, so the one set of numbers serves both.
 */

export type Vec3 = readonly [number, number, number];

/**
 * The panels' scale, a millimetre a pixel: a panel draws a centimetre a pixel
 * at scale one.
 */
export const PANEL_SCALE = 0.1;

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

/** The deck lies back towards the player's eyes, off the near edge. */
export const DECK_TILT = -0.95;

/**
 * How far down its own slope the deck's middle is from the cabinet's near
 * edge, in metres, which keeps its top off the lettering on the apron.
 */
const DECK_DOWN = 0.012;

/** The deck of buttons stands on the cabinet's near edge, over the apron. */
export function deckAt(machine: Machine): Vec3 {
  const tilt = machine.tilt * DEGREES;
  // Down the slope from the drain to the slab's near edge.
  const { min, max } = slab(machine);
  const near = -min[1] / 100;
  return [
    // The lane makes the cabinet wider on the right than on the left.
    TABLE_AT[0] + (min[0] + max[0]) / 200,
    TABLE_AT[1] -
      near * Math.sin(tilt) +
      FLOOR_THICKNESS / 100 +
      0.03 -
      DECK_DOWN * Math.cos(DECK_TILT),
    TABLE_AT[2] + near * Math.cos(tilt) - DECK_DOWN * Math.sin(DECK_TILT),
  ];
}

/**
 * The flat page's camera: where the head is, looking down at the table as a
 * player at a cabinet does, so what the page shows is what a headset's first
 * frame shows. `pageCameraAt` steps it back on a narrow page.
 */
export const PAGE_CAMERA_PITCH = -0.62;

/** How far off the menu floats: within reach, and before the table. */
const MENU_DISTANCE = 0.72;

/** The menu is square on to the page's camera, and to a head bent the same. */
export const MENU_TURN: Vec3 = [PAGE_CAMERA_PITCH, 0, 0];
export const MENU_AT: Vec3 = [
  0,
  MENU_DISTANCE * Math.sin(PAGE_CAMERA_PITCH),
  -MENU_DISTANCE * Math.cos(PAGE_CAMERA_PITCH),
];

/** The page's vertical field of view, in degrees. */
export const PAGE_FOV = 70;

/**
 * Where the page's camera stands, for a page `aspect` times as wide as it is
 * tall: at the head, or as far back along its own line of sight as it takes
 * to see all of a menu `menuWidth` mm across. That is a phone held upright,
 * and the cabinet is no wider than the menu, so it comes into view as well.
 * A page with no width, as a frame has while it is hidden, sees nothing from
 * anywhere, and leaves the camera at the head.
 */
export function pageCameraAt(aspect: number, menuWidth: number): Vec3 {
  // No width is an aspect of 0, and no height either is one of NaN.
  if (!(aspect > 0)) {
    return [0, 0, 0];
  }
  const share = 2 * Math.tan((PAGE_FOV / 2) * DEGREES) * aspect;
  const needed = menuWidth / 1000 / (0.94 * share);
  const back = Math.max(0, needed - MENU_DISTANCE);
  return [0, -back * Math.sin(PAGE_CAMERA_PITCH), back * Math.cos(PAGE_CAMERA_PITCH)];
}
