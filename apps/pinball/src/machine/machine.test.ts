import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { demoMachine, orbit } from "../test/demo.ts";
import { kicker } from "./cascade.ts";
import { LANE_RAILS_X, orbits } from "./crown.ts";
import { guides, LANE_INNER } from "./frame.ts";
import {
  arc,
  arcPoints,
  BLADE_HEIGHT,
  bounds,
  bumperShape,
  distanceToRun,
  facesBall,
  flipperBladePoints,
  flipperTip,
  gateLine,
  layAlong,
  MIN_SLINGSHOT_THICKNESS,
  RAIL_RADIUS,
  railRuns,
  slingshotFace,
  WALL_THICKNESS,
  wallPose,
} from "./geometry.ts";
import { TABLES } from "./tables.ts";
import type { Machine, Point, Rail } from "./types.ts";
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
      expect(machine.rails).toContain(guides[side]);
      const end = guides[side].points[guides[side].points.length - 1];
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
    expect(machine.glassHeight).toBeLessThan(overRail);
  });

  it("hangs every flap from a wall, or across the lane", () => {
    for (const { from, to } of machine.gates) {
      const off = ([x, y]: Point) =>
        Math.min(...machine.walls.map((wall) => distanceToRun([x, y], wall.from, wall.to)));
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
