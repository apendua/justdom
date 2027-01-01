import type { slab } from "../machine/geometry.ts";
import type { Machine, Point } from "../machine/types.ts";
import type { Field } from "./field.ts";

/**
 * What a table looks like: the lamps on its playfield, the art printed under
 * them, and the colours of everything that stands on it.
 *
 * A theme is the part the player chooses, and it goes on any machine. Where
 * the lamps go is worked out from where the parts stand (`lamps.ts`) and is
 * the same in every theme, so a machine edited part by part is dressed afresh
 * by calling `dress` again. The physics never sees any of this.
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
    | { kind: "target"; index: number }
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
  /**
   * Whether it is light added over the playfield, or ink laid over it, which
   * a playfield too pale to be lit any further needs.
   */
  blend: "light" | "ink";
}

/** The colour of each kind of part standing on the playfield. */
export interface PartColors {
  cabinet: string;
  wall: string;
  flipper: string;
  /** A bumper's foot, and the cap over it that lights. */
  skirt: string;
  cap: string;
  post: string;
  slingshot: string;
  rail: string;
  /** A one-way flap. */
  gate: string;
  /** A deck's tint, which the playfield under it shows through. */
  deck: string;
}

/**
 * The lettering a theme prints its word in: a font the player's system has,
 * or, since an SVG drawn as an image cannot load a font, the outlines of the
 * word's letters. An outline is one em tall in all, its baseline at 0 and `y`
 * down the page, and `width` is how far on the next letter starts.
 */
export type Lettering =
  { font: string } | { outlines: Readonly<Record<string, { width: number; path: string }>> };

/** The colours of a lamp, lit and as it is printed on the playfield. */
export interface LampColors {
  lit: string;
  unlit: string;
}

/**
 * A picture under a theme's field art. It keeps its shape and covers the
 * slab, and lines up with it at the near end, so a table shorter than the
 * picture loses its far end.
 */
export interface Picture {
  /** The file the scene loads. */
  url: string;
  /**
   * The same picture small, as a `data:` URL for the menu's cards: an SVG drawn
   * as an image loads no file.
   */
  card: string;
}

/**
 * Pictures on top of the bumpers' caps and the slingshots, all in one file of
 * six square cells, three across: a cap's face in each of the first two
 * columns' four, row by row, and in the last column, two cells tall, the left
 * slingshot's (`components/faces.ts`).
 */
export interface Faces {
  url: string;
  /** The colours of each face's bumper: of its cap's side and of its halo. */
  caps: readonly [LampColors, LampColors, LampColors, LampColors];
}

/** What a theme has to go by when it paints the playfield. */
export interface Painting {
  machine: Machine;
  field: Field;
  lamps: readonly Lamp[];
  /** The slab the art covers. */
  box: ReturnType<typeof slab>;
  /** The middle of the bumpers, and how far from it they reach. */
  bumpers: { centre: Point; spread: number };
}

export interface Theme {
  /** What the menu calls it. */
  name: string;
  /** The word its letter lamps spell. */
  word: string;
  letters: Lettering;
  /** Three colours that stand for it in the menu. */
  swatch: readonly [string, string, string];
  /** The dark, or the light, that a VR session and the page set it against. */
  room: string;
  /**
   * How brightly the room is lit, as a share of what a dark playfield is lit
   * by. Under all of it a pale one is too bright for its colours to show.
   */
  light: number;
  /**
   * How dark the parts shade the playfield and each other (`occlusion.ts`):
   * 1 takes off the light they hide, and more is darker. A dark field needs
   * more than a pale one for its shade to show.
   */
  occlusion: number;
  parts: PartColors;
  /** What a bumper's cap, a slingshot and the ball's glow light in. */
  glow: string;
  /** The colour a lamp of each colour lights in, and is printed in unlit. */
  lit: Readonly<Record<LampColor, string>>;
  unlit: Readonly<Record<LampColor, string>>;
  /**
   * What is printed where the ball cannot go, and how far its edge is
   * blurred, in centimetres. The slab's sides are this colour too.
   */
  shade: { color: string; opacity: number; soft: number };
  /** The colours of the lettering and of the line over the drain. */
  print: { wordmark: string; note: string; drainLine: string; glyph: string };
  tail: Tail;
  /** A picture for `paint` to paint over, or for all of the field's art. */
  picture?: Picture;
  /** What is on the bumpers' caps and the slingshots, if not one plain colour. */
  faces?: Faces;
  /** The field's own art, as SVG elements in the art's frame (`print.ts`). */
  paint(painting: Painting): string;
  /** What turns on the field, for a theme that has something that does. */
  turning?(painting: Painting): Turning;
}

/**
 * A piece of the field's art that turns about a point, over the print and
 * under the lamps and the shade. It is left out of the printed art, and
 * `TurningView` draws it live. One path in one colour, since every shape in a
 * live SVG is a draw of its own.
 */
export interface Turning {
  /** The point it turns about. */
  at: Point;
  /** How far from there it reaches. */
  reach: number;
  /** SVG path data about that point, with `y` down the page. */
  path: string;
  color: string;
  opacity: number;
  /** Where a turn starts, in degrees clockwise on the page. */
  from: number;
  /** How many seconds a turn takes. */
  seconds: number;
}

/** A machine dressed in a theme. */
export interface Decor {
  theme: Theme;
  /** Where the machine has room, which its lamps and art went by. */
  field: Field;
  lamps: readonly Lamp[];
  /**
   * The printed playfield as an SVG document, drawn over the machine's slab
   * (`slab` in `machine/geometry.ts`) with the drawing's `y` running up the
   * page, every lamp printed unlit. A theme with a picture has that under it.
   */
  art: string;
  /** What turns over the art, if the theme has something that does. */
  turning?: Turning;
  /** The art with what turns standing still in it, for a picture. */
  still: string;
}
