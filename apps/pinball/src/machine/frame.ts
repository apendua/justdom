import { arc, arcPoints } from "./geometry.ts";
import type { Gate, Machine, Point, Rail, Slingshot } from "./types.ts";

/**
 * The frame every table is built in: the walls, the plunger lane, the
 * flippers with the guides and the slingshots over them, and the two flaps
 * that steer the launch. A table spreads `frame` and adds what stands in its
 * upper half.
 *
 * The playfield is 52 cm across and 106 cm long under a 6.5 degree slope,
 * the ball is a 27 mm bearing, and the flippers are the standard three inch
 * blade, all a real machine's sizes. The far end is a half circle of wall,
 * and the plunger lane runs up the right side outside the playfield behind a
 * divider that stops short of the arc to let the ball out. Two guide rails
 * funnel the lower playfield onto the flippers, a slingshot stands above
 * each of them, facing across the table, and the gap between the flipper
 * tips is the drain.
 *
 * The slope is what the physics works under rather than something drawn: the
 * drawing is flat, and gravity leans down the table by `tilt`.
 */

/**
 * How tall the parts stand, which is where a table of one level has its glass.
 */
export const PART_HEIGHT = 3.4;

const WIDTH = 52;
export const HALF = WIDTH / 2;

/** Where the straight sides end and the arc begins. */
export const ARC_BASE = 78;

/** The lane's divider stands here and its outer wall at `LANE_OUTER`. */
export const LANE_INNER = 26.6;
export const LANE_OUTER = 31;

/** Where the divider ends and the lane opens onto the arc. */
const LANE_TOP = 72;

/** The arc spans from the lane's outer wall to the left side. */
const ARC_CENTRE: Point = [(LANE_OUTER - HALF) / 2, ARC_BASE];
export const ARC_RADIUS = (LANE_OUTER + HALF) / 2;

/** How far from the middle line each flipper turns. */
const PIVOT_X = 10.3;

const mirror = ([x, y]: Point): Point => [-x, y];

/**
 * The left slingshot. Its bottom side runs beside the left guide with room
 * for a ball between them, and its outer side stands upright, so a ball
 * coming down the left side rolls past it onto the flipper. The right one is
 * its mirror image.
 */
const leftSlingshot: Slingshot = {
  from: [-18.2, 30],
  to: [-11.2, 15.5],
  back: [-18.2, 21],
  kick: 180,
  score: 10,
};
const slingshots: Slingshot[] = [
  leftSlingshot,
  {
    ...leftSlingshot,
    from: mirror(leftSlingshot.from),
    to: mirror(leftSlingshot.to),
    back: mirror(leftSlingshot.back),
  },
];

/**
 * Where the left guide bends and where it ends; the right guide's are their
 * mirror images. The guides start from different sides, the left wall and
 * the lane's divider, so only these two points are mirrored, and the right
 * guide's first run is a little shallower than the left's.
 */
const GUIDE_BEND: Point = [-13.3, 12.7];
const GUIDE_END: Point = [-10.6, 11.6];

/**
 * The guides, left and right, each running from a side down towards a
 * flipper and bent at the last to end over its pivot, clear of the blade's
 * swing. A guide that stopped short of the pivot left a notch between its
 * end and the pivot's round where a ball could come to rest. Ending over the
 * pivot, a ball touching both is past the top of the round and rolls onto
 * the blade.
 */
export const guides: readonly [Rail, Rail] = [
  { points: [[-HALF, 22], GUIDE_BEND, GUIDE_END] },
  { points: [[LANE_INNER, 22], mirror(GUIDE_BEND), mirror(GUIDE_END)] },
];

/**
 * The flap over the plunger lane's mouth. A shot lifts it on the way out,
 * and a ball that comes back lands on it and rolls down its slope onto the
 * playfield, never into the lane.
 */
export const laneGate: Gate = {
  from: [LANE_INNER, 72.6],
  to: [LANE_OUTER, 77.4],
  pass: [-0.3, 1],
};

/** A point `inside` centimetres in from the arc, at an angle in degrees. */
export function insideArc(angle: number, inside: number): Point {
  return arcPoints(ARC_CENTRE, ARC_RADIUS - inside, angle, angle, 1)[0];
}

/**
 * A flap across the top of the table, hung from the arc at `angle` degrees
 * and `reach` long. It stops a launch, which comes round anticlockwise, so
 * the ball falls into the table there, and it lets a shot up the left side
 * go on round to the right.
 */
export function topGate(angle: number, reach: number): Gate {
  return { from: insideArc(angle, 0), to: insideArc(angle, reach), pass: [1, 0.3] };
}

/** A rail's bend inside the arc, `inside` in from it, down to `ARC_BASE`. */
export function arcRail(from: number, inside: number, segments: number): Point[] {
  return arcPoints(ARC_CENTRE, ARC_RADIUS - inside, from, 180, segments);
}

export const frame = {
  width: WIDTH,
  length: ARC_BASE + ARC_RADIUS,
  tilt: 6.5,
  glassHeight: PART_HEIGHT,
  partHeight: PART_HEIGHT,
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
    ...arc(ARC_CENTRE, ARC_RADIUS, 0, 180, 24),
  ],
  slingshots,
  standUps: [],
  tracks: [],
  decks: [],
  upperFlippers: [],
  inserts: [],
  plastics: [],
  flippers: [
    { pivot: [-PIVOT_X, 10], length: 7.5, baseRadius: 1.1, tipRadius: 0.65, rest: -30, raised: 22 },
    { pivot: [PIVOT_X, 10], length: 7.5, baseRadius: 1.1, tipRadius: 0.65, rest: 210, raised: 158 },
  ],
  plunger: {
    rest: [(LANE_INNER + LANE_OUTER) / 2, 8],
    laneTop: LANE_TOP,
    maxSpeed: 300,
  },
  balls: 3,
} satisfies Omit<Machine, "name" | "bumpers" | "posts" | "rails" | "gates">;

/** A pop bumper as every table has them, at its own place and size. */
export const bumper = (at: Point, radius: number) => ({ at, radius, kick: 190, score: 100 });

/** A rubber post as every table has them, at its own place and size. */
export const post = (at: Point, radius: number) => ({ at, radius, score: 10 });
