import { describe, expect, it } from "vitest";
import { demoMachine } from "../test/demo.ts";
import { flipperTip } from "../machine/geometry.ts";
import { climb, descent, summitMachine } from "../machine/summit.ts";
import type { Machine } from "../machine/types.ts";
import {
  cellAt,
  CLEARANCE_CAP,
  covers,
  createField,
  FIELD_STEP,
  nearestPart,
  reaches,
} from "./field.ts";

describe("the field of the demo machine", () => {
  const machine = demoMachine;
  const field = createField(machine);
  /** The most a cell's middle can be off the point asked about. */
  const slack = FIELD_STEP * Math.SQRT1_2;

  it("measures a cell's clearance to the nearest part", () => {
    const post = machine.posts[0];
    const p = [post.at[0], post.at[1] - post.radius - 2] as const;
    expect(field.clearance[cellAt(field, p)]).toBeCloseTo(2, 0);
    expect(Math.abs(field.clearance[cellAt(field, p)] - 2)).toBeLessThanOrEqual(slack);
    expect(field.clearance[cellAt(field, machine.bumpers[0].at)]).toBeLessThan(0);
  });

  it("holds the cap in a cell further than that from every part", () => {
    const open = [0, 45] as const;
    expect(nearestPart(field.parts, open).distance).toBeGreaterThan(CLEARANCE_CAP);
    expect(field.clearance[cellAt(field, open)]).toBe(CLEARANCE_CAP);
  });

  it("reaches the lane, the arc, the inlanes and the flippers", () => {
    expect(reaches(field, machine.plunger.rest)).toBe(true);
    expect(reaches(field, [2.5, 100])).toBe(true);
    // Between each guide and the slingshot above it, where the gap leaves the
    // ball's middle a strip only a few millimetres wide.
    expect(reaches(field, [-17.7, 18])).toBe(true);
    expect(reaches(field, [17.9, 18.1])).toBe(true);
    expect(reaches(field, [0, 12])).toBe(true);
  });

  it("does not reach inside a part, outside the arc or below the flippers", () => {
    expect(reaches(field, machine.bumpers[0].at)).toBe(false);
    expect(reaches(field, [-25, 104])).toBe(false);
    expect(reaches(field, [0, machine.drain - 2])).toBe(false);
    // The pocket under the right guide opens only onto the drain.
    expect(reaches(field, [22, 12])).toBe(false);
    const lowestTip = Math.min(...machine.flippers.map((f) => flipperTip(f, f.rest)[1]));
    expect(reaches(field, [0, lowestTip - 1])).toBe(false);
  });

  it("covers the field up to the surface of the walls", () => {
    const insideWall = [-machine.width / 2 + 0.6, 50] as const;
    expect(reaches(field, insideWall)).toBe(false);
    expect(covers(field, insideWall)).toBe(true);
    expect(covers(field, [-machine.width / 2 - 1, 50])).toBe(false);
  });

  it("reaches nothing when the plunger's rest is inside a part", () => {
    const boxed: Machine = {
      ...machine,
      posts: [...machine.posts, { at: machine.plunger.rest, radius: 1, score: 0 }],
    };
    expect(createField(boxed).reach.every((cell) => cell === 0)).toBe(true);
  });
});

describe("the field under a table's upper level", () => {
  const field = createField(summitMachine);

  it("reaches under a deck and under a track high enough to pass", () => {
    expect(reaches(field, [2, 80])).toBe(true);
    const [x, y] = descent.points[3];
    expect(reaches(field, [x, y])).toBe(true);
  });

  it("does not reach under the low end of a climb, and counts nothing on a deck", () => {
    const [x, y] = climb.points[1];
    expect(reaches(field, [x, y])).toBe(false);
    const raised = summitMachine.bumpers.findIndex(({ base }) => base);
    expect(raised).toBeGreaterThan(-1);
    expect(field.parts.some(({ kind, index }) => kind === "bumper" && index === raised)).toBe(
      false,
    );
  });
});
