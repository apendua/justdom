import { describe, expect, it } from "vitest";
import { demoMachine, guides, orbit } from "../machine/demo.ts";
import { cometMachine, kicker, LANE_RAILS_X } from "../machine/comet.ts";
import { distanceToRun } from "../machine/geometry.ts";
import type { Machine, Point, Rail } from "../machine/types.ts";
import { comet } from "./comet.ts";
import { createField, reaches } from "./field.ts";
import type { Lamp } from "./types.ts";

/** How far `p` is from a rail's rod line. */
function distanceToRail(p: Point, rail: Rail): number {
  let least = Infinity;
  for (let i = 1; i < rail.points.length; i++) {
    least = Math.min(least, distanceToRun(p, rail.points[i - 1], rail.points[i]));
  }
  return least;
}

const arrows = (lamps: readonly Lamp[]) => lamps.filter((lamp) => lamp.shape === "arrow");

/** Three short rails across the top of the demo, two lanes between them. */
function withTopLanes(machine: Machine): Machine {
  return {
    ...machine,
    rails: [
      ...machine.rails,
      ...[-4, 2.5, 9].map((x): Rail => ({
        points: [
          [x, 92],
          [x, 86],
        ],
      })),
    ],
  };
}

describe("the comet style on the demo machine", () => {
  const machine = demoMachine;
  const { lamps } = comet(machine);
  const field = createField(machine);

  it("rings every bumper and every post with a halo lit by its hits", () => {
    machine.bumpers.forEach((bumper, index) => {
      const halo = lamps.find(
        (lamp) => lamp.kind === "hit" && lamp.part === "bumper" && lamp.index === index,
      );
      expect(halo?.at).toEqual(bumper.at);
      expect(halo!.size).toBeGreaterThan(bumper.radius);
    });
    machine.posts.forEach((post, index) => {
      const halo = lamps.find(
        (lamp) => lamp.kind === "hit" && lamp.part === "post" && lamp.index === index,
      );
      expect(halo?.at).toEqual(post.at);
      expect(halo!.size).toBeGreaterThan(post.radius);
    });
  });

  it("puts every other lamp where the ball can get to, overlapping none", () => {
    for (const lamp of lamps) {
      if (lamp.kind !== "hit") {
        expect(reaches(field, lamp.at), `${lamp.shape} at ${lamp.at}`).toBe(true);
      }
    }
    for (let i = 0; i < lamps.length; i++) {
      for (let j = i + 1; j < lamps.length; j++) {
        const [a, b] = [lamps[i], lamps[j]];
        const apart = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
        expect(apart, `${a.shape} at ${a.at} and ${b.shape} at ${b.at}`).toBeGreaterThan(
          a.size + b.size,
        );
      }
    }
  });

  it("points arrows down the orbit's channel, outside the rail", () => {
    const inOrbit = arrows(lamps).filter((lamp) => distanceToRail(lamp.at, orbit) < 3);
    expect(inOrbit.length).toBeGreaterThanOrEqual(3);
    for (const lamp of inOrbit) {
      expect(Math.sin((lamp.angle * Math.PI) / 180)).toBeLessThan(0);
      // Outside the rail: further from the arc's middle than the rail is.
      expect(lamp.at[0]).toBeLessThan(-10);
    }
  });

  it("puts one arrow in each inlane, pointing down it to the flipper", () => {
    guides.forEach((guide, side) => {
      const inlane = arrows(lamps).filter((lamp) => distanceToRail(lamp.at, guide) < 3);
      expect(inlane).toHaveLength(1);
      expect(Math.sin((inlane[0].angle * Math.PI) / 180)).toBeLessThan(0);
      // Towards the middle of the table, where the flipper is.
      expect(Math.sign(Math.cos((inlane[0].angle * Math.PI) / 180))).toBe(side === 0 ? 1 : -1);
    });
  });

  it("points three arrows up the plunger lane", () => {
    const lane = arrows(lamps).filter((lamp) => lamp.at[0] === machine.plunger.rest[0]);
    expect(lane).toHaveLength(3);
    for (const lamp of lane) {
      expect(lamp.angle).toBe(90);
      expect(lamp.at[1]).toBeLessThan(machine.plunger.laneTop);
    }
  });

  it("spells COMET in a row on the middle line under the bumpers", () => {
    const letters = lamps.filter((lamp) => lamp.kind === "letter");
    expect(letters.map((lamp) => (lamp.kind === "letter" ? lamp.glyph : "")).join("")).toBe(
      "COMET",
    );
    const y = letters[0].at[1];
    for (const lamp of letters) {
      expect(lamp.at[1]).toBe(y);
    }
    expect(letters.reduce((sum, lamp) => sum + lamp.at[0], 0) / letters.length).toBeCloseTo(0);
    for (const bumper of machine.bumpers) {
      expect(y).toBeLessThan(bumper.at[1] - bumper.radius);
    }
  });

  it("puts the star under the letters and three arrows under it", () => {
    const letterY = lamps.find((lamp) => lamp.kind === "letter")!.at[1];
    const star = lamps.find((lamp) => lamp.shape === "star")!;
    expect(star.at[0]).toBeCloseTo(0);
    expect(star.at[1]).toBeLessThan(letterY);
    const ladder = arrows(lamps).filter((lamp) => lamp.at[0] === 0);
    expect(ladder).toHaveLength(3);
    for (const lamp of ladder) {
      expect(lamp.angle).toBe(90);
      expect(lamp.at[1]).toBeLessThan(star.at[1]);
    }
  });

  it("has no top lanes, since the demo has no short rails", () => {
    expect(lamps.some((lamp) => lamp.kind === "lane")).toBe(false);
  });

  it("prints every lamp unlit, and the same art each time", () => {
    const { art } = comet(machine);
    expect(art.match(/fill-rule="evenodd"/g)).toHaveLength(lamps.length);
    expect(art.match(/>[COMET]<\/text>/g)).toHaveLength(5);
    expect(comet(machine).art).toBe(art);
  });
});

describe("the comet style on an edited machine", () => {
  it("puts a numbered rollover between each pair of short rails", () => {
    const { lamps } = comet(withTopLanes(demoMachine));
    const lanes = lamps.filter((lamp) => lamp.kind === "lane");
    expect(lanes).toHaveLength(2);
    expect(lanes.map((lamp) => (lamp.kind === "lane" ? lamp.index : -1))).toEqual([0, 1]);
    expect(lanes[0].at[0]).toBeCloseTo(-0.75, 0);
    expect(lanes[1].at[0]).toBeCloseTo(5.75, 0);
    for (const lamp of lanes) {
      expect(lamp.at[1]).toBeCloseTo(89, 0);
    }
  });

  it("moves a halo with its bumper and drops the orbit's arrows with the orbit", () => {
    const moved: Machine = {
      ...demoMachine,
      bumpers: demoMachine.bumpers.map((bumper, i) =>
        i === 0 ? { ...bumper, at: [-12, 62] as Point } : bumper,
      ),
      rails: demoMachine.rails.filter((rail) => rail !== orbit),
    };
    const { lamps } = comet(moved);
    const halo = lamps.find((lamp) => lamp.kind === "hit" && lamp.part === "bumper");
    expect(halo?.at).toEqual([-12, 62]);
    expect(arrows(lamps).filter((lamp) => distanceToRail(lamp.at, orbit) < 3)).toHaveLength(0);
  });

  it("leaves out the letters when there is no row for them", () => {
    const crowded: Machine = {
      ...demoMachine,
      posts: [
        ...demoMachine.posts,
        ...[-16, -8, 0, 8, 16].flatMap((x) =>
          [26, 32, 38, 44, 50].map((y) => ({ at: [x, y] as Point, radius: 1, score: 10 })),
        ),
      ],
    };
    const { lamps } = comet(crowded);
    expect(lamps.some((lamp) => lamp.kind === "letter")).toBe(false);
  });
});

describe("the comet style on the Comet table", () => {
  const { lamps } = comet(cometMachine);

  it("puts a rollover in each top lane, numbered from the left", () => {
    const lanes = lamps.filter((lamp) => lamp.kind === "lane");
    expect(lanes).toHaveLength(LANE_RAILS_X.length - 1);
    lanes.forEach((lamp, i) => {
      expect(lamp.kind === "lane" && lamp.index).toBe(i);
      expect(lamp.at[0]).toBeCloseTo((LANE_RAILS_X[i] + LANE_RAILS_X[i + 1]) / 2, 0);
    });
  });

  it("halos the moved bumpers and keeps the kicker's face clear of lamps", () => {
    const halos = lamps.filter((lamp) => lamp.kind === "hit" && lamp.part === "bumper");
    expect(halos.map((lamp) => lamp.at)).toEqual(cometMachine.bumpers.map((b) => b.at));
    for (const lamp of lamps) {
      if (lamp.kind !== "hit") {
        const off = distanceToRun(lamp.at, kicker.from, kicker.to);
        expect(off, `${lamp.shape} at ${lamp.at}`).toBeGreaterThan(lamp.size);
      }
    }
  });
});
