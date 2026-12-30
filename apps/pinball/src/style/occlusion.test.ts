import { describe, expect, it } from "vitest";
import {
  BLADE_HEIGHT,
  bladeOutline,
  DECK_THICKNESS,
  flipperBladePoints,
  RAIL_RADIUS,
  railHeight,
  trackHalfWidth,
  WALL_THICKNESS,
} from "../machine/geometry.ts";
import { DECK_HEIGHT, deck, summitMachine } from "../machine/summit.ts";
import { TABLES } from "../machine/tables.ts";
import type { Machine, Point, Track } from "../machine/types.ts";
import { demoMachine } from "../test/demo.ts";
import {
  ballOcclusion,
  ballSpread,
  bladeOcclusion,
  levelUnder,
  type Occlusion,
  occlusionOf,
  shadeOpacity,
  shadePixels,
} from "./occlusion.ts";
import { DECK_OPACITY } from "./preview.ts";

/** What a map has hidden in the cell over a point. */
function hiddenAt({ min, max, columns, rows, hidden }: Occlusion, [x, y]: Point): number {
  const column = Math.floor(((x - min[0]) / (max[0] - min[0])) * columns);
  const row = Math.floor(((y - min[1]) / (max[1] - min[1])) * rows);
  return hidden[row * columns + column];
}

/** The middle of the cell over a point, where the map is exact. */
function middleAt({ min, max, columns, rows }: Occlusion, [x, y]: Point): Point {
  const dx = (max[0] - min[0]) / columns;
  const dy = (max[1] - min[1]) / rows;
  return [
    min[0] + (Math.floor((x - min[0]) / dx) + 0.5) * dx,
    min[1] + (Math.floor((y - min[1]) / dy) + 0.5) * dy,
  ];
}

/**
 * The share of the light from above that `blocked` stops, by looking along
 * many lines spread as a matt surface takes light in. A line is given by how
 * far it moves across for each centimetre up.
 */
function lookedFor(blocked: (dx: number, dy: number) => boolean): number {
  const [rings, spokes] = [200, 720];
  let stopped = 0;
  for (let i = 0; i < rings; i++) {
    const sine = Math.sqrt((i + 0.5) / rings);
    const across = sine / Math.sqrt(1 - sine * sine);
    for (let k = 0; k < spokes; k++) {
      const angle = ((k + 0.5) / spokes) * 2 * Math.PI;
      stopped += blocked(across * Math.cos(angle), across * Math.sin(angle)) ? 1 : 0;
    }
  }
  return stopped / (rings * spokes);
}

const bare: Machine = {
  ...demoMachine,
  walls: [],
  bumpers: [],
  posts: [],
  slingshots: [],
  rails: [],
};

describe("what a part hides from the playfield", () => {
  it("is nothing on an empty table", () => {
    expect(
      occlusionOf({ ...bare })
        .finish()
        .hidden.every((share) => share === 0),
    ).toBe(true);
  });

  it("is what lines cast at a wall find, beside it and off its end", () => {
    const machine: Machine = { ...bare, walls: [{ from: [0, 40], to: [0, 50] }] };
    const map = occlusionOf(machine).finish();
    for (const at of [
      [1, 45],
      [-2, 41],
      [0.2, 51],
      [2, 52],
    ] as Point[]) {
      const [x, y] = middleAt(map, at);
      const found = lookedFor((dx, dy) => {
        // Where the line is inside the wall's box from above, as heights.
        const span = (p: number, d: number, low: number, high: number) =>
          [(low - p) / d, (high - p) / d].sort((a, b) => a - b);
        const [x0, x1] = span(x, dx, -WALL_THICKNESS / 2, WALL_THICKNESS / 2);
        const [y0, y1] = span(y, dy, 40, 50);
        const enters = Math.max(x0, y0, 0);
        return enters < Math.min(x1, y1) && enters < machine.partHeight;
      });
      expect(found).toBeGreaterThan(0.02);
      // The map eases out with distance, by at most this much so near.
      expect(Math.abs(hiddenAt(map, at) - found)).toBeLessThan(0.02);
    }
  });

  it("is what lines cast at a deck find, less what its tint lets through", () => {
    const machine: Machine = { ...bare, decks: [deck] };
    const map = occlusionOf(machine).finish();
    const height = DECK_HEIGHT - DECK_THICKNESS;
    for (const at of [
      [0, 75],
      [13, 80],
      [16, 75],
    ] as Point[]) {
      const [x, y] = middleAt(map, at);
      const found = lookedFor((dx, dy) => {
        const [px, py] = [x + dx * height, y + dy * height];
        return deck.corners.every(([ax, ay], i) => {
          const [bx, by] = deck.corners[(i + 1) % deck.corners.length];
          // Its corners run clockwise.
          return (bx - ax) * (py - ay) - (by - ay) * (px - ax) <= 0;
        });
      });
      expect(found).toBeGreaterThan(0.1);
      expect(Math.abs(hiddenAt(map, at) - DECK_OPACITY * found)).toBeLessThan(0.02);
    }
  });

  it("is what lines cast at a post find", () => {
    const post = { at: [0, 45] as const, radius: 2, score: 0 };
    const machine: Machine = { ...bare, posts: [post] };
    const map = occlusionOf(machine).finish();
    for (const at of [
      [2.3, 45],
      [0, 48],
    ] as Point[]) {
      const [x, y] = middleAt(map, at);
      const found = lookedFor((dx, dy) => {
        // Where the line first meets the round from above, as a height.
        const a = dx * dx + dy * dy;
        const b = x * dx + (y - 45) * dy;
        const c = x * x + (y - 45) ** 2 - post.radius ** 2;
        const root = b * b - a * c;
        return root > 0 && b < 0 && (-b - Math.sqrt(root)) / a < machine.partHeight;
      });
      expect(found).toBeGreaterThan(0.1);
      expect(Math.abs(hiddenAt(map, at) - found)).toBeLessThan(0.015);
    }
  });

  it("is what lines cast at a rail find, under it and beside it", () => {
    const machine: Machine = {
      ...bare,
      rails: [
        {
          points: [
            [0, 10],
            [0, 80],
          ],
        },
      ],
    };
    const map = occlusionOf(machine).finish();
    for (const at of [
      [0.1, 45],
      [1, 45],
    ] as Point[]) {
      const [x] = middleAt(map, at);
      const found = lookedFor((dx) => Math.abs(x + dx * railHeight(machine)) < RAIL_RADIUS);
      expect(found).toBeGreaterThan(0.05);
      expect(Math.abs(hiddenAt(map, at) - found)).toBeLessThan(0.01);
    }
  });

  it("is half of what a solid strip hides under a track, by the track's height", () => {
    for (const height of [3, 7]) {
      const track: Track = {
        points: [
          [0, 10, height],
          [0, 80, height],
        ],
        score: 0,
      };
      const map = occlusionOf({ ...bare, tracks: [track] }).finish();
      const [x] = middleAt(map, [0.1, 45]);
      const half = trackHalfWidth(bare.ballRadius);
      const solid = lookedFor((dx) => Math.abs(x + dx * height) < half);
      expect(Math.abs(hiddenAt(map, [0.1, 45]) - solid / 2)).toBeLessThan(0.01);
    }
  });

  it("fades to nothing at the reach, with no edge to see", () => {
    const map = occlusionOf({ ...bare, walls: [{ from: [0, 10], to: [0, 80] }] }).finish();
    expect(hiddenAt(map, [7, 45])).toBeGreaterThan(0.01);
    expect(hiddenAt(map, [9.8, 45])).toBeGreaterThan(0);
    expect(hiddenAt(map, [9.8, 45])).toBeLessThan(0.005);
    expect(hiddenAt(map, [11, 45])).toBe(0);
  });

  it("goes round a slingshot whichever way its corners run", () => {
    const [slingshot] = demoMachine.slingshots;
    const { from, to } = slingshot;
    const one = occlusionOf({ ...bare, slingshots: [slingshot] }).finish();
    const other = occlusionOf({
      ...bare,
      slingshots: [{ ...slingshot, from: to, to: from }],
    }).finish();
    expect(hiddenAt(one, [from[0] - 0.8, 25])).toBeGreaterThan(0.2);
    for (let i = 0; i < one.hidden.length; i++) {
      expect(Math.abs(one.hidden[i] - other.hidden[i])).toBeLessThan(1e-5);
    }
  });
});

describe("a table's shade", () => {
  const map = occlusionOf(demoMachine).finish();

  it("is dark by a wall, a post and a bumper, and light in the open", () => {
    const [post] = demoMachine.posts;
    const [bumper] = demoMachine.bumpers;
    expect(hiddenAt(map, [-demoMachine.width / 2 + 0.7, 40])).toBeGreaterThan(0.35);
    expect(hiddenAt(map, [post.at[0] + post.radius + 0.3, post.at[1]])).toBeGreaterThan(0.2);
    expect(hiddenAt(map, [bumper.at[0], bumper.at[1] - bumper.radius - 0.3])).toBeGreaterThan(0.3);
    expect(hiddenAt(map, [0, 42])).toBeLessThan(0.05);
  });

  it("has no lighter rim under a part", () => {
    const { at } = demoMachine.bumpers[0];
    expect(hiddenAt(map, at)).toBeGreaterThanOrEqual(0.5);
    expect(hiddenAt(map, [-demoMachine.width / 2, 40])).toBeGreaterThanOrEqual(0.5);
  });

  it("falls under a raised track and not from the parts on the deck", () => {
    const summit = occlusionOf(summitMachine).finish();
    const without = occlusionOf({ ...summitMachine, tracks: [] }).finish();
    // Under the way down, off the deck.
    expect(hiddenAt(summit, [-10, 48])).toBeGreaterThan(hiddenAt(without, [-10, 48]) + 0.05);
    const plain = occlusionOf({
      ...summitMachine,
      bumpers: summitMachine.bumpers.filter(({ base }) => !base),
      rails: summitMachine.rails.filter(({ base }) => !base),
    }).finish();
    expect(summit.hidden).toEqual(plain.hidden);
  });

  it("is a share between nothing and everything on every table", () => {
    for (const machine of Object.values(TABLES)) {
      const { hidden } = occlusionOf(machine).finish();
      expect(hidden.every((share) => share >= 0 && share < 1)).toBe(true);
    }
  });

  it("is worked out a row a step, so that a frame can stop after any", () => {
    const machine: Machine = { ...bare, rails: demoMachine.rails, posts: demoMachine.posts };
    const bake = occlusionOf(machine);
    const { columns } = bake.map;
    let before = bake.map.hidden.slice();
    while (!bake.done) {
      bake.step();
      const now = bake.map.hidden;
      const first = now.findIndex((share, i) => share !== before[i]);
      if (first >= 0) {
        const last = now.findLastIndex((share, i) => share !== before[i]);
        expect(Math.floor(last / columns)).toBe(Math.floor(first / columns));
        before = now.slice();
      }
    }
    expect(before.some((share) => share > 0.2)).toBe(true);
  });

  it("is worked out once for a machine", () => {
    const machine = { ...demoMachine };
    const bake = occlusionOf(machine);
    bake.step();
    expect(bake.done).toBe(false);
    expect(occlusionOf(machine)).toBe(bake);
    bake.finish();
    const before = bake.map.hidden.slice();
    bake.step();
    expect(bake.map.hidden).toEqual(before);
  });
});

describe("the shade a moving part carries", () => {
  /** The largest share on a map's edge. */
  const rim = ({ columns, rows, hidden }: Occlusion) =>
    Math.max(
      ...hidden.filter((_, i) => {
        const [c, r] = [i % columns, Math.floor(i / columns)];
        return c === 0 || r === 0 || c === columns - 1 || r === rows - 1;
      }),
    );

  it("is dark along a flipper's blade and gone at the map's edge", () => {
    const [flipper] = demoMachine.flippers;
    const map = bladeOcclusion(flipper);
    expect(hiddenAt(map, [flipper.length / 2, 0])).toBeCloseTo(0.5);
    expect(hiddenAt(map, [flipper.length / 2, BLADE_HEIGHT / 2 + 0.5])).toBeGreaterThan(0.1);
    expect(rim(map)).toBe(0);
  });

  it("has the outline of the blade the physics and the mesh have", () => {
    const [flipper] = demoMachine.flippers;
    const outline = bladeOutline(flipper);
    const blade = flipperBladePoints(flipper);
    const points = Array.from({ length: blade.length / 3 }, (_, i): Point => [
      blade[3 * i],
      -blade[3 * i + 2],
    ]);
    for (const [x, y] of outline) {
      expect(points.some(([px, py]) => Math.hypot(px - x, py - y) < 1e-5)).toBe(true);
    }
    // None of the blade is outside it. The outline runs anticlockwise.
    for (const [x, y] of points) {
      outline.forEach(([ax, ay], i) => {
        const [bx, by] = outline[(i + 1) % outline.length];
        expect((bx - ax) * (y - ay) - (by - ay) * (x - ax)).toBeGreaterThan(-1e-5);
      });
    }
  });

  it("is darkest right under the ball and gone at the map's edge", () => {
    const map = ballOcclusion();
    expect(hiddenAt(map, [0.01, 0.01])).toBeGreaterThan(0.95);
    expect(hiddenAt(map, [1, 0])).toBeLessThan(hiddenAt(map, [0.5, 0]));
    expect(rim(map)).toBe(0);
  });

  it("spreads as the ball rises, and not while it rests", () => {
    expect(ballSpread(1.35, 1.35)).toBe(1);
    expect(ballSpread(1.3, 1.35)).toBe(1);
    expect(ballSpread(2.7, 1.35)).toBe(2);
  });

  it("falls on the deck from a ball on it, and on the playfield from one under it", () => {
    expect(levelUnder(summitMachine, [0, 75], DECK_HEIGHT)).toBe(DECK_HEIGHT);
    expect(levelUnder(summitMachine, [0, 75], 0)).toBe(0);
    expect(levelUnder(summitMachine, [18, 64], 6.1)).toBe(0);
    expect(levelUnder(demoMachine, [0, 75], DECK_HEIGHT)).toBe(0);
  });
});

describe("how dark a shade is drawn", () => {
  it("goes from clear to black, and darker for a theme that asks for more", () => {
    expect(shadeOpacity(0, 2)).toBe(0);
    expect(shadeOpacity(1, 2)).toBe(1);
    expect(shadeOpacity(0.5, 2)).toBeCloseTo(0.5);
    expect(shadeOpacity(0.5, 1)).toBeLessThan(shadeOpacity(0.5, 2));
  });

  it("is black pixels as opaque as the shade", () => {
    const map: Occlusion = {
      min: [0, 0],
      max: [2, 1],
      columns: 2,
      rows: 1,
      hidden: new Float32Array([0, 0.5]),
    };
    expect([...shadePixels(map, 2)]).toEqual([0, 0, 0, 0, 0, 0, 0, 128]);
  });
});
