import type { Bumper, Flipper, Gate, Machine, Point, Rail, Slingshot, Wall } from "./types.ts";

/**
 * The measurements the physics and the scene both take off a machine. One
 * place for each, so that a collider and the mesh drawn over it cannot
 * disagree about where a wall stands or how a flipper is shaped.
 */

export const DEGREES = Math.PI / 180;

/** How thick a wall is drawn and collided, in centimetres. */
export const WALL_THICKNESS = 0.8;

/**
 * A wall as a box: where its middle is, how long it is and which way it
 * runs.
 */
export interface WallPose {
  centre: Point;
  length: number;
  /** Anticlockwise from +x, in radians. */
  angle: number;
}

export function wallPose({ from, to }: Wall): WallPose {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  return {
    centre: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
    length: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
  };
}

/** How far `p` is from the straight run between `a` and `b`. */
export function distanceToRun(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.min(
    1,
    Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)),
  );
  const x = p[0] - a[0] - t * dx;
  const y = p[1] - a[1] - t * dy;
  return Math.sqrt(x * x + y * y);
}

/**
 * The points of an arc, `from` one angle `to` another about a centre, in
 * degrees anticlockwise from +x, at both ends and `segments - 1` between.
 */
export function arcPoints(
  centre: Point,
  radius: number,
  from: number,
  to: number,
  segments: number,
): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (from + ((to - from) * i) / segments) * DEGREES;
    points.push([centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)]);
  }
  return points;
}

/**
 * The walls that draw an arc as `segments` straight runs, between the points
 * `arcPoints` gives. The far end of a table is one of these.
 */
export function arc(
  centre: Point,
  radius: number,
  from: number,
  to: number,
  segments: number,
): Wall[] {
  const points = arcPoints(centre, radius, from, to, segments);
  const walls: Wall[] = [];
  for (let i = 1; i < points.length; i++) {
    walls.push({ from: points[i - 1], to: points[i] });
  }
  return walls;
}

/** How far a bumper's cap reaches past its skirt, as a share of the radius. */
const BUMPER_CAP_OVERHANG = 1.15;

/** How far a bumper's cap stands clear of the top of a ball, in centimetres. */
const BUMPER_CAP_CLEARANCE = 0.1;

/**
 * A pop bumper as it is drawn: a skirt standing on the playfield under a
 * wider cap whose top is level with the glass. The cap's underside is a
 * little above the top of a ball on the playfield, so a ball against the
 * skirt, which is what the physics collides, passes under the overhang
 * rather than through it. The skirt ends at the cap's middle rather than
 * level with its top, since two faces in one plane are drawn in whichever
 * order the depth buffer happens to settle, which flickers as the head
 * moves.
 */
export function bumperShape(machine: Machine, bumper: Bumper) {
  const capTop = machine.glassHeight;
  const capBottom = 2 * machine.ballRadius + BUMPER_CAP_CLEARANCE;
  const capHeight = capTop - capBottom;
  const capCentre = capBottom + capHeight / 2;
  return {
    capRadius: bumper.radius * BUMPER_CAP_OVERHANG,
    capHeight,
    capCentre,
    skirtHeight: capCentre,
  };
}

/** How tall a flipper's blade stands, in centimetres. */
export const BLADE_HEIGHT = 2.4;

/** How many points round each end of a flipper's blade. */
const BLADE_SIDES = 24;

/**
 * The flipper's blade as a cloud of points, pivot at the origin and the blade
 * lying along +x, standing on the playfield: the two rounds of its ends on
 * the floor and again at `BLADE_HEIGHT`. The physics takes their convex hull
 * as the collider and the scene takes the same hull as the mesh, so what the
 * ball meets is what is drawn.
 */
export function flipperBladePoints(flipper: Flipper): Float32Array {
  const points: number[] = [];
  const ends: [x: number, r: number][] = [
    [0, flipper.baseRadius],
    [flipper.length, flipper.tipRadius],
  ];
  for (const z of [0, BLADE_HEIGHT]) {
    for (const [x, r] of ends) {
      for (let i = 0; i < BLADE_SIDES; i++) {
        const a = (i / BLADE_SIDES) * Math.PI * 2;
        // x along the blade, y up off the playfield, z across it: the
        // physics' frame, where the drawing's y is -z.
        points.push(x + r * Math.cos(a), z, r * Math.sin(a));
      }
    }
  }
  return new Float32Array(points);
}

/** Where a flipper's tip is at `angle` degrees. */
export function flipperTip(flipper: Flipper, angle: number): Point {
  return [
    flipper.pivot[0] + flipper.length * Math.cos(angle * DEGREES),
    flipper.pivot[1] + flipper.length * Math.sin(angle * DEGREES),
  ];
}

/** A slingshot's live side, measured. */
export interface SlingshotFace {
  from: Point;
  length: number;
  /** A unit vector along the face, from `from` towards `to`. */
  along: Point;
  /** A unit vector square to the face, pointing away from `back`. */
  out: Point;
}

/**
 * The least a slingshot's triangle may measure across, in centimetres: its
 * smallest height, from a corner square to the side opposite. One thinner
 * than this, its corners dragged into a line or onto each other, has no face
 * to kick with and no body to collide, and is left out of the table. The
 * physics and the scene both decide by `slingshotFace`, which says so, and
 * a triangle this thick or thicker always has a hull.
 */
export const MIN_SLINGSHOT_THICKNESS = 0.1;

/** A slingshot's face, or `null` for one too thin to have one. */
export function slingshotFace({ from, to, back }: Slingshot): SlingshotFace | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const twiceArea = Math.abs(dx * (back[1] - from[1]) - dy * (back[0] - from[0]));
  const longest = Math.max(
    Math.hypot(dx, dy),
    Math.hypot(back[0] - from[0], back[1] - from[1]),
    Math.hypot(back[0] - to[0], back[1] - to[1]),
  );
  // The smallest height is the one onto the longest side.
  if (longest === 0 || twiceArea / longest < MIN_SLINGSHOT_THICKNESS) {
    return null;
  }
  const length = Math.hypot(dx, dy);
  const along: Point = [dx / length, dy / length];
  // One of the two squares to the face; turned round if `back` is on its
  // side, so the face kicks the way it faces whichever way the corners run.
  let out: Point = [along[1], -along[0]];
  if ((back[0] - from[0]) * out[0] + (back[1] - from[1]) * out[1] > 0) {
    out = [-out[0], -out[1]];
  }
  return { from, length, along, out };
}

/**
 * Whether a ball whose middle is at `at` is in front of the face: on its
 * outer side, no further from it than `reach`, and between its two ends,
 * rather than round a corner. A ball that touches a slingshot there is
 * kicked; one that touches it anywhere else is not. The caller says how far
 * a touching ball can be from the face, and where it was: `table.ts` judges
 * it where it stood as the step that found the contact started. The bound
 * keeps a contact left on by mistake from kicking a ball across the table.
 */
export function facesBall(face: SlingshotFace, at: Point, reach: number): boolean {
  const x = at[0] - face.from[0];
  const y = at[1] - face.from[1];
  const across = x * face.out[0] + y * face.out[1];
  const along = x * face.along[0] + y * face.along[1];
  return across > 0 && across <= reach && along >= 0 && along <= face.length;
}

/**
 * A slingshot as a cloud of points in the physics' frame, where the
 * drawing's `[x, y]` is `(x, h, -y)`: its three corners on the playfield and
 * again at the glass. The physics takes their convex hull as the collider and
 * the scene takes the same hull as the mesh.
 */
export function slingshotPoints(machine: Machine, slingshot: Slingshot): Float32Array {
  const points: number[] = [];
  for (const h of [0, machine.glassHeight]) {
    for (const [x, y] of [slingshot.from, slingshot.to, slingshot.back]) {
      points.push(x, h, -y);
    }
  }
  return new Float32Array(points);
}

/** How thick a rail's rod is, as a radius in centimetres. */
export const RAIL_RADIUS = 0.3;

/**
 * How high a rail's rod stands off the playfield: level with the middle of a
 * ball on it, so the ball meets the rod square on. Nothing passes under the
 * rod, whose underside is below the top of a ball on the playfield. Nothing
 * passes over it either while the glass is lower than `3 * ballRadius +
 * RAIL_RADIUS`, the height a ball's top would reach with the ball resting on
 * the rod; `machine.test.ts` holds every table to that.
 */
export function railHeight(machine: Machine): number {
  return machine.ballRadius;
}

/**
 * A rail's straight runs, one between each point and the next, measured as a
 * wall is. Each is drawn and collided as a capsule, whose round ends meet at
 * the points as a joint.
 */
export function railRuns(rail: Rail): WallPose[] {
  const runs: WallPose[] = [];
  for (let i = 1; i < rail.points.length; i++) {
    runs.push(wallPose({ from: rail.points[i - 1], to: rail.points[i] }));
  }
  return runs;
}

/**
 * The rotation, as a quaternion in the physics' frame, that lays a capsule
 * along a run at `angle` radians of the drawing. Rapier's capsules and
 * three's both stand along +y; this is the quarter turn that takes +y onto
 * the run.
 */
export function layAlong(angle: number): { x: number; y: number; z: number; w: number } {
  const s = Math.SQRT1_2;
  return { x: -Math.sin(angle) * s, y: 0, z: -Math.cos(angle) * s, w: s };
}

/** How thick a flap is, in centimetres. */
export const GATE_THICKNESS = 0.3;

/** A flap's line, measured, and the way through it. */
export interface GateLine {
  from: Point;
  length: number;
  /** A unit vector along the flap, from `from` towards `to`. */
  along: Point;
  /** A unit vector square to the flap, on the side `pass` points to. */
  through: Point;
}

export function gateLine({ from, to, pass }: Gate): GateLine {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  const along: Point = [dx / length, dy / length];
  const side = pass[0] * -along[1] + pass[1] * along[0] < 0 ? -1 : 1;
  return { from, length, along, through: [-along[1] * side, along[0] * side] };
}

/**
 * How far past the drawing the playfield's slab reaches, so a ball on its way
 * out is still rolling on something.
 */
export const FLOOR_MARGIN = 3;

/** How far under the playfield the floor's slab reaches. */
export const FLOOR_THICKNESS = 2;

/**
 * The drawing's box: the playfield, and whatever stands outside it, such as
 * the plunger lane beside `width` and a wall under the drain. Every part with
 * corners or points is taken in, so a part a designer drags off the
 * playfield still has the slab under it.
 */
export function bounds(machine: Machine): { min: Point; max: Point } {
  let minX = -machine.width / 2;
  let maxX = machine.width / 2;
  let minY = 0;
  let maxY = machine.length;
  const take = ([x, y]: Point) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const wall of machine.walls) {
    take(wall.from);
    take(wall.to);
  }
  for (const slingshot of machine.slingshots) {
    take(slingshot.from);
    take(slingshot.to);
    take(slingshot.back);
  }
  for (const rail of machine.rails) {
    rail.points.forEach(take);
  }
  for (const gate of machine.gates) {
    take(gate.from);
    take(gate.to);
  }
  take(machine.plunger.rest);
  return { min: [minX, minY], max: [maxX, maxY] };
}

/**
 * The playfield's slab: the drawing's box with `FLOOR_MARGIN` all round. The
 * physics lays its floor and its glass over this box, the scene lays the
 * slab here, and the theme's art is printed to the same box, so the three agree
 * on where the playfield ends.
 */
export function slab(machine: Machine): { min: Point; max: Point } {
  const box = bounds(machine);
  return {
    min: [box.min[0] - FLOOR_MARGIN, box.min[1] - FLOOR_MARGIN],
    max: [box.max[0] + FLOOR_MARGIN, box.max[1] + FLOOR_MARGIN],
  };
}
