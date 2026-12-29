import { arcRail, bumper, frame, guides, HALF, post } from "../machine/frame.ts";
import type { Machine, Rail } from "../machine/types.ts";

/**
 * The tests' own table: the frame every table shares with a plain upper
 * half, three bumpers, two posts and an orbit's rail on the left. The menu
 * does not offer it. The tests of one part or one rule use it, so that a
 * table the player sees can be redrawn without moving what they throw balls
 * at. It has no flaps, so a launch rides the whole arc into the orbit.
 */

const ORBIT_WIDTH = 4.5;
const ORBIT_END = 50;

/** The orbit's rail, inside the arc and down the left side. */
export const orbit: Rail = {
  points: [...arcRail(115, ORBIT_WIDTH, 8), [-HALF + ORBIT_WIDTH, ORBIT_END]],
};

export const demoMachine: Machine = {
  ...frame,
  name: "Demo table",
  gates: [],
  bumpers: [bumper([-9, 58], 3.6), bumper([9, 58], 3.6), bumper([0, 68], 3.6)],
  posts: [post([-18, 36], 1), post([18, 36], 1)],
  rails: [...guides, orbit],
};
