import { describe, expect, it } from "vitest";
import { LANE_RAILS_X } from "../machine/crown.ts";
import { kicker } from "../machine/cascade.ts";
import { guides } from "../machine/frame.ts";
import { novaMachine } from "../machine/nova.ts";
import { TABLES } from "../machine/tables.ts";
import { demoMachine, orbit } from "../test/demo.ts";
import { distanceToRun, flipperTip } from "../machine/geometry.ts";
import type { Machine, Point, Rail } from "../machine/types.ts";
import { createField, reaches } from "./field.ts";
import { dress, FIRST_THEME, THEMES } from "./themes.ts";
import { lampColors } from "./print.ts";
import type { Lamp } from "./types.ts";

/** How far `p` is from a rail's rod line. */
function distanceToRail(p: Point, rail: Rail): number {
  let least = Infinity;
  for (let i = 1; i < rail.points.length; i++) {
    least = Math.min(least, distanceToRun(p, rail.points[i - 1], rail.points[i]));
  }
  return least;
}

/** A machine in the first theme, for what is the same in all of them. */
const dressed = (machine: Machine) => dress(machine, THEMES[FIRST_THEME]);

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

describe("a theme on the demo machine", () => {
  const machine = demoMachine;
  const { lamps } = dressed(machine);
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
    const { art } = dressed(machine);
    expect(art.match(/fill-rule="evenodd"/g)).toHaveLength(lamps.length);
    expect(art.match(/>[COMET]<\/text>/g)).toHaveLength(5);
    expect(dressed(machine).art).toBe(art);
  });
});

describe("a theme on an edited machine", () => {
  it("puts a numbered rollover between each pair of short rails", () => {
    const { lamps } = dressed(withTopLanes(demoMachine));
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
    const { lamps } = dressed(moved);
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
    const { lamps } = dressed(crowded);
    expect(lamps.some((lamp) => lamp.kind === "letter")).toBe(false);
  });
});

describe("a theme on the tables", () => {
  it("puts a rollover in each of Crown's top lanes, numbered from the left", () => {
    const lanes = dressed(TABLES.crown).lamps.filter((lamp) => lamp.kind === "lane");
    expect(lanes).toHaveLength(LANE_RAILS_X.length - 1);
    lanes.forEach((lamp, i) => {
      expect(lamp.kind === "lane" && lamp.index).toBe(i);
      expect(lamp.at[0]).toBeCloseTo((LANE_RAILS_X[i] + LANE_RAILS_X[i + 1]) / 2, 0);
    });
  });

  it("keeps the face of Cascade's kicker clear of lamps", () => {
    for (const lamp of dressed(TABLES.cascade).lamps) {
      if (lamp.kind !== "hit") {
        const off = distanceToRun(lamp.at, kicker.from, kicker.to);
        expect(off, `${lamp.shape} at ${lamp.at}`).toBeGreaterThan(lamp.size);
      }
    }
  });
});

describe.each(Object.values(TABLES))("the $name table", (machine) => {
  it.each(Object.values(THEMES))("is dressed whole in $name", (theme) => {
    const { lamps, art } = dress(machine, theme);
    const letters = lamps.flatMap((lamp) => (lamp.kind === "letter" ? [lamp.glyph] : []));
    expect(letters.join("")).toBe(theme.word);
    expect(art).not.toContain("NaN");
    expect(art).not.toContain("undefined");
    const print = new DOMParser().parseFromString(art, "image/svg+xml");
    expect(print.querySelector("parsererror")).toBeNull();
    // The word beside the drain and the letter on each lamp, in type or in
    // outlines, and the machine's numbers in type.
    const outlined = [...print.querySelectorAll("g.lettering")].map((word) => word.children.length);
    const typed = [...print.querySelectorAll("text")].map((text) => text.textContent?.length);
    const words = "font" in theme.letters ? typed : outlined;
    expect(words.filter((length) => length === theme.word.length)).toHaveLength(1);
    expect(words.filter((length) => length === 1)).toHaveLength(theme.word.length);
  });

  it("has the mill's sails turning in Tulip, left out of the print", () => {
    const { turning, art } = dress(machine, THEMES.tulip);
    if (!turning) {
      throw new Error("Tulip has nothing turning");
    }
    expect(art).not.toContain(turning.path);
    const points = [...turning.path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)];
    const reaches = points.map(([, x, y]) => Math.hypot(Number(x), Number(y)));
    // Out to its reach, less than a millimetre past it at the spar's corners.
    expect(Math.max(...reaches)).toBeCloseTo(turning.reach, 1);
    expect(Math.abs(turning.at[0]) + turning.reach).toBeLessThan(machine.width / 2);
  });

  it("has its lamps in the same places in every theme", () => {
    const places = Object.values(THEMES).map((theme) =>
      dress(machine, theme).lamps.map(({ at, shape }) => `${shape} ${at}`),
    );
    for (const other of places) {
      expect(other).toEqual(places[0]);
    }
  });
});

describe("the shade", () => {
  it("leaves the field under a flipper's swing unshaded", () => {
    const { art } = dressed(demoMachine);
    const print = new DOMParser().parseFromString(art, "image/svg+xml");
    const rects = [...print.querySelectorAll("g[filter] rect")].map((rect) =>
      ["x", "y", "width", "height"].map((name) => Number(rect.getAttribute(name))),
    );
    expect(rects.length).toBeGreaterThan(0);
    const shaded = ([px, py]: Point) =>
      rects.some(([x, y, w, h]) => px > x && px < x + w && -py > y && -py < y + h);
    for (const flipper of demoMachine.flippers) {
      for (const angle of [flipper.rest, (flipper.rest + flipper.raised) / 2, flipper.raised]) {
        const tip = flipperTip(flipper, angle);
        const middle: Point = [(flipper.pivot[0] + tip[0]) / 2, (flipper.pivot[1] + tip[1]) / 2];
        expect(shaded(middle), `at ${angle}`).toBe(false);
      }
    }
    // Under the guides it is, since the ball never gets there.
    expect(shaded([-20, 8])).toBe(true);
  });
});

describe("a theme with pictures", () => {
  it("prints and lights each bumper's halo in the colours of its face", () => {
    const { lamps, art } = dress(novaMachine, THEMES.orbit);
    const { caps } = THEMES.orbit.faces!;
    const halos = lamps.filter((lamp) => lamp.kind === "hit");
    expect(halos.map((lamp) => lampColors(THEMES.orbit, lamp))).toEqual([...caps]);
    for (const { unlit } of caps) {
      expect(art).toContain(`fill="${unlit}"`);
    }
    const arrow = lamps.find((lamp) => lamp.shape === "arrow" && lamp.color === "cyan")!;
    expect(lampColors(THEMES.orbit, arrow).lit).toBe(THEMES.orbit.lit.cyan);
  });
});

describe("a theme on a machine with lamps of its own", () => {
  it("leaves only the bumpers' halos and the letters to the rules", () => {
    const { lamps } = dressed(novaMachine);
    const byRule = lamps.filter((lamp) => lamp.kind === "hit" || lamp.kind === "letter");
    const own = lamps.filter((lamp) => !byRule.includes(lamp));
    expect(own).toEqual(novaMachine.inserts.map(({ lights, ...look }) => ({ ...look, ...lights })));
    expect(byRule.flatMap((lamp) => (lamp.kind === "hit" ? [lamp.part] : []))).toEqual(
      novaMachine.bumpers.map(() => "bumper"),
    );
    expect(byRule).toHaveLength(novaMachine.bumpers.length + THEMES[FIRST_THEME].word.length);
  });
});
