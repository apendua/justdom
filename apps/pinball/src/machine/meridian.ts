import { ARC_BASE, bumper, frame, HALF, LANE_INNER, LANE_OUTER, post, topGate } from "./frame.ts";
import type {
  Insert,
  Machine,
  Ornament,
  Point,
  RaisedPoint,
  Rail,
  Slingshot,
  StandUp,
  Track,
  Wall,
} from "./types.ts";

/**
 * The Meridian table, a trial drawn after a painted concept: a clock face lies
 * in the middle of the playfield and turns, so it bends every shot that crosses
 * it and carries off a slow ball. A climb on each side goes up to a hairpin,
 * the left one under a train of gears and the right one round a telescope, and
 * a wire brings the ball back down that side to its inlane. In the middle a
 * launch falls through four top lanes onto three bumpers.
 *
 * The concept shows the wires and not how a ball gets onto them. The climbs
 * are put where it has an alley on each side.
 */

const mirror = ([x, y]: Point): Point => [-x, y];

const chain = (points: readonly Point[]): Wall[] =>
  points.slice(1).map((to, i) => ({ from: points[i], to }));

/** The clock face, turning clockwise. */
export const CLOCK = { at: [0, 34] as Point, radius: 11.5, speed: -540 };

/** Where the plunger lane's divider stops, higher than on the other tables. */
const LANE_TOP = 80;

/** How far from the middle the climbs run, and the wires back down. */
const UP_X = 15.6;
const DOWN_X = 23.3;
const TURN_X = (UP_X + DOWN_X) / 2;

/** The right climb, round the telescope and back down to the right inlane. */
const rightTrack: Track = {
  points: [
    [UP_X, 54.5, 0],
    [UP_X, 58.5, 0.7],
    [UP_X, 63, 2.1],
    [UP_X, 67, 3.6],
    [UP_X, 70, 4.6],
    [TURN_X - 2.75, 72.75, 5.3],
    [TURN_X, 73.9, 5.6],
    [TURN_X + 2.75, 72.75, 5.7],
    [DOWN_X, 70, 5.7],
    [DOWN_X, 60, 5.3],
    [DOWN_X, 50, 4.9],
    [22.4, 41, 4.5],
    [19.9, 35, 4.2],
    [19.3, 30.5, 4],
  ],
  score: 500,
};
const leftTrack: Track = {
  ...rightTrack,
  points: rightTrack.points.map(([x, y, h]): RaisedPoint => [-x, y, h]),
};

/** From the climb's outer wall down past the targets to the outlane. */
const RIGHT_SIDE: Point[] = [
  [18.2, 77.5],
  [18.2, 54],
  [19.4, 50.5],
  [22.8, 40],
  [25, 34.5],
  [LANE_INNER, 32.5],
];
/** The right block's top, which rolls a ball down to the bumpers. */
const RIGHT_TOP: Point[] = [
  [LANE_INNER, LANE_TOP],
  [13, 75.5],
];
/** Between the bumpers and the climb. */
const RIGHT_ISLAND: Point[] = [
  [13, 75.5],
  [11.8, 68],
  [7.8, 59.8],
  [13, 55.5],
  [13, 75.5],
];

const LEFT_SIDE: Point[] = [[-18.2, 78], ...RIGHT_SIDE.slice(1, -1).map(mirror), [-HALF, 32.5]];
/** The island on the left, and up from it the edge of the gears' plate. */
const LEFT_ISLAND: Point[] = [
  [-13, 78],
  [-13, 55.5],
  [-8.2, 58.5],
  [-11.4, 67],
  [-10.6, 75],
  [-6.6, 80],
  [-6.6, 90],
  [-4.6, 105.6],
];

/** `count` targets along a wall, on its right-hand side as it runs. */
function bankOf(bank: number, from: Point, to: Point, count: number): StandUp[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const place = (s: number): Point => [from[0] + ux * s + uy * 0.75, from[1] + uy * s - ux * 0.75];
  return Array.from({ length: count }, (_, i) => {
    const middle = ((i + 0.5) * length) / count;
    return { from: place(middle - 0.95), to: place(middle + 0.95), bank, score: 50 };
  });
}

const leftSlingshot: Slingshot = {
  from: [-16, 29.6],
  to: [-11.4, 17.4],
  back: [-17, 21],
  kick: 180,
  score: 10,
};
const leftGuide: Point[] = [
  [-21.9, 30],
  [-21.9, 19.1],
  [-13.3, 12.7],
  [-10.6, 11.6],
];
const LEFT_OUTLANE: Point[] = [
  [-HALF, 14.5],
  [-7.9, 2.7],
];

const LANE_RAILS_X = [-2, 2.7, 7.4, 12.1];
const LANE_RAIL_TOP = 86;

const lamp = (
  shape: Insert["shape"],
  at: Point,
  size: number,
  angle: number,
  lights: Insert["lights"] = { kind: "pass" },
): Insert => ({ shape, at, size, angle, color: "amber", lights });

const sideLamps = (side: 1 | -1, first: number): Insert[] => [
  // Out in front of the side's targets, and into its climb.
  ...[47.4, 44.1, 40.9].map((y, i) =>
    lamp("arrow", [side * (16.4 + i * 1.05), y], 1.2, side > 0 ? 17 : 163, {
      kind: "target",
      index: first + i,
    }),
  ),
  lamp("arrow", [side * 14.6, 51.4], 1.2, 90),
  lamp("circle", [side * 24, 27.6], 1.05, 0),
  lamp("circle", [side * 19.3, 27.6], 1.05, 0),
];

const standUps: StandUp[] = [
  ...bankOf(0, [-22.8, 40], [-19.4, 50.5], 3),
  ...bankOf(1, [19.4, 50.5], [22.8, 40], 3),
  // I and II, and III to V.
  ...bankOf(2, [-8.2, 58.5], [-13, 55.5], 2),
  ...bankOf(2, [13, 55.5], [7.8, 59.8], 3),
];

const inserts: Insert[] = [
  ...sideLamps(-1, 0),
  ...sideLamps(1, 3),
  ...LANE_RAILS_X.map((x, index) =>
    lamp("circle", [x - 2.35, 83.5], 1, 0, { kind: "lane", index }),
  ),
  lamp("circle", [-5.2, 13.8], 1, 0),
  lamp("circle", [0, 15], 1, 0),
  lamp("circle", [5.2, 13.8], 1, 0),
];

/** The telescope, in the right hairpin, and the gears over the left one. */
const SCOPE: Point = [TURN_X, 69.6];
const ornaments: Ornament[] = [
  {
    kind: "turned",
    at: SCOPE,
    base: 3.3,
    profile: [
      [1.75, 0],
      [1.75, 0.6],
      [1.2, 1],
      [1.2, 3],
      [1.6, 3.3],
      [1.6, 3.9],
      [0.5, 4.3],
      [0.5, 5.6],
      [0, 5.7],
    ],
  },
  {
    kind: "turned",
    at: [SCOPE[0] - 3.6, SCOPE[1] - 1.6],
    base: 7.4,
    lean: 68,
    way: 24,
    profile: [
      [0, 0],
      [0.8, 0],
      [0.8, 1.2],
      [0.6, 1.3],
      [0.6, 3.4],
      [1.1, 3.5],
      [1.1, 6.6],
      [1.5, 6.8],
      [1.5, 9],
      [1.2, 9],
      [1.2, 8.2],
      [0, 8.2],
    ],
  },
  { kind: "gear", at: [-11.6, 97.4], base: 3.6, radius: 5.2, teeth: 30, speed: 12 },
  { kind: "gear", at: [-18.6, 90], base: 3.6, radius: 5.5, teeth: 32, speed: -11.25 },
  { kind: "gear", at: [-10.2, 87.6], base: 3.6, radius: 3.1, teeth: 18, speed: 20 },
  { kind: "gear", at: [-18.2, 90], base: 4.6, radius: 2.2, teeth: 14, speed: -11.25 },
  { kind: "gear", at: [-11.6, 97.4], base: 4.6, radius: 2, teeth: 12, speed: 12 },
];

const rails: Rail[] = [
  { points: leftGuide },
  { points: leftGuide.map(mirror) },
  ...LANE_RAILS_X.map((x): Rail => ({
    points: [
      [x, LANE_RAIL_TOP],
      [x, 81],
    ],
  })),
];

export const meridianMachine: Machine = {
  ...frame,
  name: "Meridian",
  glassHeight: 11,
  walls: [
    ...frame.walls.slice(5),
    { from: [LANE_OUTER, 5], to: [LANE_OUTER, ARC_BASE] },
    { from: [LANE_INNER, 5], to: [LANE_OUTER, 5] },
    { from: [LANE_INNER, 5], to: [LANE_INNER, LANE_TOP] },
    { from: [-HALF, -8], to: [HALF, -8] },
    { from: [-HALF, 14.5], to: [-HALF, ARC_BASE] },
    ...chain(LEFT_SIDE),
    ...chain(RIGHT_SIDE),
    ...chain(RIGHT_TOP),
    ...chain(LEFT_ISLAND),
    { from: [-18.2, 78], to: [-13, 78] },
    ...chain(RIGHT_ISLAND),
    ...chain(LEFT_OUTLANE),
    ...chain([[LANE_INNER, 14.5], mirror(LEFT_OUTLANE[1])]),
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
  bumpers: [bumper([-4.8, 67.5], 3), bumper([5.1, 70.5], 3), bumper([0.4, 59.5], 3)],
  posts: [
    ...LANE_RAILS_X.map((x) => post([x, LANE_RAIL_TOP + 0.5], 0.7)),
    post([-8.2, 58.5], 0.6),
    post([7.8, 59.8], 0.6),
    post([-19.3, 50.6], 0.6),
    post([19.3, 50.6], 0.6),
    post([-25, 34.2], 0.6),
    post([25, 34.2], 0.6),
  ],
  rails,
  gates: [
    { from: [LANE_INNER, LANE_TOP + 0.6], to: [30.2, 85], pass: [-0.3, 1] },
    topGate(88, 4.6),
  ],
  tracks: [leftTrack, rightTrack],
  discs: [CLOCK],
  ornaments,
  inserts,
  plastics: [
    [[-HALF, ARC_BASE], [-18.2, 78], ...LEFT_SIDE.slice(1)],
    LEFT_ISLAND.slice(1, 6).concat([[-13, 78]]),
    [
      [-26, 78],
      [-6.6, 80],
      [-6.6, 90],
      [-4.6, 105.6],
      [-13, 102],
      [-19.5, 96],
      [-24, 88],
    ],
    RIGHT_ISLAND.slice(0, 4),
    [[LANE_INNER, LANE_TOP], [18.2, 77.2], ...RIGHT_SIDE.slice(1)],
  ],
  plunger: { ...frame.plunger, laneTop: LANE_TOP },
};
