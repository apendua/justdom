import {
  distanceToRun,
  flipperTip,
  onPlayfield,
  RAIL_RADIUS,
  slab,
  slingshotFace,
  STAND_UP_THICKNESS,
  TRACK_DEPTH,
  trackHalfWidth,
  trackLine,
  WALL_THICKNESS,
} from "../machine/geometry.ts";
import type { Flipper, Machine, Point, Slingshot } from "../machine/types.ts";

/**
 * Where a machine has room: how far each point of the playfield is from the
 * nearest part, and where the ball can get to.
 *
 * A theme's lamps are placed and its art printed by these rather than by
 * coordinates of its own, so a machine with its parts moved, added or taken
 * away gets art that fits it. Nothing here knows about a theme. A flap
 * (`Gate`) is no part here, since the ball goes under it, so a lamp may lie
 * under one. Nor is anything the ball passes under: a deck, what stands on it,
 * and a track where it is high enough.
 *
 * The field is a grid over the slab, `FIELD_STEP` apart. Each cell holds its
 * middle's clearance, the distance to the nearest part's surface, up to
 * `CLEARANCE_CAP`: a cell further than that from every part holds the cap.
 * The ball's middle can stand where the clearance is more than the ball's
 * radius, less half a cell for the grid's coarseness, and the cells it can
 * get to from the plunger's rest, stepping to any of the eight round it,
 * are its reach. The reach stops at the flippers' tips at rest: a ball
 * below them is on its way to the drain, so the pockets it could only get
 * to from there, under a guide say, are left out. The cells within a ball's
 * radius of the reach are what the ball covers: the playfield as the ball
 * knows it, up to the surface of every part round it.
 */

/** How far apart the field's cells are, in centimetres. */
export const FIELD_STEP = 0.5;

/**
 * The most clearance a cell records, in centimetres. Each part measures only
 * the cells this near its box, which keeps building a field to a few
 * milliseconds' work.
 */
export const CLEARANCE_CAP = 8;

export type PartKind =
  "wall" | "rail" | "track" | "bumper" | "post" | "slingshot" | "standUp" | "flipper";

/** A part of the drawing, as the field measures it. */
export interface Part {
  kind: PartKind;
  /** The part's index in its list of the drawing; a flipper's is its side. */
  index: number;
  /** The corners of a box holding the whole part. */
  min: Point;
  max: Point;
  /** How far `p` is from the part's surface: 0 on it, less inside it. */
  distance(p: Point): number;
}

/** The box round `points`, grown by `radius` on every side. */
function boxOf(points: readonly Point[], radius: number): { min: Point; max: Point } {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    min: [Math.min(...xs) - radius, Math.min(...ys) - radius],
    max: [Math.max(...xs) + radius, Math.max(...ys) + radius],
  };
}

function runPart(kind: PartKind, index: number, a: Point, b: Point, radius: number): Part {
  return {
    kind,
    index,
    ...boxOf([a, b], radius),
    distance: (p) => distanceToRun(p, a, b) - radius,
  };
}

function roundPart(kind: PartKind, index: number, at: Point, radius: number): Part {
  return {
    kind,
    index,
    ...boxOf([at], radius),
    distance: (p) => {
      const dx = p[0] - at[0];
      const dy = p[1] - at[1];
      return Math.sqrt(dx * dx + dy * dy) - radius;
    },
  };
}

/** A slingshot's triangle: the distance to its nearest side, less inside. */
function slingshotPart(index: number, { from, to, back }: Slingshot): Part {
  const side = (p: Point, a: Point, b: Point) =>
    (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  return {
    kind: "slingshot",
    index,
    ...boxOf([from, to, back], 0),
    distance(p) {
      const edge = Math.min(
        distanceToRun(p, from, to),
        distanceToRun(p, to, back),
        distanceToRun(p, back, from),
      );
      const s1 = side(p, from, to);
      const s2 = side(p, to, back);
      const s3 = side(p, back, from);
      const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
      return inside ? -edge : edge;
    },
  };
}

/**
 * A flipper's blade at both ends of its swing, each as a run that narrows
 * from the pivot's round to the tip's. Between the two the ball can be, so
 * the field leaves the swing open and keeps the blade itself.
 */
function flipperParts(side: number, flipper: Flipper): Part[] {
  return [flipper.rest, flipper.raised].map((angle) => {
    const tip = flipperTip(flipper, angle);
    const { pivot, baseRadius, tipRadius } = flipper;
    const dx = tip[0] - pivot[0];
    const dy = tip[1] - pivot[1];
    const lengthSquared = dx * dx + dy * dy;
    return {
      kind: "flipper" as const,
      index: side,
      ...boxOf([pivot, tip], baseRadius),
      distance(p: Point) {
        const t = Math.min(
          1,
          Math.max(0, ((p[0] - pivot[0]) * dx + (p[1] - pivot[1]) * dy) / lengthSquared),
        );
        const ax = p[0] - pivot[0] - t * dx;
        const ay = p[1] - pivot[1] - t * dy;
        const along = Math.sqrt(ax * ax + ay * ay);
        return along - (baseRadius + (tipRadius - baseRadius) * t);
      },
    };
  });
}

/**
 * Every part of the drawing on the playfield as the field measures it: a part
 * on a deck is left out, since the ball passes under it. A slingshot too thin
 * to have a face is left out, as the physics and the scene leave it out.
 */
export function partsOf(machine: Machine): Part[] {
  const parts: Part[] = [];
  machine.walls.forEach((wall, i) =>
    parts.push(runPart("wall", i, wall.from, wall.to, WALL_THICKNESS / 2)),
  );
  machine.standUps.forEach(({ from, to }, i) =>
    parts.push(runPart("standUp", i, from, to, STAND_UP_THICKNESS / 2)),
  );
  machine.rails.forEach((rail, i) => {
    if (!onPlayfield(rail)) {
      return;
    }
    for (let k = 1; k < rail.points.length; k++) {
      parts.push(runPart("rail", i, rail.points[k - 1], rail.points[k], RAIL_RADIUS));
    }
  });
  machine.tracks.forEach((track, i) => {
    // The stretches too low for a ball to pass under.
    const { points } = trackLine(track);
    const clear = 2 * machine.ballRadius + TRACK_DEPTH;
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      if (Math.min(a[2], b[2]) < clear) {
        const half = trackHalfWidth(machine.ballRadius);
        parts.push(runPart("track", i, [a[0], a[1]], [b[0], b[1]], half));
      }
    }
  });
  machine.bumpers.forEach((bumper, i) => {
    if (onPlayfield(bumper)) {
      parts.push(roundPart("bumper", i, bumper.at, bumper.radius));
    }
  });
  machine.posts.forEach((post, i) => parts.push(roundPart("post", i, post.at, post.radius)));
  machine.slingshots.forEach((slingshot, i) => {
    if (slingshotFace(slingshot)) {
      parts.push(slingshotPart(i, slingshot));
    }
  });
  machine.flippers.forEach((flipper, side) => parts.push(...flipperParts(side, flipper)));
  return parts;
}

/**
 * The nearest part to `p` and how far its surface is, leaving out any part
 * `skip` says to. With no parts left, the distance is infinite.
 */
export function nearestPart(
  parts: readonly Part[],
  p: Point,
  skip?: (part: Part) => boolean,
): { distance: number; part: Part | null } {
  let distance = Infinity;
  let nearest: Part | null = null;
  for (const part of parts) {
    if (skip?.(part)) {
      continue;
    }
    const d = part.distance(p);
    if (d < distance) {
      distance = d;
      nearest = part;
    }
  }
  return { distance, part: nearest };
}

export interface Field {
  machine: Machine;
  parts: readonly Part[];
  /** The middle of the grid's first cell, its lowest `x` and `y`. */
  origin: Point;
  columns: number;
  rows: number;
  /** Per cell, row by row from the drain end: its middle's clearance. */
  clearance: Float32Array;
  /** Per cell, 1 where the ball's middle can get to from the plunger. */
  reach: Uint8Array;
  /** Per cell, 1 where the ball covers it: within its radius of the reach. */
  cover: Uint8Array;
}

type Grid = Pick<Field, "origin" | "columns" | "rows">;

/** The cell holding `p`, or -1 for a point off the grid. */
export function cellAt({ origin, columns, rows }: Grid, [x, y]: Point): number {
  const column = Math.round((x - origin[0]) / FIELD_STEP);
  const row = Math.round((y - origin[1]) / FIELD_STEP);
  if (column < 0 || row < 0 || column >= columns || row >= rows) {
    return -1;
  }
  return row * columns + column;
}

/** Whether the ball's middle can get to `p`. */
export function reaches(field: Field, p: Point): boolean {
  const cell = cellAt(field, p);
  return cell >= 0 && field.reach[cell] === 1;
}

/** Whether the ball covers `p`. */
export function covers(field: Field, p: Point): boolean {
  const cell = cellAt(field, p);
  return cell >= 0 && field.cover[cell] === 1;
}

/** The middle of a cell. */
export function cellMiddle(field: Field, cell: number): Point {
  return [
    field.origin[0] + (cell % field.columns) * FIELD_STEP,
    field.origin[1] + Math.floor(cell / field.columns) * FIELD_STEP,
  ];
}

export function createField(machine: Machine): Field {
  const parts = partsOf(machine);
  const box = slab(machine);
  const origin: Point = [box.min[0], box.min[1]];
  const columns = Math.floor((box.max[0] - box.min[0]) / FIELD_STEP) + 1;
  const rows = Math.floor((box.max[1] - box.min[1]) / FIELD_STEP) + 1;
  const clearance = new Float32Array(columns * rows).fill(CLEARANCE_CAP);
  const p: [number, number] = [0, 0];
  const column = (x: number) => Math.round((x - origin[0]) / FIELD_STEP);
  const row = (y: number) => Math.round((y - origin[1]) / FIELD_STEP);
  for (const part of parts) {
    const c0 = Math.max(0, column(part.min[0] - CLEARANCE_CAP));
    const c1 = Math.min(columns - 1, column(part.max[0] + CLEARANCE_CAP));
    const r0 = Math.max(0, row(part.min[1] - CLEARANCE_CAP));
    const r1 = Math.min(rows - 1, row(part.max[1] + CLEARANCE_CAP));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        p[0] = origin[0] + c * FIELD_STEP;
        p[1] = origin[1] + r * FIELD_STEP;
        const cell = r * columns + c;
        const d = part.distance(p);
        if (d < clearance[cell]) {
          clearance[cell] = d;
        }
      }
    }
  }

  // The reach: a flood from the plunger's rest through every cell the ball's
  // middle fits in, eight ways, no lower than the flippers' tips.
  const reach = new Uint8Array(columns * rows);
  const lowest = Math.min(
    ...machine.flippers.map((flipper) => flipperTip(flipper, flipper.rest)[1]),
  );
  const firstRow = Math.max(0, Math.ceil((lowest - origin[1]) / FIELD_STEP));
  const room = machine.ballRadius - FIELD_STEP / 2;
  const open = (cell: number) => cell >= firstRow * columns && clearance[cell] > room;
  const start = cellAt({ origin, columns, rows }, machine.plunger.rest);
  const queue: number[] = [];
  if (start >= 0 && open(start)) {
    reach[start] = 1;
    queue.push(start);
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const c = cell % columns;
    const r = Math.floor(cell / columns);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= columns || nr >= rows) {
          continue;
        }
        const next = nr * columns + nc;
        if (!reach[next] && open(next)) {
          reach[next] = 1;
          queue.push(next);
        }
      }
    }
  }

  // The cover: every cell within a ball's radius of a cell of the reach.
  const cover = new Uint8Array(columns * rows);
  const span = Math.ceil(machine.ballRadius / FIELD_STEP);
  const limit = (machine.ballRadius / FIELD_STEP) ** 2;
  for (const cell of queue) {
    const cc = cell % columns;
    const cr = Math.floor(cell / columns);
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const c = cc + dx;
        const r = cr + dy;
        if (dx * dx + dy * dy <= limit && c >= 0 && r >= 0 && c < columns && r < rows) {
          cover[r * columns + c] = 1;
        }
      }
    }
  }
  return { machine, parts, origin, columns, rows, clearance, reach, cover };
}
