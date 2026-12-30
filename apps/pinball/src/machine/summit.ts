import { bumper, frame, guides, laneGate, PART_HEIGHT, post, topGate } from "./frame.ts";
import type { Deck, Gate, Machine, Point, Rail, Track, UpperFlipper } from "./types.ts";

/**
 * The Summit table, on two levels: a raised rail climbs from the right of the
 * playfield to a clear deck over the top of it, and a second one comes down
 * from the deck to the left flipper.
 *
 * The mouth of the climb stands where most of the left flipper's shots go, and
 * a rail spreads on both sides of it to bring in the ones that are off. A shot
 * too weak for the climb rolls back out. A flap at the top shuts behind a ball
 * that has rolled clear of it, so the way off the deck is between two flippers
 * of its own. They throw the ball back up among three bumpers and round a loop
 * over the top of the deck, for as long as the player keeps it there. A ball
 * lost between them is dropped into the left inlane, and so onto the flipper
 * that shoots at the climb. A launch passes under the deck, among the bumpers
 * of the playfield.
 */

/**
 * How high the deck's top is: a ball and the parts of the playfield fit under
 * it.
 */
export const DECK_HEIGHT = 7;

/** The way up, from its mouth on the playfield. */
export const climb: Track = {
  points: [
    [8.2, 41, 0],
    [10, 45.5, 0.7],
    [12.6, 51.5, 2.5],
    [15.5, 57.5, 4.4],
    [18, 64, 6.1],
    [18.7, 70.5, 7.2],
    [17, 76.6, 7.5],
    [12.2, 79.6, DECK_HEIGHT],
  ],
  score: 500,
};

/** The way down, from between the deck's flippers and over the left inlane. */
export const descent: Track = {
  points: [
    [0, 58.5, DECK_HEIGHT],
    [-1.4, 53.5, 6.4],
    [-7, 49, 5.7],
    [-14.5, 46.5, 5],
    [-20.4, 42.5, 4.1],
    [-22.2, 36.5, 3.4],
  ],
  score: 0,
};

/** The loop over the top of the deck, off its far edge and back onto it. */
export const loop: Track = {
  points: [
    [-6.5, 89, DECK_HEIGHT],
    [-7, 94, 7.5],
    [-3.6, 98.2, 8],
    [3.6, 98.2, 8],
    [7, 94, 7.5],
    [6.5, 89, DECK_HEIGHT],
  ],
  score: 500,
  bothWays: true,
};

/** A bumper on the deck, smaller and softer than the playfield's. */
const deckBumper = (at: Point) => ({ ...bumper(at, 1.8), kick: 140, base: DECK_HEIGHT });

const mirror = ([x, y]: Point): Point => [-x, y];
const both = (points: Point[]): Point[][] => [points, points.map(mirror)];

export const deck: Deck = {
  corners: [
    [-3.4, 57],
    [-14, 65],
    [-14, 85],
    [-9.5, 91],
    [9.5, 91],
    [14, 85],
    [14, 65],
    [3.4, 57],
  ],
  height: DECK_HEIGHT,
};

/** The deck's left flipper; the right one is its mirror image. */
const leftUpper: UpperFlipper = {
  pivot: [-6.9, 68],
  length: 4.6,
  baseRadius: 0.9,
  tipRadius: 0.55,
  rest: -30,
  raised: 22,
  side: 0,
  base: DECK_HEIGHT,
};

/**
 * The rail round the deck, open where the tracks meet it. At the loop's ends it
 * leaves little more room than the ball is wide: through a wider opening, a
 * ball at a slant missed the track and fell off the deck.
 */
const deckRails: Rail[] = [
  // The left side, onto the left flipper, and the right side the same but for
  // the gap the climb comes in at.
  [
    [-8.5, 90.6],
    [-8.5, 88.6],
    [-13.2, 83],
    [-13.2, 73.6],
    [-7.2, 69.4],
  ],
  [
    [8.5, 90.6],
    [8.5, 88.6],
    [13.2, 83],
    [12.4, 81.9],
  ],
  [
    [12.4, 77.3],
    [13.2, 75.8],
    [13.2, 73.6],
    [7.2, 69.4],
  ],
  // Between the loop's two ends.
  [
    [-4.5, 90.6],
    [-4.5, 88.6],
    [4.5, 88.6],
    [4.5, 90.6],
  ],
  // From under the flippers into the way down.
  ...both([
    [-7.7, 66.6],
    [-1.85, 60],
    [-1.85, 57.8],
  ]),
].map((points) => ({ base: DECK_HEIGHT, points: points as Point[] }));

/** The flap across the climb's end, which keeps the ball on the deck. */
const climbGate: Gate = {
  from: [12.4, 81.9],
  to: [12.4, 77.3],
  pass: [-1, 0],
  base: DECK_HEIGHT,
};

/**
 * The rail along both sides of the climb on the playfield, from its mouth to
 * a tip up the table where the climb is high enough for a ball to pass under.
 * It keeps a ball from rolling into the wedge between the climb and the
 * playfield, and at the mouth it spreads, to bring in a shot that is off.
 */
const CLIMB_TIP: Point = [15.9, 58.5];
export const climbSides: Rail = {
  points: [[3.4, 37], [6.6, 42.6], [10, 51.5], CLIMB_TIP, [14.6, 49.5], [11.4, 41.4], [12.4, 34.5]],
};

export const summitMachine: Machine = {
  ...frame,
  name: "Summit",
  glassHeight: DECK_HEIGHT + PART_HEIGHT,
  gates: [laneGate, topGate(108, 4.6), climbGate],
  bumpers: [
    bumper([-10, 56], 3.4),
    bumper([1, 63], 3.2),
    bumper([-5, 76], 3),
    deckBumper([-7.6, 77.5]),
    deckBumper([7.6, 76]),
    deckBumper([0, 82.5]),
  ],
  posts: [
    post([CLIMB_TIP[0], CLIMB_TIP[1] + 0.5], 0.8),
    // The deck's legs.
    post([-11, 86.5], 0.9),
    post([10.5, 83], 0.9),
    post([-11.5, 68], 0.9),
    post([10, 68], 0.9),
  ],
  rails: [...guides, climbSides, ...deckRails],
  upperFlippers: [
    leftUpper,
    { ...leftUpper, pivot: mirror(leftUpper.pivot), rest: 210, raised: 158, side: 1 },
  ],
  tracks: [climb, descent, loop],
  decks: [deck],
};
