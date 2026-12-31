import {
  BLADE_HEIGHT,
  bladeOutline,
  DECK_THICKNESS,
  distanceToRun,
  onPlayfield,
  postHeight,
  RAIL_RADIUS,
  railHeight,
  slab,
  slingshotFace,
  STAND_UP_HEIGHT,
  STAND_UP_THICKNESS,
  trackHalfWidth,
  trackLine,
  WALL_THICKNESS,
  wallPose,
  withinDeck,
} from "../machine/geometry.ts";
import type { Deck, Flipper, Machine, Point, RaisedPoint, Wall } from "../machine/types.ts";
import { DECK_OPACITY } from "./preview.ts";

/**
 * Ambient occlusion: how much of the open space over the playfield each place
 * on it is hidden from by what stands there, which is how much darker it is
 * drawn. Nothing here knows about three.js.
 *
 * A place that sees everything has 0 hidden, and one at the foot of a long
 * wall has half. Light from straight up counts for more than light from low
 * down, as it does on a matt surface. Each kind of part has a formula for the
 * share it hides, so there are no rays to cast and no noise to smooth:
 *
 * - A wall, a slingshot, a target, a post and a bumper stand on the playfield.
 *   Each side that faces the place hides an upright rectangle's worth
 *   (`hiddenByFace`).
 * - A rail and a track hang over it as strips, and a track lets some light
 *   through between its rods.
 * - A deck hangs over it as a flat plate, and hides as little as its tint does.
 *
 * What several parts leave open is multiplied together. A part behind another
 * then counts a little though it is out of sight, which is too little to see.
 *
 * `occlusionOf` holds these for a machine, worked out once, a row at a time
 * so that a scene can spread them over its frames. The flippers and the ball
 * move, so they are not in it: a flipper carries a small map of its own
 * (`bladeOcclusion`) and so does the ball (`ballOcclusion`). A flap swings and
 * is thin, and has no shade.
 */

/** How far apart the baked map's cells are, about, in centimetres. */
const STEP = 0.5;

/** How far from a part's box it still hides anything, in centimetres. */
const REACH = 10;

/** How much of the light over it a track stops: the rest passes its rods. */
const TRACK_DENSITY = 0.5;

/** How far round a flipper and the ball their own maps reach, in centimetres. */
const BLADE_MARGIN = 5;
const BALL_REACH = 4;

/** How many cells across the flipper's and the ball's own maps are. */
const BLADE_COLUMNS = 48;
const BALL_COLUMNS = 48;

/**
 * A map of what is hidden over a box of the drawing, from 0 to 1, one value
 * at the middle of each cell, row by row from the box's lowest `y`.
 */
export interface Occlusion {
  min: Point;
  max: Point;
  columns: number;
  rows: number;
  hidden: Float32Array;
}

/** Something that hides part of the light, and the box round it. */
interface Occluder {
  min: Point;
  max: Point;
  hides(x: number, y: number): number;
}

/**
 * The share an upright face hides, `height` tall. Its line is `off` away, and
 * the face runs along that from `from` to `to`, measured from the point of it
 * straight in front of the place.
 */
function hiddenByFace(off: number, height: number, from: number, to: number): number {
  const k = off / Math.sqrt(off * off + height * height);
  const [a, b] = [from / off, to / off];
  return (Math.atan(b) - Math.atan(a) - k * (Math.atan(k * b) - Math.atan(k * a))) / (2 * Math.PI);
}

/** The box round `points`, grown by `radius` on every side. */
function boxOf(points: readonly (Point | RaisedPoint)[], radius = 0) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    min: [Math.min(...xs) - radius, Math.min(...ys) - radius] as const,
    max: [Math.max(...xs) + radius, Math.max(...ys) + radius] as const,
  };
}

/** Twice a polygon's area, positive when its corners run anticlockwise. */
function turning(corners: readonly Point[]): number {
  return corners.reduce((sum, [x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    return sum + x * ny - nx * y;
  }, 0);
}

const anticlockwise = (corners: readonly Point[]): readonly Point[] =>
  turning(corners) < 0 ? [...corners].reverse() : corners;

/**
 * A block standing on the playfield, its corners round a convex shape. A
 * place under it is given what one against its side has, so the map runs on
 * under the block without a lighter edge.
 */
function block(outline: readonly Point[], height: number): Occluder {
  const corners = anticlockwise(outline);
  return {
    ...boxOf(corners),
    hides(x, y) {
      let hidden = 0;
      let outside = false;
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % corners.length];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const ux = (b[0] - a[0]) / length;
        const uy = (b[1] - a[1]) / length;
        // How far out from this side the place is, and along it from `a`.
        const off = (x - a[0]) * uy - (y - a[1]) * ux;
        if (off <= 0) {
          continue;
        }
        outside = true;
        const along = (x - a[0]) * ux + (y - a[1]) * uy;
        hidden += hiddenByFace(off, height, -along, length - along);
      }
      return outside ? hidden : 0.5;
    },
  };
}

/** A round part standing on the playfield, taken for the face it turns to a place. */
function column(at: Point, radius: number, height: number): Occluder {
  return {
    ...boxOf([at], radius),
    hides(x, y) {
      const far = Math.hypot(x - at[0], y - at[1]);
      if (far <= radius) {
        return 0.5;
      }
      // The face spans the angle the round does, seen from the place.
      const off = far - radius;
      const half = (off * radius) / Math.sqrt(far * far - radius * radius);
      return hiddenByFace(off, height, -half, half);
    },
  };
}

/**
 * A strip hung over the playfield along `points`, `half` to each side of its
 * middle, stopping `density` of the light. A place goes by the run nearest it,
 * as if that ran on both ways.
 */
function strip(points: readonly RaisedPoint[], half: number, density: number): Occluder {
  const line = points.map(([x, y]): Point => [x, y]);
  // One point, written for each place, so nothing is allocated for them.
  const p: [number, number] = [0, 0];
  return {
    ...boxOf(points, half),
    hides(x, y) {
      p[0] = x;
      p[1] = y;
      let nearest = Infinity;
      let height = 0;
      for (let i = 1; i < line.length; i++) {
        const d = distanceToRun(p, line[i - 1], line[i]);
        if (d < nearest) {
          nearest = d;
          height = (points[i - 1][2] + points[i][2]) / 2;
        }
      }
      const side = (d: number) => d / Math.hypot(d, height);
      return (density * (side(nearest + half) - side(nearest - half))) / 2;
    },
  };
}

/** Half a track's points, its two ends among them: enough for a soft shade. */
function everyOther(points: readonly RaisedPoint[]): RaisedPoint[] {
  return points.filter((_, i) => i % 2 === 0 || i === points.length - 1);
}

/** A deck: a flat plate `height` over the playfield, by Lambert's formula. */
function plate(deck: Deck): Occluder {
  const corners = anticlockwise(deck.corners);
  const h = deck.height - DECK_THICKNESS;
  return {
    ...boxOf(corners),
    hides(x, y) {
      let sum = 0;
      for (let i = 0; i < corners.length; i++) {
        const ax = corners[i][0] - x;
        const ay = corners[i][1] - y;
        const bx = corners[(i + 1) % corners.length][0] - x;
        const by = corners[(i + 1) % corners.length][1] - y;
        // The two corners' cross product: its length and its upright part.
        const up = ax * by - ay * bx;
        const across = Math.hypot(h * (ay - by), h * (bx - ax), up);
        sum += (up / across) * Math.atan2(across, ax * bx + ay * by + h * h);
      }
      return (DECK_OPACITY * sum) / (2 * Math.PI);
    },
  };
}

/** The corners, seen from above, of a wall or a target `thickness` through. */
function uprightCorners(run: Wall, thickness: number): Point[] {
  const { angle } = wallPose(run);
  const x = (-Math.sin(angle) * thickness) / 2;
  const y = (Math.cos(angle) * thickness) / 2;
  const { from: a, to: b } = run;
  return [
    [a[0] - x, a[1] - y],
    [b[0] - x, b[1] - y],
    [b[0] + x, b[1] + y],
    [a[0] + x, a[1] + y],
  ];
}

/** Everything on a machine that shades its playfield and does not move. */
function occluders(machine: Machine): Occluder[] {
  const { partHeight } = machine;
  return [
    ...machine.walls.map((wall) => block(uprightCorners(wall, WALL_THICKNESS), partHeight)),
    ...machine.slingshots
      .filter((slingshot) => slingshotFace(slingshot))
      .map(({ from, to, back }) => block([from, to, back], partHeight)),
    ...machine.standUps.map((standUp) =>
      block(uprightCorners(standUp, STAND_UP_THICKNESS), STAND_UP_HEIGHT),
    ),
    ...machine.bumpers.filter(onPlayfield).map(({ at, radius }) => column(at, radius, partHeight)),
    ...machine.posts.map((post) => column(post.at, post.radius, postHeight(machine, post))),
    ...machine.rails.filter(onPlayfield).map(({ points }) =>
      strip(
        points.map(([x, y]) => [x, y, railHeight(machine)]),
        RAIL_RADIUS,
        1,
      ),
    ),
    ...machine.tracks.map((track) =>
      strip(everyOther(trackLine(track).points), trackHalfWidth(machine.ballRadius), TRACK_DENSITY),
    ),
    ...machine.decks.map(plate),
  ];
}

/** A map being worked out, one row of one part of the machine to a step. */
export class OcclusionBake {
  readonly map: Occlusion;
  /** The parts not in the map yet, the last of them the one being worked on. */
  private readonly parts: Occluder[];
  /** The row that part has come to. */
  private row = 0;

  constructor(
    { min, max }: { min: Point; max: Point },
    columns: number,
    rows: number,
    parts: readonly Occluder[],
  ) {
    this.map = { min, max, columns, rows, hidden: new Float32Array(columns * rows) };
    this.parts = [...parts];
  }

  /** Whether every part is in the map. */
  get done(): boolean {
    return this.parts.length === 0;
  }

  /**
   * Put the next row of the part being worked on in the map, if anything is
   * left. A row is little enough work that a frame can stop after any of them.
   */
  step(): void {
    if (this.done) {
      return;
    }
    const part = this.parts[this.parts.length - 1];
    const { min, max, columns, rows, hidden } = this.map;
    const row = this.row++;
    if (this.row === rows) {
      this.parts.pop();
      this.row = 0;
    }
    const y = min[1] + ((row + 0.5) * (max[1] - min[1])) / rows;
    const offY = Math.max(0, part.min[1] - y, y - part.max[1]);
    if (offY >= REACH) {
      return;
    }
    const dx = (max[0] - min[0]) / columns;
    for (let column = 0; column < columns; column++) {
      const x = min[0] + (column + 0.5) * dx;
      const offX = Math.max(0, part.min[0] - x, x - part.max[0]);
      const far = (offX * offX + offY * offY) / (REACH * REACH);
      if (far < 1) {
        // Eased out to nothing at the reach, which would show as a line.
        const share = part.hides(x, y) * (1 - far);
        const cell = row * columns + column;
        hidden[cell] += (1 - hidden[cell]) * share;
      }
    }
  }

  /** Do every step that is left. */
  finish(): Occlusion {
    while (!this.done) {
      this.step();
    }
    return this.map;
  }
}

const bakes = new WeakMap<Machine, OcclusionBake>();

/**
 * What is hidden from each place on a machine's slab by the parts that do not
 * move. A machine has one bake, kept for as long as the machine is, and it is
 * the same in every theme. Whoever draws it steps it until it is done.
 */
export function occlusionOf(machine: Machine): OcclusionBake {
  let bake = bakes.get(machine);
  if (!bake) {
    const box = slab(machine);
    bake = new OcclusionBake(
      box,
      Math.round((box.max[0] - box.min[0]) / STEP),
      Math.round((box.max[1] - box.min[1]) / STEP),
      occluders(machine),
    );
    bakes.set(machine, bake);
  }
  return bake;
}

/**
 * What a flipper hides from the level it is on, in the blade's own frame: its
 * pivot at the origin and the blade along +x, as `flipperBladePoints` has it.
 */
export function bladeOcclusion(flipper: Flipper): Occlusion {
  const outline = bladeOutline(flipper);
  const box = boxOf(outline, BLADE_MARGIN);
  const aspect = (box.max[1] - box.min[1]) / (box.max[0] - box.min[0]);
  return faded(
    new OcclusionBake(box, BLADE_COLUMNS, Math.round(BLADE_COLUMNS * aspect), [
      block(outline, BLADE_HEIGHT),
    ]).finish(),
  );
}

/**
 * What a ball of radius 1 hides from the level it rests on, about its own
 * middle. A ball of another size has the same map at that size, and one off the
 * ground a wider and fainter one (`ballSpread`).
 */
export function ballOcclusion(): Occlusion {
  const ball = {
    ...boxOf([[0, 0]], 1),
    hides: (x: number, y: number) => (x * x + y * y + 1) ** -1.5,
  };
  const box = boxOf([[0, 0]], BALL_REACH);
  return faded(new OcclusionBake(box, BALL_COLUMNS, BALL_COLUMNS, [ball]).finish());
}

/** A map eased to nothing at its edges, so that it can be laid over anything. */
function faded(map: Occlusion): Occlusion {
  const { columns, rows, hidden } = map;
  const inward = (i: number, count: number) => {
    const t = Math.min(1, (4 * Math.min(i, count - 1 - i)) / count);
    return t * t * (3 - 2 * t);
  };
  return {
    ...map,
    hidden: hidden.map(
      (share, i) => share * inward(i % columns, columns) * inward(Math.floor(i / columns), rows),
    ),
  };
}

/**
 * How far a ball's shade has spread with its middle `height` over a level: how
 * many of its radii one unit of `ballOcclusion` covers. It thins as it
 * spreads, to one over the square of this.
 */
export function ballSpread(height: number, radius: number): number {
  return Math.max(1, height / radius);
}

/**
 * How high the level is that a ball over `at` shades, with its underside
 * `bottom` over the playfield: the deck it is over, or else the playfield.
 */
export function levelUnder(machine: Machine, at: Point, bottom: number): number {
  let level = 0;
  // By index, since this runs every frame and an iterator is an object.
  for (let i = 0; i < machine.decks.length; i++) {
    const deck = machine.decks[i];
    if (deck.height > level && bottom > deck.height - DECK_THICKNESS && withinDeck(deck, at)) {
      level = deck.height;
    }
  }
  return level;
}

/**
 * How opaque the black laid over a place is for the share that is hidden from
 * it. A theme's `occlusion` is the power the share still seen is raised to, so
 * 1 takes off that much of the light and more is darker. A picture's values are
 * about the square root of the light they stand for, and it is those that
 * the black is mixed with.
 */
export function shadeOpacity(hidden: number, occlusion: number): number {
  return 1 - (1 - Math.min(1, hidden)) ** (occlusion / 2);
}

/** A map as black pixels, four bytes each, as opaque as the shade is dark. */
export function shadePixels(
  { hidden }: Occlusion,
  occlusion: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(hidden.length * 4);
  hidden.forEach((share, i) => {
    pixels[4 * i + 3] = 255 * shadeOpacity(share, occlusion);
  });
  return pixels;
}
