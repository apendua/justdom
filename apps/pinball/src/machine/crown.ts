import { ARC_BASE, arcRail, bumper, frame, guides, laneGate, post, topGate } from "./frame.ts";
import type { Machine, Rail } from "./types.ts";

/**
 * The Crown table: top lanes over a triangle of bumpers, between two orbits.
 *
 * A launch comes over the arc to the flap at the top left, which stops it,
 * and falls through the top lanes onto the bumpers. A shot up the left side
 * lifts that flap and goes on round to the right, and one up the right side
 * is stopped by it like a launch. Two of the bumpers stand low, each in the
 * line of the flipper across from it, and the third is under the lanes.
 */

/** Where the left orbit's rail starts, by its angle round the arc. */
const ORBIT_TOP = 114;
const ORBIT_WIDTH = 4.6;

/** The rails inside each side, which make the orbits' lanes. */
export const orbits: readonly [Rail, Rail] = [
  { points: [...arcRail(ORBIT_TOP, ORBIT_WIDTH, 8), [-21.4, 66], [-20, 58]] },
  {
    points: [
      [20, 89.5],
      [21.3, 84],
      [21.7, ARC_BASE],
      [21.7, 66],
      [20.2, 58],
    ],
  },
];

/** Where the top lanes' rails stand across the table, and how far they run. */
export const LANE_RAILS_X = [-5, 1.5, 8, 14.5] as const;
export const LANE_RAIL_TOP = 92;
export const LANE_RAIL_BOTTOM = 86;

const laneRails: Rail[] = LANE_RAILS_X.map((x) => ({
  points: [
    [x, LANE_RAIL_TOP],
    [x, LANE_RAIL_BOTTOM],
  ],
}));

export const crownMachine: Machine = {
  ...frame,
  name: "Crown",
  gates: [laneGate, topGate(ORBIT_TOP, ORBIT_WIDTH)],
  bumpers: [bumper([-9, 63], 3.6), bumper([10.5, 61], 3.6), bumper([1.5, 74], 3.6)],
  posts: [
    post([-17.5, 38], 1),
    post([17.5, 38], 1),
    // A rubber tip on each lane rail, so a ball that lands on one is thrown
    // into a lane.
    ...LANE_RAILS_X.map((x) => post([x, LANE_RAIL_TOP + 0.6], 0.7)),
    post([0, 45], 1),
  ],
  rails: [...guides, ...orbits, ...laneRails],
};
