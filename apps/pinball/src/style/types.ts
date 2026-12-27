import type { Machine, Point } from "../machine/types.ts";

/**
 * What a style makes of a machine: the lamps on its playfield and the art
 * printed under them.
 *
 * A style is a function of the machine and nothing else. It works out where
 * its lamps go and what it prints from where the parts stand, so a machine
 * edited part by part is dressed afresh by calling the style again, and two
 * machines in one style look like one family. The physics never sees any of
 * this.
 */

export type LampShape = "circle" | "arrow" | "ring" | "star" | "letter";

export type LampColor = "amber" | "coral" | "cyan" | "white";

interface LampBase {
  shape: LampShape;
  at: Point;
  /** The shape's outer radius, in centimetres. */
  size: number;
  /** Which way the shape points, in degrees anticlockwise from +x. */
  angle: number;
  color: LampColor;
}

/**
 * A lamp on the playfield. Its kind says what lights it; `lights.ts` gives
 * the rules for each.
 */
export type Lamp = LampBase &
  (
    | { kind: "pass" }
    | { kind: "hit"; part: "bumper" | "post"; index: number }
    | { kind: "lane"; index: number }
    | { kind: "letter"; index: number; glyph: string }
  );

/**
 * A light the ball trails behind it on the playfield while it moves fast
 * (`trail.ts`).
 */
export interface Tail {
  color: string;
  /** How many of the ball's last places, one a frame, it reaches back. */
  length: number;
  /** How wide it is at the ball, as a share of the ball's radius. */
  width: number;
}

export interface Decor {
  lamps: readonly Lamp[];
  /** The colour a lamp of each colour lights in. */
  lit: Readonly<Record<LampColor, string>>;
  /** The slab's edges, and its top until the art is drawn. */
  edge: string;
  /** The ball's tail, or null for a style whose ball has none. */
  tail: Tail | null;
  /**
   * The printed playfield as an SVG document, drawn over the machine's slab
   * (`slab` in `machine/geometry.ts`) with the drawing's `y` running up the
   * page, every lamp printed unlit.
   */
  art: string;
}

export type Style = (machine: Machine) => Decor;
