import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { demoMachine, orbit } from "../test/demo.ts";
import { kicker } from "./cascade.ts";
import { LANE_RAILS_X, orbits } from "./crown.ts";
import { guides, LANE_INNER } from "./frame.ts";
import {
  alongLine,
  arc,
  arcPoints,
  BLADE_HEIGHT,
  bounds,
  bumperShape,
  DECK_THICKNESS,
  DEGREES,
  distanceToRun,
  facesBall,
  flipperBladePoints,
  flipperTip,
  gateLine,
  layAlong,
  MIN_SLINGSHOT_THICKNESS,
  onPlayfield,
  postHeight,
  RAIL_RADIUS,
  railRuns,
  slingshotFace,
  STAND_UP_THICKNESS,
  TRACK_DEPTH,
  TRACK_HOOP,
  TRACK_ROD,
  trackHalfWidth,
  trackHoops,
  trackLine,
  trackRods,
  WALL_THICKNESS,
  wallPose,
  withinDeck,
} from "./geometry.ts";
import { novaMachine } from "./nova.ts";
import { climb } from "./summit.ts";
import { TABLES } from "./tables.ts";
import type { Deck, Machine, Point, Rail, Wall } from "./types.ts";
import { cellMiddle, createField, reaches } from "../style/field.ts";
import { faceOf } from "../test/faces.ts";

/**
 * How near the run between `a` and `b` comes to the run between `c` and `d`,
 * which it does not cross.
 */
function distanceBetweenRuns(a: Point, b: Point, c: Point, d: Point): number {
  return Math.min(
    distanceToRun(a, c, d),
    distanceToRun(b, c, d),
    distanceToRun(c, a, b),
    distanceToRun(d, a, b),
  );
}

/** Whether an outline goes round `p`, by how often it crosses a line out of it. */
function encloses(corners: readonly Point[], [x, y]: Point): boolean {
  return corners.reduce((inside, [ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length];
    const crosses = ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay);
    return crosses ? !inside : inside;
  }, false);
}

/**
 * The drawing, checked as a drawing: that the parts stand where a ball can
 * use them. Whether a ball gets round is the physics test's claim.
 */
describe.each<Machine>([demoMachine, ...Object.values(TABLES)])("the $name machine", (machine) => {
  const { min, max } = bounds(machine);

  it("keeps everything on the playfield", () => {
    for (const wall of machine.walls) {
      for (const [x, y] of [wall.from, wall.to]) {
        expect(x).toBeGreaterThanOrEqual(min[0]);
        expect(x).toBeLessThanOrEqual(max[0]);
        expect(y).toBeLessThanOrEqual(max[1]);
      }
    }
    for (const { at, radius } of [...machine.bumpers, ...machine.posts]) {
      expect(Math.abs(at[0]) + radius).toBeLessThan(machine.width / 2);
      expect(at[1] + radius).toBeLessThan(machine.length);
      expect(at[1] - radius).toBeGreaterThan(0);
    }
    for (const { from, to, back } of machine.slingshots) {
      for (const [x, y] of [from, to, back]) {
        expect(x).toBeGreaterThan(-machine.width / 2);
        // Up to the lane's divider, which Cascade's kicker stands on.
        expect(x).toBeLessThan(LANE_INNER);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(machine.length);
      }
    }
    // The walls' own box, not `bounds()`, which takes the rails in too. A
    // rail may stand in the plunger lane, beside the playfield, as the right
    // guide's top does, and nowhere the walls do not reach.
    const wallXs = machine.walls.flatMap((wall) => [wall.from[0], wall.to[0]]);
    for (const rail of machine.rails) {
      for (const [x, y] of rail.points) {
        expect(x).toBeGreaterThanOrEqual(Math.min(...wallXs));
        expect(x).toBeLessThanOrEqual(Math.max(...wallXs));
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(machine.length);
      }
    }
    for (const flipper of machine.flippers) {
      for (const angle of [flipper.rest, flipper.raised]) {
        const [x, y] = flipperTip(flipper, angle);
        expect(Math.abs(x)).toBeLessThan(machine.width / 2);
        expect(y).toBeGreaterThan(machine.drain);
      }
    }
  });

  it("leaves a drain between the flipper tips wider than the ball and narrower than two", () => {
    const [left, right] = machine.flippers;
    const gap =
      flipperTip(right, right.rest)[0] -
      flipperTip(left, left.rest)[0] -
      left.tipRadius -
      right.tipRadius;
    expect(gap).toBeGreaterThan(machine.ballRadius * 2);
    expect(gap).toBeLessThan(machine.ballRadius * 8);
  });

  it("mirrors the right flipper on the left one", () => {
    const [left, right] = machine.flippers;
    expect(right.pivot).toEqual([-left.pivot[0], left.pivot[1]]);
    expect(right.length).toBe(left.length);
    expect(right.rest).toBe(180 - left.rest);
    expect(right.raised).toBe(180 - left.raised);
  });

  it("holds the ball in the lane, with room to roll", () => {
    const [restX, restY] = machine.plunger.rest;
    // The walls either side of the plunger's rest, nearest first.
    const uprights = machine.walls
      .filter((wall) => wall.from[0] === wall.to[0])
      .filter((wall) => Math.min(wall.from[1], wall.to[1]) <= restY)
      .filter((wall) => Math.max(wall.from[1], wall.to[1]) >= restY)
      .map((wall) => wall.from[0])
      .sort((a, b) => Math.abs(a - restX) - Math.abs(b - restX));
    const [inner, outer] = uprights;
    expect(Math.abs(outer - inner)).toBeGreaterThan(machine.ballRadius * 2 + 1);
    expect(restX).toBeCloseTo((inner + outer) / 2);
  });

  it("ends the lane where its divider ends, above the plunger and below the far end", () => {
    const { rest, laneTop } = machine.plunger;
    expect(laneTop).toBeGreaterThan(rest[1] + machine.ballRadius * 2);
    expect(laneTop).toBeLessThan(machine.length);
    // The divider is the upright beside the plunger's rest on the playfield's
    // side, and the lane opens onto the playfield where it stops: what
    // `ballInLane()` reads off the plunger has to be what the walls draw.
    const [divider] = machine.walls
      .filter((wall) => wall.from[0] === wall.to[0])
      .filter((wall) => Math.min(wall.from[1], wall.to[1]) <= rest[1])
      .filter((wall) => Math.abs(wall.from[0] - rest[0]) < machine.ballRadius * 2)
      .sort((a, b) => Math.abs(a.from[0]) - Math.abs(b.from[0]));
    expect(Math.max(divider.from[1], divider.to[1])).toBe(laneTop);
  });

  it("faces each slingshot across the table and never down it", () => {
    for (const slingshot of machine.slingshots) {
      const { out } = faceOf(slingshot);
      expect(Math.sign(out[0])).toBe(-Math.sign(slingshot.from[0]));
      expect(out[1]).toBeGreaterThanOrEqual(0);
    }
  });

  it("leaves a ball room between each slingshot and the guide under it", () => {
    for (const { to, back } of machine.slingshots) {
      // The guide is the rail nearest the slingshot's bottom side.
      const gap = Math.min(
        ...machine.rails.flatMap((rail) =>
          rail.points
            .slice(1)
            .map((point, i) => distanceBetweenRuns(back, to, rail.points[i], point)),
        ),
      );
      expect(gap - RAIL_RADIUS).toBeGreaterThan(machine.ballRadius * 2);
    }
  });

  it("ends each guide over its flipper's pivot, clear of the blade's swing", () => {
    for (const [side, flipper] of machine.flippers.entries()) {
      // The guide is the rail that ends nearest the pivot.
      const ends = machine.rails.filter(onPlayfield).map(({ points }) => points[points.length - 1]);
      const off = ([x, y]: Point) => Math.hypot(x - flipper.pivot[0], y - flipper.pivot[1]);
      const end = ends.reduce((a, b) => (off(a) < off(b) ? a : b));
      expect(Math.sign(end[0])).toBe(side === 0 ? -1 : 1);
      // Over the pivot's round, on the side the guide comes from.
      expect(Math.abs(end[0])).toBeGreaterThan(Math.abs(flipper.pivot[0]));
      expect(Math.abs(end[0])).toBeLessThan(Math.abs(flipper.pivot[0]) + flipper.baseRadius);
      expect(end[1]).toBeGreaterThan(flipper.pivot[1]);
      // Clear of the blade at every angle it swings through. The blade
      // narrows from the base's round to the tip's, so its edge at the
      // nearest point is between the two.
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const angle = flipper.rest + ((flipper.raised - flipper.rest) * i) / steps;
        const tip = flipperTip(flipper, angle);
        const dx = tip[0] - flipper.pivot[0];
        const dy = tip[1] - flipper.pivot[1];
        const along =
          ((end[0] - flipper.pivot[0]) * dx + (end[1] - flipper.pivot[1]) * dy) /
          (dx * dx + dy * dy);
        const t = Math.min(1, Math.max(0, along));
        const edge = flipper.baseRadius + (flipper.tipRadius - flipper.baseRadius) * t;
        expect(distanceToRun(end, flipper.pivot, tip) - edge).toBeGreaterThan(RAIL_RADIUS);
      }
    }
  });

  it("keeps the glass too low for a ball to hop a rail", () => {
    // A ball resting on a rail's rod would have its top this high.
    const overRail = machine.ballRadius + RAIL_RADIUS + 2 * machine.ballRadius;
    // Over the playfield, that is the height of its parts, where the glass or
    // the cover is; over a deck it is what is left under the glass.
    expect(machine.partHeight).toBeLessThan(overRail);
    const decks = machine.decks.map(({ height }) => height);
    expect(machine.glassHeight - Math.max(0, ...decks)).toBeLessThan(overRail);
  });

  it("hangs every flap from a wall, or on a deck from a rail there", () => {
    for (const { from, to, base } of machine.gates) {
      const rails = machine.rails.filter((rail) => rail.base === base);
      const runs = base
        ? rails.flatMap(({ points }) => points.slice(1).map((to, i) => ({ from: points[i], to })))
        : machine.walls;
      const off = ([x, y]: Point) =>
        Math.min(...runs.map((run) => distanceToRun([x, y], run.from, run.to)));
      expect(Math.min(off(from), off(to))).toBeLessThan(WALL_THICKNESS);
    }
  });

  it("gives a weak shot somewhere to roll back to", () => {
    // A ball that does not make the top comes back down the lane, so the
    // lane needs a floor under the plunger's rest.
    const [restX, restY] = machine.plunger.rest;
    const floor = machine.walls.find(
      (wall) =>
        wall.from[1] === wall.to[1] &&
        wall.from[1] < restY &&
        Math.min(wall.from[0], wall.to[0]) <= restX &&
        Math.max(wall.from[0], wall.to[0]) >= restX,
    );
    expect(floor).toBeDefined();
  });
});

const RAISED = Object.values(TABLES).filter(({ tracks }) => tracks.length > 0);

describe.each<Machine>(RAISED)("the $name machine's upper level", (machine) => {
  const r = machine.ballRadius;

  it("leaves the ball room under every deck, and over the parts under it", () => {
    for (const { height } of machine.decks) {
      expect(height - DECK_THICKNESS).toBeGreaterThan(machine.partHeight);
      expect(height - DECK_THICKNESS).toBeGreaterThan(2 * r);
    }
  });

  it("stands every raised part on a deck of its height", () => {
    for (const { base, at } of machine.bumpers) {
      const under = machine.decks.filter((deck) => deck.height === base && withinDeck(deck, at));
      expect(under).toHaveLength(base ? 1 : 0);
    }
    const lines = [
      ...machine.rails,
      ...machine.gates.map(({ base, from, to }) => ({ base, points: [from, to] })),
      ...machine.upperFlippers.map((flipper) => ({
        base: flipper.base,
        points: [
          flipper.pivot,
          ...[flipper.rest, flipper.raised].map((a) => flipperTip(flipper, a)),
        ],
      })),
    ];
    for (const { base, points } of lines) {
      for (const point of base ? points : []) {
        expect(
          machine.decks.some((deck) => deck.height === base && withinDeck(deck, point)),
          `at ${point}`,
        ).toBe(true);
      }
    }
  });

  it("leaves a gap between a deck's flipper tips that the ball fits through once", () => {
    if (machine.upperFlippers.length === 0) {
      return;
    }
    const [left, right] = [0, 1].map((side) =>
      machine.upperFlippers.find((flipper) => flipper.side === side)!,
    );
    const gap =
      flipperTip(right, right.rest)[0] -
      flipperTip(left, left.rest)[0] -
      left.tipRadius -
      right.tipRadius;
    expect(gap).toBeGreaterThan(2 * r);
    expect(gap).toBeLessThan(4 * r);
  });

  it("holds the ball in its tracks without a rod or a hoop reaching into it", () => {
    for (const track of machine.tracks) {
      const { points } = trackLine(track);
      const rods = [...trackRods(machine, track), ...trackHoops(machine, track)];
      const radius = (rod: number) => (rod < 4 ? TRACK_ROD : TRACK_HOOP);
      for (const [x, y, h] of points) {
        rods.forEach((rod, i) => {
          for (const [rx, ry, rh] of rod) {
            const off = Math.hypot(rx - x, ry - y, rh - h - r) - radius(i);
            expect(off, `rod ${i} at ${x}, ${y}`).toBeGreaterThan(r - 0.08);
          }
        });
      }
    }
  });

  it("keeps its tracks' rods and hoops under the glass", () => {
    for (const track of machine.tracks) {
      for (const [x, y, h] of trackRods(machine, track).flat()) {
        expect(h + TRACK_ROD, `a rod at ${x}, ${y}`).toBeLessThan(machine.glassHeight);
      }
      for (const [x, y, h] of trackHoops(machine, track).flat()) {
        expect(h + TRACK_HOOP, `a hoop at ${x}, ${y}`).toBeLessThan(machine.glassHeight);
      }
    }
  });

  it("has nowhere along a track for a ball to come to rest", () => {
    const tilt = machine.tilt * DEGREES;
    for (const track of machine.tracks) {
      // How far up against gravity each point of the line is.
      const up = trackLine(track).points.map(([, y, h]) => h * Math.cos(tilt) + y * Math.sin(tilt));
      for (let i = 1; i < up.length - 1; i++) {
        expect(up[i] < up[i - 1] && up[i] <= up[i + 1], `at ${track.points[0]}, ${i}`).toBe(false);
      }
    }
  });

  it("runs its tracks clear over the walls, the bumpers and the posts", () => {
    const half = trackHalfWidth(r);
    for (const track of machine.tracks) {
      for (const [x, y, h] of trackLine(track).points) {
        if (h - TRACK_DEPTH > machine.partHeight) {
          continue;
        }
        for (const wall of machine.walls) {
          const off = distanceToRun([x, y], wall.from, wall.to) - WALL_THICKNESS / 2;
          expect(off, `a wall at ${x}, ${y}`).toBeGreaterThan(half);
        }
        for (const { at, radius, base } of [...machine.bumpers, ...machine.posts]) {
          if (!base) {
            const off = Math.hypot(x - at[0], y - at[1]) - radius;
            expect(off, `a round part at ${x}, ${y}`).toBeGreaterThan(half);
          }
        }
      }
    }
  });

  it("lets no ball on the playfield under a track too low to pass", () => {
    // The mouths at the playfield are closed, since a ball goes into the track
    // there, and the tracks themselves taken away: what is left to keep a ball
    // from under them is the rails beside them.
    const plugs = machine.tracks.flatMap((track) => {
      const { points, ways } = trackLine(track);
      return [0, points.length - 1].flatMap((i): Wall[] => {
        const [x, y, h] = points[i];
        const [wx, wy] = ways[i];
        return h > 0 ? [] : [{ from: [x - wy * 3, y + wx * 3], to: [x + wy * 3, y - wx * 3] }];
      });
    });
    expect(plugs.length).toBeGreaterThan(0);
    const field = createField({ ...machine, tracks: [], walls: [...machine.walls, ...plugs] });
    for (const track of machine.tracks) {
      for (const [x, y, h] of trackLine(track).points) {
        if (h - TRACK_DEPTH < 2 * r) {
          expect(reaches(field, [x, y]), `under ${x}, ${y}`).toBe(false);
        }
      }
    }
  });

  it("ends every track at a level, or higher over one than a ball", () => {
    const levels = [0, ...machine.decks.map(({ height }) => height)];
    for (const { points } of machine.tracks) {
      for (const [x, y, h] of [points[0], points[points.length - 1]]) {
        const clear = h - TRACK_DEPTH > 2 * r;
        expect(clear || levels.includes(h), `at ${x}, ${y}`).toBe(true);
      }
    }
  });
});

describe("the geometry", () => {
  it("measures a wall as the box that covers it", () => {
    const pose = wallPose({ from: [0, 0], to: [3, 4] });
    expect(pose.centre).toEqual([1.5, 2]);
    expect(pose.length).toBe(5);
    expect(pose.angle).toBeCloseTo(Math.atan2(4, 3));
  });

  it("draws an arc as a chain of walls on the circle", () => {
    const walls = arc([1, 2], 10, 0, 180, 4);
    expect(walls).toHaveLength(4);
    expect(walls[0].from[0]).toBeCloseTo(11);
    expect(walls[0].from[1]).toBeCloseTo(2);
    expect(walls[3].to[0]).toBeCloseTo(-9);
    expect(walls[3].to[1]).toBeCloseTo(2);
    for (let i = 1; i < walls.length; i++) {
      expect(walls[i].from).toEqual(walls[i - 1].to);
    }
    for (const wall of walls) {
      expect(Math.hypot(wall.to[0] - 1, wall.to[1] - 2)).toBeCloseTo(10);
    }
  });

  it("ends an arc's points on the circle, at both of its angles", () => {
    const points = arcPoints([1, 2], 10, 90, 180, 3);
    expect(points).toHaveLength(4);
    expect(points[0][0]).toBeCloseTo(1);
    expect(points[0][1]).toBeCloseTo(12);
    expect(points[3][0]).toBeCloseTo(-9);
    expect(points[3][1]).toBeCloseTo(2);
  });

  it("kicks a slingshot away from its back, whichever way its corners run", () => {
    const slingshot = { from: [0, 0], to: [0, 10], back: [-4, 5], kick: 1, score: 1 } as const;
    const face = faceOf(slingshot);
    expect(face.length).toBe(10);
    expect(face.out[0]).toBeCloseTo(1);
    expect(face.out[1]).toBeCloseTo(0);
    const reversed = faceOf({ ...slingshot, from: slingshot.to, to: slingshot.from });
    expect(reversed.out[0]).toBeCloseTo(1);
    expect(reversed.out[1]).toBeCloseTo(0);
  });

  it("gives a slingshot too thin to stand no face", () => {
    const flat = { from: [0, 0], to: [0, 10], back: [0, 5], kick: 1, score: 1 } as const;
    expect(slingshotFace(flat)).toBeNull();
    expect(slingshotFace({ ...flat, to: flat.from, back: [-4, 5] })).toBeNull();
    // Its thickness is its smallest height, the one onto its longest side:
    // here the face, 10 long, with `back` this far off it.
    const thin = (by: number) => ({ ...flat, back: [by, 5] as const });
    expect(slingshotFace(thin(MIN_SLINGSHOT_THICKNESS * 0.9))).toBeNull();
    expect(slingshotFace(thin(MIN_SLINGSHOT_THICKNESS * 1.1))).not.toBeNull();
    // Long and thin is thin, whichever side is longest.
    const needle = { from: [0, 0], to: [0, 1], back: [0.05, 40], kick: 1, score: 1 } as const;
    expect(slingshotFace(needle)).toBeNull();
  });

  it("faces a ball in front of a slingshot's face and no other", () => {
    const face = faceOf({ from: [0, 0], to: [0, 10], back: [-4, 5], kick: 1, score: 1 });
    const reach = 2;
    expect(facesBall(face, [1.5, 5], reach)).toBe(true);
    expect(facesBall(face, [1.5, 0], reach)).toBe(true);
    // Behind it, and past either end of it.
    expect(facesBall(face, [-1.5, 5], reach)).toBe(false);
    expect(facesBall(face, [1.5, -1], reach)).toBe(false);
    expect(facesBall(face, [1.5, 11], reach)).toBe(false);
    // In front of it, but further off it than `reach`.
    expect(facesBall(face, [reach - 0.1, 5], reach)).toBe(true);
    expect(facesBall(face, [reach + 0.1, 5], reach)).toBe(false);
    expect(facesBall(face, [30, 5], reach)).toBe(false);
  });

  it("measures a rail as a run between each point and the next", () => {
    const runs = railRuns({
      points: [
        [0, 0],
        [3, 4],
        [3, 10],
      ],
    });
    expect(runs).toHaveLength(2);
    expect(runs[0].length).toBe(5);
    expect(runs[1].centre).toEqual([3, 7]);
    expect(runs[1].angle).toBeCloseTo(Math.PI / 2);
  });

  it("lays a rail's capsule along its run", () => {
    for (const angle of [0, 0.4, Math.PI / 2, 2.5, -1]) {
      const { x, y, z, w } = layAlong(angle);
      const along = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(x, y, z, w));
      // The drawing's direction at `angle`, in the physics' frame.
      expect(along.x).toBeCloseTo(Math.cos(angle));
      expect(along.y).toBeCloseTo(0);
      expect(along.z).toBeCloseTo(-Math.sin(angle));
    }
  });

  it("takes every slingshot, rail and flap into the drawing's box", () => {
    const machine = {
      ...demoMachine,
      slingshots: [{ from: [-40, 10], to: [-35, 5], back: [-40, 5], kick: 1, score: 1 } as const],
      rails: [{ points: [[0, 120] as const, [45, 30] as const] }],
      gates: [{ from: [0, 0], to: [50, 125], pass: [0, 1] } as const],
    };
    const { min, max } = bounds(machine);
    expect(min[0]).toBe(-40);
    expect(max[0]).toBe(50);
    expect(max[1]).toBe(125);
  });

  it("ends a bumper's skirt inside its cap, in no plane the cap's faces lie in", () => {
    for (const bumper of demoMachine.bumpers) {
      const { skirtHeight, capRadius, capHeight, capCentre } = bumperShape(demoMachine, bumper);
      const capTop = capCentre + capHeight / 2;
      const capBottom = capCentre - capHeight / 2;
      expect(capTop).toBeCloseTo(demoMachine.glassHeight);
      expect(skirtHeight).toBeLessThan(capTop);
      expect(skirtHeight).toBeGreaterThan(capBottom);
      expect(capRadius).toBeGreaterThan(bumper.radius);
    }
  });

  it("raises a bumper's cap clear of a ball against its skirt", () => {
    for (const bumper of demoMachine.bumpers) {
      const { capHeight, capCentre } = bumperShape(demoMachine, bumper);
      expect(capHeight).toBeGreaterThan(0);
      expect(capCentre - capHeight / 2).toBeGreaterThan(2 * demoMachine.ballRadius);
    }
  });

  it("stands the blade on the playfield, pivot at the origin, tip along +x", () => {
    const flipper = demoMachine.flippers[0];
    const points = flipperBladePoints(flipper);
    let maxX = -Infinity;
    let minX = Infinity;
    let maxY = -Infinity;
    let minY = Infinity;
    for (let i = 0; i < points.length; i += 3) {
      minX = Math.min(minX, points[i]);
      maxX = Math.max(maxX, points[i]);
      minY = Math.min(minY, points[i + 1]);
      maxY = Math.max(maxY, points[i + 1]);
    }
    expect(minX).toBeCloseTo(-flipper.baseRadius);
    expect(maxX).toBeCloseTo(flipper.length + flipper.tipRadius);
    expect(minY).toBe(0);
    expect(maxY).toBeCloseTo(BLADE_HEIGHT);
  });
});

describe("a flap's line", () => {
  it("measures the way through on the side the flap passes to, however it is drawn", () => {
    const line = gateLine({ from: [0, 0], to: [0, 10], pass: [3, 1] });
    expect(line.length).toBe(10);
    expect(line.along).toEqual([0, 1]);
    expect(line.through[0]).toBeCloseTo(1);
    expect(line.through[1]).toBeCloseTo(0);
    const reversed = gateLine({ from: [0, 10], to: [0, 0], pass: [3, 1] });
    expect(reversed.through[0]).toBeCloseTo(1);
    const other = gateLine({ from: [0, 0], to: [0, 10], pass: [-1, 0] });
    expect(other.through[0]).toBeCloseTo(-1);
  });
});

describe("a track's line", () => {
  const track = climb;
  const line = trackLine(track);

  it("goes through every point, from the first to the last", () => {
    for (const point of track.points) {
      expect(line.points).toContainEqual(point);
    }
    const at: [number, number, number] = [0, 0, 0];
    const way: [number, number, number] = [0, 0, 0];
    alongLine(line, -5, at, way);
    expect(at).toEqual([...track.points[0]]);
    alongLine(line, line.length + 5, at, way);
    expect(at).toEqual([...track.points[track.points.length - 1]]);
    expect(Math.hypot(...way)).toBeCloseTo(1);
  });

  it("measures how far along it a point is", () => {
    const at: [number, number, number] = [0, 0, 0];
    const way: [number, number, number] = [0, 0, 0];
    const next: [number, number, number] = [0, 0, 0];
    for (let s = 0; s < line.length - 0.1; s += 3.3) {
      alongLine(line, s, at, way);
      alongLine(line, s + 0.1, next, way);
      const moved = Math.hypot(next[0] - at[0], next[1] - at[1], next[2] - at[2]);
      expect(moved, `at ${s}`).toBeCloseTo(0.1, 2);
    }
  });
});

describe("a deck", () => {
  const square: Deck = {
    corners: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    height: 7,
  };

  it("knows what is over or under it, whichever way its corners run", () => {
    for (const corners of [square.corners, [...square.corners].reverse()]) {
      expect(withinDeck({ corners, height: 7 }, [5, 5])).toBe(true);
      expect(withinDeck({ corners, height: 7 }, [11, 5])).toBe(false);
      expect(withinDeck({ corners, height: 7 }, [5, -1])).toBe(false);
    }
  });

  it("stands on the posts under it, which leaves the others as they were", () => {
    const machine = { ...demoMachine, decks: [square] };
    expect(postHeight(machine, { at: [5, 5], radius: 1, score: 0 })).toBe(7 - DECK_THICKNESS);
    expect(postHeight(machine, { at: [15, 5], radius: 1, score: 0 })).toBe(machine.partHeight);
  });
});

describe("the Nova table's own parts", () => {
  const { standUps, walls, inserts, bumpers } = novaMachine;
  const ball = 2 * novaMachine.ballRadius;

  it("stands every target in front of a wall, facing the open playfield", () => {
    const field = createField(novaMachine);
    for (const { from, to } of standUps) {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const out: Point = [(to[1] - from[1]) / length, -(to[0] - from[0]) / length];
      const off = Math.min(...walls.map((wall) => distanceToRun(middle, wall.from, wall.to)));
      expect(off - WALL_THICKNESS / 2 - STAND_UP_THICKNESS / 2).toBeGreaterThanOrEqual(0);
      expect(off).toBeLessThan(1);
      const reach = novaMachine.ballRadius + STAND_UP_THICKNESS / 2 + 0.3;
      expect(reaches(field, [middle[0] + out[0] * reach, middle[1] + out[1] * reach])).toBe(true);
    }
  });

  it("leaves the ball room between any two bumpers", () => {
    bumpers.forEach((a, i) => {
      for (const b of bumpers.slice(i + 1)) {
        const gap = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) - a.radius - b.radius;
        expect(gap).toBeGreaterThan(ball);
      }
    });
  });

  it("has its plastics where the ball never gets to", () => {
    const field = createField(novaMachine);
    for (const corners of novaMachine.plastics) {
      let inside = 0;
      for (let cell = 0; cell < field.cover.length; cell++) {
        const at = cellMiddle(field, cell);
        if (encloses(corners, at)) {
          inside++;
          expect(reaches(field, at), `${at}`).toBe(false);
        }
      }
      expect(inside).toBeGreaterThan(50);
    }
  });

  it("puts every lamp of its own where the ball can get to, overlapping none", () => {
    const field = createField(novaMachine);
    inserts.forEach((a, i) => {
      expect(reaches(field, a.at), `${a.shape} at ${a.at}`).toBe(true);
      for (const b of inserts.slice(i + 1)) {
        const apart = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
        expect(apart, `${a.at} and ${b.at}`).toBeGreaterThan(a.size + b.size);
      }
    });
  });

  it("has a lamp for each target it names, and one in each top lane, from the left", () => {
    const targets = inserts.flatMap(({ lights }) =>
      lights.kind === "target" ? [lights.index] : [],
    );
    expect(new Set(targets).size).toBe(targets.length);
    expect(targets.every((index) => index in standUps)).toBe(true);
    const lanes = inserts.filter(({ lights }) => lights.kind === "lane");
    expect(lanes.map(({ lights }) => lights.kind === "lane" && lights.index)).toEqual([0, 1, 2]);
    expect(lanes.map(({ at }) => at[0])).toEqual(
      lanes.map(({ at }) => at[0]).sort((a, b) => a - b),
    );
  });
});

/** The runs of a rail, as pairs of points. */
const runsOf = ({ points }: Rail) =>
  points.slice(1).map((point, i): [Point, Point] => [points[i], point]);

/**
 * What only one table has, checked as a drawing: its lanes and its orbits wide
 * enough for the ball.
 */
describe("the tables' own parts", () => {
  const ball = 2 * demoMachine.ballRadius;

  it("leaves every orbit wider than the ball", () => {
    for (const rail of [orbit, ...orbits]) {
      for (const point of rail.points) {
        const nearest = Math.min(
          ...demoMachine.walls.map((wall) => distanceToRun(point, wall.from, wall.to)),
        );
        expect(nearest - RAIL_RADIUS - WALL_THICKNESS / 2, `at ${point}`).toBeGreaterThan(ball);
      }
    }
  });

  it("makes Crown's top lanes wider than the ball, with room round their rails", () => {
    for (let i = 1; i < LANE_RAILS_X.length; i++) {
      expect(LANE_RAILS_X[i] - LANE_RAILS_X[i - 1] - 2 * RAIL_RADIUS).toBeGreaterThan(ball);
    }
    const laneRails = TABLES.crown.rails.filter(
      (rail) => !guides.includes(rail) && !orbits.includes(rail),
    );
    expect(laneRails).toHaveLength(LANE_RAILS_X.length);
    for (const [a, b] of laneRails.flatMap(runsOf)) {
      for (const [c, d] of orbits.flatMap(runsOf)) {
        expect(distanceBetweenRuns(a, b, c, d) - 2 * RAIL_RADIUS).toBeGreaterThan(ball);
      }
    }
  });

  it("stands Cascade's kicker on the divider, facing across the table, under a ramp", () => {
    expect(slingshotFace(kicker)?.out[0]).toBeCloseTo(-1);
    // Its back is against the divider's playfield side.
    const divider = TABLES.cascade.walls.filter(
      (wall) => wall.from[0] === LANE_INNER && wall.to[0] === LANE_INNER,
    );
    expect(divider).toHaveLength(1);
    expect(kicker.back[0]).toBeCloseTo(LANE_INNER - WALL_THICKNESS / 2);
    // The side from the back down to the face's top is the ramp: it starts
    // above the face and leans off the divider by under 20 degrees, so a ball
    // running down the divider meets it glancing.
    const top = kicker.from[1] > kicker.to[1] ? kicker.from : kicker.to;
    expect(kicker.back[1]).toBeGreaterThan(top[1]);
    const lean = Math.atan2(kicker.back[0] - top[0], kicker.back[1] - top[1]);
    expect(lean).toBeLessThan(20 * (Math.PI / 180));
  });
});
