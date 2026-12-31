import {
  bumper,
  frame,
  HALF,
  LANE_INNER,
  LANE_OUTER,
  PART_HEIGHT,
  post as rubber,
} from "./frame.ts";
import { arc, arcPoints, DEGREES } from "./geometry.ts";
import type {
  Deck,
  Gate,
  Insert,
  Machine,
  Point,
  Rail,
  Slingshot,
  StandUp,
  Track,
  Wall,
} from "./types.ts";

/**
 * The Nova table, drawn after a picture of a table: a painted concept seen
 * from straight above, with a flat map of its parts beside it. The places here
 * are read off that map, 15.9 of its pixels to a centimetre, with the
 * flippers on the ones every table has.
 *
 * A launch comes round the arc to the flap over the top lanes, falls through
 * one of the three and onto four bumpers. An orbit runs up each side and over
 * the lanes, one way: from the left it goes on round to the right, and from the
 * right it is stopped by the flap like a launch. Between the left orbit and the
 * bumpers a climb goes up to a small deck, where the ball turns round the end
 * of a rail and into a wire track that brings it back over the climb and down
 * in the middle. Five banks of stand-up targets stand round the table. At the
 * sides, the guides leave an outlane that drains.
 *
 * Where the picture could not be played it is changed:
 *
 * - The wall over the top lanes is open, with a flap at the hook the picture
 *   has there. Closed, every launch rode the arc to the left flipper.
 * - The right lane, a dead end in the picture, is open at the top and is the
 *   right orbit. A ball that comes round lands on the plunger lane's flap and
 *   rolls down it.
 * - The bank under the bumpers slopes the other way. In the picture it made a
 *   pocket with the wall beside it, where a ball stayed.
 * - The mouth of the climb is wider to the left, where most of the right
 *   flipper's shots go.
 * - The wire track ends turned towards the right flipper, not down the middle
 *   to the drain.
 */

/** Where the straight sides end, 9 cm further up than on the other tables. */
const ARC_BASE = 87;
const ARC_CENTRE: Point = [(LANE_OUTER - HALF) / 2, ARC_BASE];
const ARC_RADIUS = (LANE_OUTER + HALF) / 2;

/** Where the plunger lane's divider stops. */
const LANE_TOP = 84;

/** How far in from the arc the walls inside it stand. */
const ORBIT_WIDTH = 4.7;

/** The points along the inside of the orbit, from one angle to another. */
const inner = (from: number, to: number, segments: number): Point[] =>
  arcPoints(ARC_CENTRE, ARC_RADIUS - ORBIT_WIDTH, from, to, segments);

const mirror = ([x, y]: Point): Point => [-x, y];

/** Walls along `points`, one to each run. */
const chain = (points: readonly Point[]): Wall[] =>
  points.slice(1).map((to, i) => ({ from: points[i], to }));

/** Walls all the way round `points`. */
const ring = (points: readonly Point[]): Wall[] => chain([...points, points[0]]);

/** How far a target's plate stands in front of the wall behind it. */
const STAND_UP_OFF = 0.75;
const STAND_UP_LENGTH = 1.9;

/**
 * A bank of `count` targets spread along a wall from `from` to `to`, on its
 * right-hand side as it runs.
 */
function bankOf(bank: number, from: Point, to: Point, count: number): StandUp[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const place = (s: number): Point => [
    from[0] + ux * s + uy * STAND_UP_OFF,
    from[1] + uy * s - ux * STAND_UP_OFF,
  ];
  return Array.from({ length: count }, (_, i) => {
    const middle = ((i + 0.5) * length) / count;
    return {
      from: place(middle - STAND_UP_LENGTH / 2),
      to: place(middle + STAND_UP_LENGTH / 2),
      bank,
      score: 50,
    };
  });
}

/** The right side, from the plunger lane's divider down to the outlane. */
const RIGHT_SIDE: Point[] = [
  [LANE_INNER, LANE_TOP],
  [24.6, 78],
  [20.2, 63.4],
  [22.4, 60],
  [19.7, 53.8],
  [23.7, 43.2],
  [21.2, 37.2],
  [24.8, 33.4],
  [LANE_INNER, 33.4],
];

/** The left side, from the arc down to the outlane. */
const LEFT_SIDE: Point[] = [
  [-HALF, ARC_BASE],
  [-24.4, 79.3],
  [-22.4, 72.1],
  [-19.5, 63.4],
  [-21.7, 60],
  [-19, 53.8],
  [-23, 43.2],
  [-20.8, 37.2],
  [-24.4, 33.4],
  [-HALF, 33.4],
];

/** The wall between the left orbit and the climb, round all of it. */
const LEFT_ISLAND: Point[] = [
  [-16, 88.5],
  [-15.6, 78],
  [-16.3, 70],
  [-17.2, 72.8],
  [-19.6, 81.2],
  [-21.2, ARC_BASE],
];

/** From the left end of the opening over the lanes down to the climb's mouth. */
const LANES_LEFT: Point[] = [
  ...inner(180, 103, 10),
  [-2.7, 107.6],
  [0.1, 103.8],
  [0.1, 98.8],
  [-4.3, 96],
  [-4.3, 92.2],
  [-6.5, 90],
  [-8.8, 85.9],
  [-9.4, 81.8],
  [-9.3, 78],
  [-8.4, 75.2],
];

/** The block of wall between the top lanes and the right orbit. */
const RIGHT_ISLAND: Point[] = [
  ...inner(64, 28, 6),
  [22.6, 92],
  [21.2, 86.2],
  [19.9, 92.2],
  [14.6, 97.2],
  [14.6, 102.9],
];

/** The wall between the bumpers and the right orbit. */
const BUMPERS_RIGHT: Point[] = [
  [21.2, 86.2],
  [20.7, 81],
  [19, 76.2],
  [16.6, 70.8],
  [13.9, 65.5],
];

/** The wall under the bumpers, which slopes down to its free left end. */
const UNDER_BUMPERS: [Point, Point] = [
  [15.9, 69.6],
  [2.6, 66.3],
];

/** The left slingshot; the right one is its mirror image. */
const leftSlingshot: Slingshot = {
  from: [-16, 29.6],
  to: [-11.4, 17.4],
  back: [-17, 21],
  kick: 180,
  score: 10,
};

/**
 * The left guide: the outlane is on its other side. It ends over the flipper's
 * pivot as every table's does (`frame.ts`).
 */
const leftGuide: Point[] = [
  [-21.9, 30],
  [-21.9, 19.1],
  [-13.3, 12.7],
  [-10.6, 11.6],
];

/** The floor of the left outlane, down to the drain. */
const LEFT_OUTLANE: Point[] = [
  [-HALF, 14.5],
  [-7.9, 2.7],
];

/** The deck, over the top of the climb. */
export const NOVA_DECK_HEIGHT = 7;
export const novaDeck: Deck = {
  corners: [
    [-12.3, 96.4],
    [-12.2, 104],
    [-11.9, 107.9],
    [-8.8, 108.4],
    [-5.6, 106.6],
    [-4.8, 103],
    [-5.4, 98.6],
    [-6.6, 96.2],
  ],
  height: NOVA_DECK_HEIGHT,
};

const deckLines: Point[][] = [
  // The end of this one is what the ball turns round.
  [
    [-11.8, 97],
    [-11.3, 100.5],
    [-9.5, 103.4],
  ],
  [
    [-7.4, 96.7],
    [-6.3, 99.5],
    [-5.6, 103],
    [-6.6, 106],
    [-9, 107.7],
    [-11.5, 107.3],
  ],
];
const deckRails = deckLines.map((points): Rail => ({ base: NOVA_DECK_HEIGHT, points }));

/** The way up to the deck, between the left orbit and the bumpers. */
const novaClimb: Track = {
  points: [
    [-12.45, 78, 0],
    [-12.5, 82, 0.9],
    [-12.3, 86, 2.4],
    [-11.5, 90, 4.1],
    [-10.4, 94, 5.8],
    [-9.6, 97.5, NOVA_DECK_HEIGHT],
  ],
  score: 500,
};

/** The wire track from the deck, over the climb and down in the middle. */
export const novaWire: Track = {
  points: [
    [-10.5, 105.4, NOVA_DECK_HEIGHT],
    [-14, 102.8, 6.7],
    [-16.6, 98.5, 6.3],
    [-17.3, 93, 5.9],
    [-16.4, 87, 5.6],
    [-13.6, 81.5, 5.3],
    [-9.6, 77, 5],
    [-5.6, 73, 4.6],
    [-3.4, 69, 4.2],
    [-2.4, 65, 3.8],
  ],
  score: 0,
};

/** The flap over the plunger lane's mouth. */
const laneFlap: Gate = {
  from: [LANE_INNER, LANE_TOP + 0.6],
  to: [LANE_OUTER, LANE_TOP + 5.4],
  pass: [-0.3, 1],
};

/** The flap at the left end of the opening over the top lanes. */
const lanesFlap: Gate = {
  from: arcPoints(ARC_CENTRE, ARC_RADIUS, 101, 101, 1)[0],
  to: arcPoints(ARC_CENTRE, ARC_RADIUS - ORBIT_WIDTH, 102, 102, 1)[0],
  pass: [1, 0],
};

/** The rails between the top lanes, by where they stand across the table. */
const LANE_RAILS_X = [4.8, 9.7];
const LANE_RAIL_TOP = 103.8;

const lowBank = bankOf(2, [3.6, 66.55], [12.4, 68.73], 3);
const leftBank = bankOf(3, [-23, 43.2], [-19, 53.8], 3);
const rightBank = bankOf(4, [19.7, 53.8], [23.7, 43.2], 3);

const standUps: StandUp[] = [
  // Beside the bumpers on the left, along three walls, and on the right.
  ...bankOf(0, [-8.8, 85.9], [-6.5, 90], 2),
  ...bankOf(0, [-6.5, 90], [-4.3, 92.2], 1),
  ...bankOf(0, [-4.3, 96], [0.1, 98.8], 2),
  ...bankOf(1, [14.6, 97.2], [19.9, 92.2], 3),
  ...lowBank,
  ...leftBank,
  ...rightBank,
];

/** The lamp out in front of a target, `away` from it, pointing at it. */
function lampFor(
  standUp: StandUp,
  away: number,
  look: Pick<Insert, "shape" | "size" | "color">,
): Insert {
  const { from, to } = standUp;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const out: Point = [(to[1] - from[1]) / length, -(to[0] - from[0]) / length];
  return {
    ...look,
    at: [(from[0] + to[0]) / 2 + out[0] * away, (from[1] + to[1]) / 2 + out[1] * away],
    angle: Math.atan2(-out[1], -out[0]) / DEGREES,
    lights: { kind: "target", index: standUps.indexOf(standUp) },
  };
}

/** An arrow the ball lights as it passes over. */
const arrow = (at: Point, angle: number, color: Insert["color"]): Insert => ({
  shape: "arrow",
  at,
  size: 1.5,
  angle,
  color,
  lights: { kind: "pass" },
});

/** A round lamp in an inlane or an outlane. */
const spot = (at: Point): Insert => ({
  shape: "circle",
  at,
  size: 1.05,
  angle: 0,
  color: "amber",
  lights: { kind: "pass" },
});

const inserts: Insert[] = [
  ...[2.4, 7.25, 12.1].map((x, index): Insert => ({
    shape: "circle",
    at: [x, 100.6],
    size: 1.05,
    angle: 0,
    color: "amber",
    lights: { kind: "lane", index },
  })),
  // Into the climb, up each orbit, and under the end of the wire track.
  arrow([-11.6, 71.5], 100, "cyan"),
  arrow([-10.6, 67], 100, "cyan"),
  arrow([-15.4, 60.8], 112, "cyan"),
  arrow([14.7, 59.3], 68, "amber"),
  arrow([-0.9, 61], 90, "cyan"),
  ...lowBank.map((target) => lampFor(target, 2.4, { shape: "circle", size: 1.05, color: "white" })),
  ...leftBank.map((target) => lampFor(target, 3, { shape: "arrow", size: 1.4, color: "coral" })),
  ...rightBank.map((target) => lampFor(target, 3, { shape: "arrow", size: 1.4, color: "coral" })),
  ...[spot([-23.9, 28.6]), spot([-19, 30])],
  ...[spot([24.2, 28.6]), spot([19, 30])],
];

/** A rubber post; most stand at the end of a wall or at a corner of one. */
const post = (at: Point) => rubber(at, 0.8);

export const novaMachine: Machine = {
  ...frame,
  name: "Nova",
  length: ARC_BASE + ARC_RADIUS,
  glassHeight: NOVA_DECK_HEIGHT + PART_HEIGHT,
  walls: [
    ...arc(ARC_CENTRE, ARC_RADIUS, 0, 180, 24),
    // The plunger lane, and under the drain.
    { from: [LANE_OUTER, 5], to: [LANE_OUTER, ARC_BASE] },
    { from: [LANE_INNER, 5], to: [LANE_OUTER, 5] },
    { from: [LANE_INNER, 5], to: [LANE_INNER, LANE_TOP] },
    { from: [-HALF, -8], to: [HALF, -8] },
    ...chain(LEFT_SIDE),
    ...chain(RIGHT_SIDE),
    { from: [-HALF, 33.4], to: [-HALF, 14.5] },
    ...chain(LEFT_OUTLANE),
    ...chain([[LANE_INNER, 14.5], mirror(LEFT_OUTLANE[1])]),
    ...ring(LEFT_ISLAND),
    ...chain(LANES_LEFT),
    ...ring(RIGHT_ISLAND),
    ...chain(BUMPERS_RIGHT),
    ...chain(UNDER_BUMPERS),
  ],
  slingshots: [
    leftSlingshot,
    {
      ...leftSlingshot,
      from: mirror(leftSlingshot.from),
      to: mirror(leftSlingshot.to),
      back: mirror(leftSlingshot.back),
    },
  ],
  standUps,
  bumpers: [
    bumper([6.2, 90.9], 3.2),
    bumper([-0.3, 82.7], 3.2),
    bumper([8.4, 76.9], 3.2),
    bumper([14, 85.6], 3.2),
  ],
  posts: [
    ...LANE_RAILS_X.map((x) => rubber([x, LANE_RAIL_TOP + 0.5], 0.7)),
    rubber([-16.2, 69.9], 0.5),
    post([-8.4, 74.9]),
    post([13.8, 65.2]),
    rubber([2.6, 65.9], 0.6),
    post([-19.5, 63.4]),
    post([20.2, 63.4]),
    post([-19, 53.8]),
    post([19.7, 53.8]),
    post([-20.8, 37]),
    post([21.2, 37]),
    post([-23.6, 34]),
    post([24, 34]),
  ],
  rails: [
    { points: leftGuide },
    { points: leftGuide.map(mirror) },
    ...LANE_RAILS_X.map((x): Rail => ({
      points: [
        [x, LANE_RAIL_TOP],
        [x, 98.5],
      ],
    })),
    ...deckRails,
  ],
  gates: [laneFlap, lanesFlap],
  tracks: [novaClimb, novaWire],
  decks: [novaDeck],
  inserts,
  plastics: [
    LEFT_ISLAND,
    RIGHT_ISLAND,
    // Down each side, between its walls and the outside.
    LEFT_SIDE,
    RIGHT_SIDE,
  ],
  plunger: { ...frame.plunger, laneTop: LANE_TOP },
};
