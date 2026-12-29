import { bumper, frame, guides, laneGate, PART_HEIGHT, post, topGate } from "./frame.ts";
import type { Deck, Machine, Point, Rail, Track } from "./types.ts";

/**
 * The Summit table, on two levels: a raised rail climbs from the right of the
 * playfield to a clear deck over the top of it, and a second one comes down
 * from the deck to the left flipper.
 *
 * A strong shot from the left flipper into the mouth of the climb goes up to
 * the deck, meets the two bumpers there, rolls down the deck's lower edge to
 * its left end, and is dropped into the left inlane. A shot too weak for the
 * climb rolls back out of the mouth. A launch passes under the deck, among
 * the bumpers of the playfield.
 */

/**
 * How high the deck's top is: a ball and the parts of the playfield fit under
 * it.
 */
export const DECK_HEIGHT = 7;

/** The way up, from its mouth on the playfield. */
export const climb: Track = {
  points: [
    [12.6, 41, 0],
    [14.4, 45, 0.7],
    [17, 51, 2.5],
    [19.2, 57, 4.6],
    [20.2, 64, 6.5],
    [19.4, 71, 7.4],
    [15.8, 76.8, 7.4],
    [10.2, 78.6, DECK_HEIGHT],
  ],
  score: 500,
};

/** The way down, off the deck's left end and over the left inlane. */
export const descent: Track = {
  points: [
    [-10.8, 67.2, DECK_HEIGHT],
    [-14.6, 65, 6.6],
    [-19.2, 59.5, 5.7],
    [-21.8, 52, 4.7],
    [-22.2, 44, 3.9],
    [-22.2, 37, 3.4],
  ],
  score: 0,
};

export const deck: Deck = {
  corners: [
    [-12.5, 65],
    [-12.5, 78],
    [-7, 85],
    [6, 85],
    [12, 80.5],
    [12, 70.5],
  ],
  height: DECK_HEIGHT,
};

/** The rail round the deck, open where the two tracks meet it. */
const deckRails: Rail[] = [
  {
    base: DECK_HEIGHT,
    points: [
      [-11.7, 69.5],
      [-11.9, 77.7],
      [-6.8, 84.3],
      [5.8, 84.3],
      [10.4, 80.9],
    ],
  },
  {
    base: DECK_HEIGHT,
    points: [
      [10.4, 76.3],
      [11.3, 74],
      [11.3, 71.2],
      [-11, 65.4],
    ],
  },
];

/**
 * The rail along both sides of the climb on the playfield, from its mouth to
 * a tip up the table where the climb is high enough for a ball to pass under.
 * It keeps a ball from rolling into the wedge between the climb and the
 * playfield.
 */
const CLIMB_TIP: Point = [19.4, 58];
export const climbSides: Rail = {
  points: [[9.4, 39.8], [11.3, 43.6], [14.3, 50.9], CLIMB_TIP, [18.9, 49], [16, 42], [15, 37.6]],
};

export const summitMachine: Machine = {
  ...frame,
  name: "Summit",
  glassHeight: DECK_HEIGHT + PART_HEIGHT,
  gates: [laneGate, topGate(108, 4.6)],
  bumpers: [
    bumper([-10, 56], 3.6),
    bumper([4, 62], 3.4),
    { ...bumper([-6, 75.6], 2), base: DECK_HEIGHT },
    { ...bumper([3, 74.8], 2), base: DECK_HEIGHT },
  ],
  posts: [
    post([CLIMB_TIP[0], CLIMB_TIP[1] + 0.5], 0.8),
    // The deck's legs.
    post([-9.5, 77], 0.9),
    post([8.5, 80], 0.9),
    post([-3, 71], 0.9),
  ],
  rails: [...guides, climbSides, ...deckRails],
  tracks: [climb, descent],
  decks: [deck],
};
