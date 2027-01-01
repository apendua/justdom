import { bumper, frame, HALF, LANE_INNER, laneGate, post, topGate } from "./frame.ts";
import { arc, arcPoints } from "./geometry.ts";
import type { Insert, Machine, Point, Slingshot, StandUp, Track, Wall } from "./types.ts";

/**
 * The Form table, a trial drawn after a painted concept: a row of five bumpers
 * runs up into a tall hook of wall, and a wire track climbs round the outside
 * of the hook and comes down over the middle to the left inlane.
 *
 * The places are read off the concept through its perspective. Where that
 * could not be played it is changed: the left side stands further out, to leave
 * the ball a way down past the climb, and the bumpers stand a little to the
 * right, to leave the right flipper a shot at the climb's mouth.
 */

/** The theme's accents, by what they are in Form's. */
const [RED, BLUE, YELLOW, BLACK, WHITE] = [0, 1, 2, 3, 4];

const mirror = ([x, y]: Point): Point => [-x, y];

const chain = (points: readonly Point[]): Wall[] =>
  points.slice(1).map((to, i) => ({ from: points[i], to }));

/** The hook: most of a circle, open at the lower left. */
const HOOK_CENTRE: Point = [3.5, 78];
const HOOK_RADIUS = 14.2;
const hook = arc(HOOK_CENTRE, HOOK_RADIUS, -58, 205, 30).map((wall) => ({ ...wall, accent: RED }));
const HOOK_ENDS: Point[] = [-58, 205].map(
  (angle) => arcPoints(HOOK_CENTRE, HOOK_RADIUS, angle, angle, 1)[0],
);

/** A point of the track's run round the hook, by its angle and height. */
const round = (angle: number, height: number) =>
  [...arcPoints(HOOK_CENTRE, 20, angle, angle, 1)[0], height] as const;

/** Up round the hook from the left, and down across the middle. */
export const formTrack: Track = {
  points: [
    [-14.6, 57, 0],
    [-16.1, 64, 0.9],
    [-16.7, 71, 2.2],
    round(180, 3.7),
    round(150, 5),
    round(120, 5.9),
    round(90, 6.2),
    round(60, 6.2),
    round(30, 6.1),
    round(0, 5.9),
    round(-25, 5.7),
    [14.5, 54.8, 5.4],
    [4, 48.2, 5.1],
    [-6.5, 41.7, 4.8],
    [-15.8, 36, 4.5],
    [-19.2, 32.9, 4.3],
    [-19.9, 29, 4],
  ],
  score: 500,
  chuteFrom: 11,
  accent: BLUE,
};

/** Both sides of the climb where it is too low to pass under. */
const climbSides: Point[] = [
  [-19.8, 50.5],
  [-17.3, 57.5],
  [-18.7, 64],
  [-19.2, 71],
  [-18.2, 77],
  [-16.3, 80],
  [-14.4, 77],
  [-14.1, 71],
  [-13.5, 64],
  [-12, 57.5],
  [-10.6, 53],
];

const LEFT_SIDE: Point[] = [
  [-HALF, 70],
  [-24, 66],
  [-24.2, 48],
  [-20.5, 39],
  [-HALF, 31],
];

const RIGHT_SIDE: Point[] = [
  [LANE_INNER, 61],
  [19.4, 56.5],
  [12.8, 50.2],
  [23.5, 35],
  [LANE_INNER, 32.5],
];

/** `count` targets along a wall, on its right-hand side as it runs. */
function bankOf(bank: number, from: Point, to: Point, count: number, width: number): StandUp[] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const place = (s: number): Point => [from[0] + ux * s + uy * 0.75, from[1] + uy * s - ux * 0.75];
  return Array.from({ length: count }, (_, i) => {
    const middle = ((i + 0.5) * length) / count;
    return { from: place(middle - width / 2), to: place(middle + width / 2), bank, score: 50 };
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

const spot = (at: Point): Insert => ({
  shape: "circle",
  at,
  size: 0.9,
  angle: 0,
  color: "white",
  lights: { kind: "pass" },
});

export const formMachine: Machine = {
  ...frame,
  name: "Form",
  glassHeight: 9.6,
  walls: [
    ...frame.walls.filter(({ from, to }) => from[0] !== -HALF || to[0] !== -HALF),
    { from: [-HALF, 14.5], to: [-HALF, frame.walls[0].to[1]] },
    ...chain(LEFT_SIDE),
    ...chain(RIGHT_SIDE),
    ...chain(LEFT_OUTLANE),
    ...chain([[LANE_INNER, 14.5], mirror(LEFT_OUTLANE[1])]),
    ...hook,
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
  standUps: [
    ...bankOf(0, [-24.2, 49], [-24, 64], 5, 1.9).map((standUp) => ({ ...standUp, accent: WHITE })),
    ...bankOf(1, [12.8, 50.2], [23.5, 35], 6, 2.2).map((standUp, i) => ({
      ...standUp,
      accent: i % 2 && i < 5 ? BLACK : WHITE,
    })),
  ],
  // Red, blue, yellow, black and white, down from the top.
  bumpers: [
    { ...bumper([7.2, 77.3], 2.4), accent: RED },
    { ...bumper([3.8, 70.1], 2.4), accent: BLUE },
    { ...bumper([0.4, 62.9], 2.4), accent: YELLOW },
    { ...bumper([-3, 55.7], 2.4), accent: BLACK },
    { ...bumper([-6.4, 48.5], 2.4), accent: WHITE },
  ],
  posts: [
    ...HOOK_ENDS.map((at) => post(at, 0.6)),
    post([-20.5, 39], 0.7),
    post([12.6, 50.2], 0.7),
    post([23.5, 34.8], 0.7),
  ],
  rails: [{ points: leftGuide }, { points: leftGuide.map(mirror) }, { points: climbSides }],
  gates: [laneGate, topGate(108, 4.6)],
  tracks: [formTrack],
  inserts: [spot([-23.9, 26]), spot([-19.2, 26]), spot([24.1, 26]), spot([19.2, 26])],
  plastics: [LEFT_SIDE, RIGHT_SIDE],
};
