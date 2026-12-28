/**
 * What a pinball machine is, written down as data.
 *
 * A machine is a flat drawing in centimetres: `x` runs across the playfield
 * with 0 in the middle, `y` runs up it from the drain at 0 to the far end.
 * Everything standing on the playfield is a shape in that drawing plus the
 * numbers the physics and the scoring need. Nothing here knows about three.js
 * or Rapier: the physics builds its colliders from this and the scene builds
 * its meshes from the same, so a machine can be authored, saved and edited
 * without either. A designer that lets the player draw a machine of their own
 * writes one of these.
 */

/** A point in the drawing, in centimetres. */
export type Point = readonly [x: number, y: number];

/**
 * A straight run of wall between two points. The ball bounces off its side;
 * the wall is as tall as the gap under the glass, so nothing gets over it.
 */
export interface Wall {
  from: Point;
  to: Point;
}

/**
 * A pop bumper: a round target that kicks the ball away the moment it is
 * touched, at `kick` centimetres a second, and scores `score`.
 */
export interface Bumper {
  at: Point;
  radius: number;
  kick: number;
  score: number;
}

/**
 * A rubber post: round, bouncy and worth a little. It kicks nothing; the
 * ball leaves with what the rubber gives back.
 */
export interface Post {
  at: Point;
  radius: number;
  score: number;
}

/**
 * A slingshot: a triangle of rubber standing on the playfield whose one live
 * side, the face from `from` to `to`, kicks a ball that touches it straight
 * out from the face at `kick` centimetres a second and scores `score`. The
 * triangle's third corner is `back`, and the face kicks away from it, so the
 * three corners say which way a slingshot faces whatever order they run in.
 * The other two sides are rubber that kicks nothing. A ball that touches the
 * slingshot anywhere and is then carried onto the face, rolling down it from
 * a corner say, is kicked as it gets there; one touch kicks once. A designer
 * moves a slingshot by its three corners, and one whose corners are dragged
 * into a line or onto each other, thinner than `MIN_SLINGSHOT_THICKNESS`, is
 * left out of the table.
 */
export interface Slingshot {
  from: Point;
  to: Point;
  back: Point;
  kick: number;
  score: number;
}

/**
 * A rail: a steel rod at the height of the ball's middle, bent along
 * `points`, with a round end at each and a round joint at every point
 * between, so a ball runs along it without catching. A rail guides and
 * scores nothing; a lane is a rail beside a wall or another rail. A designer
 * bends one by moving its points, adding them or taking them away.
 */
export interface Rail {
  points: readonly Point[];
}

/**
 * A one-way flap: a thin plate hung across a lane from `from` to `to`. A
 * ball travelling the way `pass` points lifts it and goes through, and one
 * coming the other way meets it as a wall. `pass` says only which side is
 * through, so it need not be square to the flap or of any length. The
 * physics' header has the rule for a ball partway through. A designer moves one by its two ends.
 */
export interface Gate {
  from: Point;
  to: Point;
  pass: Point;
}

/**
 * A flipper turns about `pivot`. `rest` is the angle it lies at and `raised`
 * the angle it swings to while its button is held, both in degrees measured
 * anticlockwise from the +x axis as a drawing would, so a left flipper lies at
 * -30 and swings to 22 while its mirror image lies at 210 and swings to 158.
 * `length` is pivot to tip; the blade is `baseRadius` round at the pivot and
 * `tipRadius` round at the tip.
 */
export interface Flipper {
  pivot: Point;
  length: number;
  baseRadius: number;
  tipRadius: number;
  rest: number;
  raised: number;
}

/**
 * The plunger lane. A ball waits at `rest` and is shot straight up the table
 * at up to `maxSpeed` centimetres a second; a half-hearted pull shoots it at
 * a fraction of that, and a ball that does not make the top rolls back to
 * `rest`. The lane runs from the floor under `rest` up to `laneTop`, where
 * it opens onto the playfield; the plunger reaches a ball in it and no
 * other.
 */
export interface Plunger {
  rest: Point;
  laneTop: number;
  maxSpeed: number;
}

export interface Machine {
  name: string;
  /** The playfield's width and length, in centimetres. */
  width: number;
  length: number;
  /** How far the playfield slopes down towards the player, in degrees. */
  tilt: number;
  /** How far the glass is above the playfield; what the ball lives under. */
  glassHeight: number;
  ballRadius: number;
  /** A ball below this `y` is lost. */
  drain: number;
  walls: Wall[];
  bumpers: Bumper[];
  posts: Post[];
  slingshots: Slingshot[];
  rails: Rail[];
  gates: Gate[];
  /** Left and right, in that order. */
  flippers: readonly [Flipper, Flipper];
  plunger: Plunger;
  /** How many balls a game gives. */
  balls: number;
}
