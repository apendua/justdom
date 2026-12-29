import { arcRail, bumper, frame, guides, LANE_INNER, laneGate, post, topGate } from "./frame.ts";
import { WALL_THICKNESS } from "./geometry.ts";
import type { Machine, Rail, Slingshot } from "./types.ts";

/**
 * The Cascade table: sixteen posts in staggered rows fill the top, and a
 * large bumper and a small one stand under them, low enough for each to be
 * in the line of a flipper.
 *
 * A launch is stopped at the top left and tumbles down through the posts.
 * The two sides differ: the left has an orbit's rail, and the right a thin
 * third slingshot, the kicker, on the lane's divider, which sends a ball
 * coming down that side back across the table.
 */

const ORBIT_TOP = 128;
const ORBIT_WIDTH = 5;

const orbit: Rail = {
  points: [...arcRail(ORBIT_TOP, ORBIT_WIDTH, 6), [-21, 62], [-18, 52]],
};

/** The rows of posts from the top, each half a gap across from the last. */
const ROWS: readonly { y: number; xs: readonly number[] }[] = [
  { y: 93, xs: [-9, -1, 7, 15] },
  { y: 85, xs: [-13, -5, 3, 11, 19] },
  { y: 77, xs: [-9, -1, 7, 15] },
  { y: 69, xs: [-5, 3, 11] },
];

/**
 * The slingshot on the lane's divider: its face down the divider's playfield
 * side, and its back up against that side above the face. The side between
 * them is a shallow ramp off the divider, so a ball running down the divider
 * is steered onto the face rather than meeting a corner and bouncing back
 * up.
 */
export const kicker: Slingshot = {
  from: [24.8, 58],
  to: [24.8, 46],
  back: [LANE_INNER - WALL_THICKNESS / 2, 64],
  kick: 180,
  score: 10,
};

export const cascadeMachine: Machine = {
  ...frame,
  name: "Cascade",
  gates: [laneGate, topGate(ORBIT_TOP, ORBIT_WIDTH)],
  bumpers: [bumper([-10, 56], 4), bumper([8, 50], 3)],
  posts: [...ROWS.flatMap(({ y, xs }) => xs.map((x) => post([x, y], 0.8))), post([-17.5, 38], 1)],
  slingshots: [...frame.slingshots, kicker],
  rails: [...guides, orbit],
};
