import { demoMachine, LANE_INNER } from "./demo.ts";
import { WALL_THICKNESS } from "./geometry.ts";
import type { Machine, Point, Rail, Slingshot } from "./types.ts";

/**
 * The Comet table: the demo table with a busier upper half and a kicker.
 *
 * Under the top of the arc, four short rails make three top lanes, so a ball
 * dropping off the arc after the shot falls through one of them. Under the
 * lanes the three pop bumpers stand as a triangle pointing at the flippers,
 * where the lanes feed them. A thin third slingshot stands on the lane's
 * divider, facing across the table, and sends a ball coming down the right
 * side back over to the left. Its top is a shallow ramp off the divider, so a
 * ball running down the divider is steered onto the face rather than meeting
 * a corner and bouncing back up.
 *
 * The rest is the demo's own, taken from it rather than drawn again: the
 * walls, the orbit and the guides, the posts, the two slingshots over the
 * flippers, the flippers and the plunger. The bumpers are the demo's three,
 * moved. `machine.test.ts` checks the shared parts are the demo's, and the
 * new ones for room.
 */

/** Where the top lanes' rails stand across the table, and how far they run. */
export const LANE_RAILS_X = [-6, 0.5, 7, 13.5] as const;
const LANE_RAIL_TOP = 92;
const LANE_RAIL_BOTTOM = 86;

/** The top lanes' rails, from the left. */
export const laneRails: readonly Rail[] = LANE_RAILS_X.map((x) => ({
  points: [
    [x, LANE_RAIL_TOP],
    [x, LANE_RAIL_BOTTOM],
  ],
}));

/** Where the three bumpers stand: a triangle pointing at the flippers. */
const BUMPERS_AT: readonly Point[] = [
  [-8, 70],
  [8, 70],
  [0, 59],
];

/**
 * The slingshot on the lane's divider: its face down the divider's playfield
 * side, and its back up against that side above the face, which makes the
 * ramp.
 */
export const kicker: Slingshot = {
  from: [24.6, 52],
  to: [24.6, 42],
  back: [LANE_INNER - WALL_THICKNESS / 2, 58],
  kick: 180,
  score: 10,
};

export const cometMachine: Machine = {
  ...demoMachine,
  name: "Comet",
  bumpers: demoMachine.bumpers.map((bumper, i) => ({ ...bumper, at: BUMPERS_AT[i] })),
  slingshots: [...demoMachine.slingshots, kicker],
  rails: [...demoMachine.rails, ...laneRails],
};
