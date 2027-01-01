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

import type { LampColor, LampShape } from "../style/types.ts";

/** A point in the drawing, in centimetres. */
export type Point = readonly [x: number, y: number];

/** A point of the drawing and how high over the playfield it is. */
export type RaisedPoint = readonly [x: number, y: number, height: number];

/**
 * The level a part stands on: `base` is how high over the playfield that is,
 * in centimetres, and a part without one stands on the playfield. A raised
 * part stands on a `Deck` whose top is that high.
 */
export interface OnLevel {
  base?: number;
}

/**
 * A part that may stand out from the others of its kind: `accent` picks one of
 * the theme's `accents`, and a theme without any gives it its usual colour.
 */
export interface Accented {
  accent?: number;
}

/**
 * A straight run of wall between two points. The ball bounces off its side;
 * the wall is `Machine.partHeight` tall.
 */
export interface Wall extends Accented {
  from: Point;
  to: Point;
}

/**
 * A pop bumper: a round target that kicks the ball away the moment it is
 * touched, at `kick` centimetres a second, and scores `score`.
 */
export interface Bumper extends OnLevel, Accented {
  at: Point;
  radius: number;
  kick: number;
  score: number;
}

/**
 * A rubber post: round, bouncy and worth a little. It kicks nothing; the
 * ball leaves with what the rubber gives back. A post on the playfield under a
 * deck reaches up to it and holds it.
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
 * A stand-up target: a small upright plate whose face runs from `from` to `to`.
 * It scores `score` when the ball hits it and lights up. The targets with the
 * same `bank` are a set, and lighting the whole set is worth more
 * (`game/Banks.ts`). It does not fold away, so the ball always bounces off it.
 */
export interface StandUp extends Accented {
  from: Point;
  to: Point;
  bank: number;
  score: number;
}

/**
 * A rail: a steel rod at the height of the ball's middle, bent along
 * `points`, with a round end at each and a round joint at every point
 * between, so a ball runs along it without catching. A rail guides and
 * scores nothing; a lane is a rail beside a wall or another rail. A designer
 * bends one by moving its points, adding them or taking them away.
 */
export interface Rail extends OnLevel {
  points: readonly Point[];
}

/**
 * A raised rail: a track of steel rods that carries the ball off one level
 * and onto another. The ball rolls on two rods between two more at its sides,
 * and leaves only at the ends. `points` is the line the bottom of the ball
 * follows, and the track is a smooth curve through them
 * (`machine/geometry.ts`, `trackLine`). A ball too slow to climb it rolls
 * back out.
 *
 * An end as high as a level is one the ball rolls in or out at, and rails on
 * that level have to steer the ball to its middle. An end over a level drops
 * the ball there. The physics' header has the rules.
 *
 * It scores `score` each time the ball goes in at its first point and out at
 * its last, and the other way through as well if it is `bothWays`.
 */
export interface Track extends Accented {
  points: readonly RaisedPoint[];
  /** From which of its points on it is drawn as a solid chute, not as rods. */
  chuteFrom?: number;
  score: number;
  bothWays?: boolean;
}

/**
 * A second level: a flat plate over the playfield, its top `height` over it,
 * with straight sides between its `corners`, which run round a convex shape.
 * The ball rolls on top of it and passes under it. It has no sides of its
 * own, so the rails and the bumpers that stand on it (`OnLevel`) keep the ball
 * on, and tracks bring it up and take it down.
 */
export interface Deck {
  corners: readonly Point[];
  height: number;
}

/**
 * A one-way flap: a thin plate hung across a lane from `from` to `to`. A ball
 * travelling the way `pass` points lifts it and goes through, and one coming
 * the other way meets it as a wall. `pass` says only which side is through, so
 * it need not be square to the flap or of any length. The physics' header has
 * the rule for a ball partway through. One on a deck keeps a ball from going
 * back into the track it came up. A designer moves one by its two ends.
 */
export interface Gate extends OnLevel {
  from: Point;
  to: Point;
  pass: Point;
}

/**
 * A lamp the drawing puts on the playfield itself. A machine that lists any
 * has these in place of most of the ones that `style/lamps.ts` places by rule:
 * only the bumpers' halos and the word's letters are left to the rules. The
 * angle is in degrees anticlockwise from +x, and `lights` says what lights it:
 * the ball passing over it, the top lane it is in (numbered from the left), or
 * a hit on a stand-up target, by its place in `standUps`.
 */
export interface Insert {
  shape: Exclude<LampShape, "letter">;
  at: Point;
  size: number;
  angle: number;
  color: LampColor;
  lights: { kind: "pass" } | { kind: "lane" | "target"; index: number };
}

/**
 * A disc let into the playfield, level with it, that turns at `speed` degrees
 * a second, anticlockwise if that is more than 0. It drags a ball rolling over
 * it the way it turns. The physics' header has the rules.
 */
export interface Disc {
  at: Point;
  radius: number;
  speed: number;
}

/**
 * Something that stands on the table for the eye alone, where the ball never
 * gets to: a toothed wheel lying flat, which turns at `speed` degrees a second,
 * or a turned shape, whose `profile` is its radius at each length along its
 * middle, standing up or leaning `lean` degrees from upright towards `way`, in
 * degrees as the drawing has them. `base` is how high it starts.
 */
export type Ornament =
  | { kind: "gear"; at: Point; base: number; radius: number; teeth: number; speed: number }
  | {
      kind: "turned";
      at: Point;
      base: number;
      profile: readonly (readonly [radius: number, along: number])[];
      lean?: number;
      way?: number;
    };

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
 * A flipper on a deck, on top of the pair the playfield has: `base` is the
 * deck's height, and it moves with the button on its `side`, 0 for the left and
 * 1 for the right, as the playfield's flipper on that side does.
 */
export interface UpperFlipper extends Flipper {
  side: 0 | 1;
  base: number;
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
  /**
   * How far the glass is above the playfield; what the ball lives under. On a
   * table with one level it is `partHeight`, and on one with a deck it is that
   * much over the deck.
   */
  glassHeight: number;
  /** How tall a wall, a bumper, a post, a slingshot and a flap stand. */
  partHeight: number;
  ballRadius: number;
  /** A ball below this `y` is lost. */
  drain: number;
  walls: Wall[];
  bumpers: Bumper[];
  posts: Post[];
  slingshots: Slingshot[];
  standUps: StandUp[];
  rails: Rail[];
  gates: Gate[];
  tracks: Track[];
  decks: Deck[];
  /** Left and right, in that order. */
  flippers: readonly [Flipper, Flipper];
  upperFlippers: UpperFlipper[];
  /** The turning discs in the playfield. */
  discs?: readonly Disc[];
  ornaments?: readonly Ornament[];
  /** The lamps the drawing places, or none to have them placed by rule. */
  inserts: Insert[];
  /**
   * The corners of each plastic: a plate that covers a space closed in by
   * walls, just under their tops. The ball never gets there, so the physics
   * has none of them.
   */
  plastics: (readonly Point[])[];
  plunger: Plunger;
  /** How many balls a game gives. */
  balls: number;
}
