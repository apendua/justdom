import { arc, arcPoints } from "./geometry.ts";
import type { Machine, Rail } from "./types.ts";

/**
 * The demo table: a plain table with the parts every pinball machine has,
 * drawn at the size of a real one, and the table the Comet table
 * (`comet.ts`) is built from. The playfield is 52 cm across and 106 cm long
 * under a 6.5 degree slope, the ball is a 27 mm bearing, and the flippers
 * are the standard three inch blade.
 *
 * The far end is a half circle of wall, the plunger lane runs up the right
 * side outside the playfield behind a divider, and the lane opens onto the
 * arc at the top so a ball shot hard enough rides the arc over and comes down
 * the left side, where a rail inside the arc makes it a lane down to the
 * flippers. Two guide rails funnel the lower playfield onto the flippers, a
 * slingshot stands above each of them, facing across the table, and the gap
 * between the flipper tips is the drain.
 *
 * The slope is what the physics works under rather than something drawn: the
 * drawing is flat, and gravity leans down the table by `tilt`.
 */

const WIDTH = 52;
const HALF = WIDTH / 2;

/** Where the straight sides end and the arc begins. */
const ARC_BASE = 78;

/** The lane's divider stands here and its outer wall at `LANE_OUTER`. */
export const LANE_INNER = 26.6;
const LANE_OUTER = 31;

/** Where the divider ends and the lane opens onto the arc. */
const LANE_TOP = 72;

/** The arc spans from the lane's outer wall to the left side. */
const ARC_CENTRE_X = (LANE_OUTER - HALF) / 2;
const ARC_RADIUS = (LANE_OUTER + HALF) / 2;

/**
 * The orbit: a rail inside the arc, this far in from it, from where it
 * leaves the arc's top down to `ORBIT_END` on the left, so a ball ridden
 * round the arc is carried down the left side.
 */
const ORBIT_WIDTH = 4.5;
const ORBIT_END = 50;

/**
 * The left slingshot's corners. Its bottom side runs beside the left guide
 * with room for a ball between them, and its outer side stands upright, so
 * a ball coming down the left side rolls past it onto the flipper. The
 * right one is its mirror image.
 */
const SLING_TOP: [number, number] = [-18.8, 30];
const SLING_BOTTOM: [number, number] = [-11.8, 15.5];
const SLING_BACK: [number, number] = [-18.8, 21];
const mirror = ([x, y]: readonly [number, number]): [number, number] => [-x, y];

/**
 * Where the left guide bends and where it ends; the right guide's are their
 * mirror images. The guides start from different sides, the left wall and
 * the lane's divider, so only these two points are mirrored, and the right
 * guide's first run is a little shallower than the left's.
 */
const GUIDE_BEND: [number, number] = [-14, 12.7];
const GUIDE_END: [number, number] = [-11.3, 11.6];

/**
 * The guides, left and right, each running from a side down towards a
 * flipper and bent at the last to end over its pivot, clear of the blade's
 * swing. A guide that stopped short of the pivot left a notch between its
 * end and the pivot's round where a ball could come to rest. Ending over the
 * pivot, a ball touching both is past the top of the round and rolls onto
 * the blade.
 */
export const guides: readonly [Rail, Rail] = [
  {
    points: [[-HALF, 22], GUIDE_BEND, GUIDE_END],
  },
  {
    points: [[LANE_INNER, 22], mirror(GUIDE_BEND), mirror(GUIDE_END)],
  },
];

/** The orbit's rail, inside the arc and down the left side. */
export const orbit: Rail = {
  points: [
    ...arcPoints([ARC_CENTRE_X, ARC_BASE], ARC_RADIUS - ORBIT_WIDTH, 115, 180, 8),
    [ARC_CENTRE_X - ARC_RADIUS + ORBIT_WIDTH, ORBIT_END],
  ],
};

export const demoMachine: Machine = {
  name: "Demo table",
  width: WIDTH,
  length: ARC_BASE + ARC_RADIUS,
  tilt: 6.5,
  glassHeight: 3.4,
  ballRadius: 1.35,
  drain: -4,
  walls: [
    // The left side, from where the left guide leaves it up to the arc.
    { from: [-HALF, 22], to: [-HALF, ARC_BASE] },
    // The lane: its outer wall, the floor of it, and the divider between it
    // and the playfield, which stops short of the arc to let the ball out.
    { from: [LANE_OUTER, 5], to: [LANE_OUTER, ARC_BASE] },
    { from: [LANE_INNER, 5], to: [LANE_OUTER, 5] },
    { from: [LANE_INNER, 5], to: [LANE_INNER, LANE_TOP] },
    // Under the drain, so a lost ball stops rather than rolls off the slab.
    { from: [-HALF, -8], to: [HALF, -8] },
    ...arc([ARC_CENTRE_X, ARC_BASE], ARC_RADIUS, 0, 180, 24),
  ],
  bumpers: [
    { at: [-9, 58], radius: 3.6, kick: 190, score: 100 },
    { at: [9, 58], radius: 3.6, kick: 190, score: 100 },
    { at: [0, 68], radius: 3.6, kick: 190, score: 100 },
  ],
  posts: [
    { at: [-18, 36], radius: 1, score: 10 },
    { at: [18, 36], radius: 1, score: 10 },
  ],
  slingshots: [
    { from: SLING_TOP, to: SLING_BOTTOM, back: SLING_BACK, kick: 180, score: 10 },
    {
      from: mirror(SLING_TOP),
      to: mirror(SLING_BOTTOM),
      back: mirror(SLING_BACK),
      kick: 180,
      score: 10,
    },
  ],
  rails: [...guides, orbit],
  flippers: [
    { pivot: [-11, 10], length: 7.5, baseRadius: 1.1, tipRadius: 0.65, rest: -30, raised: 22 },
    { pivot: [11, 10], length: 7.5, baseRadius: 1.1, tipRadius: 0.65, rest: 210, raised: 158 },
  ],
  plunger: {
    rest: [(LANE_INNER + LANE_OUTER) / 2, 8],
    laneTop: LANE_TOP,
    maxSpeed: 300,
  },
  balls: 3,
};
