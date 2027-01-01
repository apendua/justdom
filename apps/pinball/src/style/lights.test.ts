import { describe, expect, it } from "vitest";
import type { Point } from "../machine/types.ts";
import {
  DIM_FADE,
  HIT_FADE,
  LANE_FLASH,
  LIT_BUMPER,
  Lights,
  type LightsInput,
  PASS_FADE,
  SHOW,
} from "./lights.ts";
import type { Lamp } from "./types.ts";

const BALL = 1.35;
const away: Point = [100, 100];

const base = { size: 1, angle: 0, color: "amber" as const };
const pass: Lamp = { ...base, kind: "pass", shape: "arrow", at: [0, 10] };
const bumperHalo: Lamp = {
  ...base,
  kind: "hit",
  part: "bumper",
  index: 0,
  shape: "ring",
  at: [0, 60],
  size: 5,
};
const postHalo: Lamp = {
  ...base,
  kind: "hit",
  part: "post",
  index: 1,
  shape: "ring",
  at: [10, 30],
};
const lanes: Lamp[] = [-6, 0, 6].map((x, index) => ({
  ...base,
  kind: "lane",
  index,
  shape: "circle",
  at: [x, 90],
}));
const letters: Lamp[] = [..."COMET"].map((glyph, index) => ({
  ...base,
  kind: "letter",
  index,
  glyph,
  shape: "letter",
  at: [-8 + 4 * index, 50],
}));
const lamps: Lamp[] = [pass, bumperHalo, postHalo, ...lanes, ...letters];
const level = (lights: Lights, lamp: Lamp) => lights.levels[lamps.indexOf(lamp)];

/** A frame of a live game with the ball out of the way and nothing reported. */
function input(over: Partial<LightsInput> = {}): LightsInput {
  return {
    dt: 0.05,
    ball: away,
    raised: false,
    live: true,
    tilted: false,
    hits: [],
    placed: false,
    targets: [],
    flippers: [null, null],
    ...over,
  };
}

/** Run `frames` quiet frames of `dt` each. */
function idle(lights: Lights, seconds: number, over: Partial<LightsInput> = {}): void {
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    lights.frame(input(over));
  }
}

describe("the lights", () => {
  it("lights a pass lamp while the ball is over it and fades it after", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: pass.at }));
    expect(level(lights, pass)).toBe(1);
    idle(lights, PASS_FADE / 2);
    expect(level(lights, pass)).toBeCloseTo(0.5, 1);
    idle(lights, PASS_FADE / 2);
    expect(level(lights, pass)).toBe(0);
  });

  it("leaves a pass lamp dark while the ball is elsewhere", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: [pass.at[0] + pass.size + BALL, pass.at[1]] }));
    expect(level(lights, pass)).toBe(0);
  });

  it("lights nothing under a ball that is over the playfield", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: pass.at, raised: true }));
    lights.frame(input({ ball: lanes[0].at, raised: true }));
    expect(level(lights, pass)).toBe(0);
    expect(level(lights, lanes[0])).toBe(0);
    lights.frame(input({ ball: lanes[0].at }));
    expect(level(lights, lanes[0])).toBe(1);
  });

  it("lights a halo on a hit of its own part only, and fades it", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(
      input({
        hits: [
          { kind: "post", index: 0 },
          { kind: "bumper", index: 1 },
        ],
      }),
    );
    expect(level(lights, postHalo)).toBe(0);
    expect(level(lights, bumperHalo)).toBe(0);
    lights.frame(input({ hits: [{ kind: "post", index: 1 }] }));
    expect(level(lights, postHalo)).toBe(1);
    idle(lights, HIT_FADE);
    expect(level(lights, postHalo)).toBe(0);
  });

  it("latches a lane the ball rolls over in a live game, and not otherwise", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: lanes[0].at, live: false }));
    lights.frame(input({ live: true }));
    expect(level(lights, lanes[0])).toBe(0);
    lights.frame(input({ ball: lanes[0].at }));
    idle(lights, 2);
    expect(level(lights, lanes[0])).toBe(1);
  });

  it("flashes and clears the lanes when all are lit, and lights the bumpers", () => {
    const lights = new Lights(lamps, BALL);
    for (const lane of lanes) {
      lights.frame(input({ ball: lane.at }));
    }
    expect(lights.litBumpers).toBe(true);
    idle(lights, LANE_FLASH + 0.1);
    for (const lane of lanes) {
      expect(level(lights, lane)).toBe(0);
    }
    idle(lights, 3);
    expect(level(lights, bumperHalo)).toBeGreaterThanOrEqual(LIT_BUMPER - 0.15);
    lights.frame(input({ placed: true }));
    expect(lights.litBumpers).toBe(false);
  });

  it("moves the latched lanes towards the flipper that goes up", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: lanes[0].at }));
    lights.frame(input({ flippers: [null, "up"] }));
    expect(lanes.map((lane) => level(lights, lane))).toEqual([0, 1, 0]);
    lights.frame(input({ flippers: ["up", null] }));
    lights.frame(input({ flippers: ["up", null] }));
    expect(lanes.map((lane) => level(lights, lane))).toEqual([0, 0, 1]);
    lights.frame(input({ flippers: [null, "down"] }));
    expect(lanes.map((lane) => level(lights, lane))).toEqual([0, 0, 1]);
  });

  it("lights a letter for each bumper hit in a live game", () => {
    const lights = new Lights(lamps, BALL);
    const bump = { kind: "bumper" as const, index: 0 };
    lights.frame(input({ hits: [bump], live: false }));
    expect(lights.litLetters).toBe(0);
    lights.frame(input({ hits: [bump] }));
    lights.frame(input({ hits: [bump] }));
    expect(lights.litLetters).toBe(2);
    expect(level(lights, letters[0])).toBe(1);
    expect(level(lights, letters[1])).toBe(1);
    expect(level(lights, letters[3])).toBe(0);
  });

  it("blinks the next letter to light", () => {
    const lights = new Lights(lamps, BALL);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      lights.frame(input());
      seen.add(Math.round(level(lights, letters[0]) * 100));
    }
    expect([...seen].sort()).toEqual([10, 55]);
  });

  it("plays the show on the last letter and clears the letters after it", () => {
    const lights = new Lights(lamps, BALL);
    const bump = { kind: "bumper" as const, index: 0 };
    for (let i = 0; i < letters.length; i++) {
      lights.frame(input({ hits: [bump] }));
    }
    expect(lights.litLetters).toBe(5);
    lights.frame(input({ hits: [bump] }));
    expect(lights.litLetters).toBe(5);
    let lit = 0;
    for (let t = 0; t < SHOW; t += 0.05) {
      lights.frame(input());
      lit = Math.max(lit, level(lights, pass));
    }
    expect(lit).toBeGreaterThan(0.9);
    idle(lights, 0.1);
    expect(lights.litLetters).toBe(0);
  });

  it("lights every lamp in a slow wave while the game is not live", () => {
    const lights = new Lights(lamps, BALL);
    let lit = 0;
    for (let i = 0; i < 60; i++) {
      lights.frame(input({ live: false }));
      lit = Math.max(lit, level(lights, postHalo));
    }
    expect(lit).toBeGreaterThan(0.6);
  });

  it("puts every lamp out on a tilted table, and lights them again after it", () => {
    const lights = new Lights(lamps, BALL);
    const tilted = { ball: pass.at, live: false, tilted: true };
    lights.frame(input({ ...tilted, hits: [{ kind: "bumper", index: 0 }] }));
    expect(Math.max(...lights.levels)).toBe(0);
    lights.frame(input({ ball: pass.at }));
    expect(level(lights, pass)).toBe(1);
  });

  it("clears the goals when the ball is put back and dims every lamp for a moment", () => {
    const lights = new Lights(lamps, BALL);
    lights.frame(input({ ball: lanes[1].at, hits: [{ kind: "bumper", index: 0 }] }));
    lights.frame(input({ ball: pass.at, placed: true }));
    expect(lights.litLetters).toBe(0);
    expect(level(lights, lanes[1])).toBe(0);
    expect(level(lights, pass)).toBeCloseTo(0.2);
    idle(lights, DIM_FADE, { ball: pass.at });
    expect(level(lights, pass)).toBe(1);
  });

  it("lights a target's lamp as brightly as the bank has the target", () => {
    const lamp = (index: number): Lamp => ({
      ...base,
      kind: "target",
      index,
      shape: "circle",
      at: [index, 70],
    });
    const lights = new Lights([lamp(1), lamp(0)], BALL);
    lights.frame(input({ targets: [0.15, 1] }));
    expect([...lights.levels]).toEqual([1, expect.closeTo(0.15)]);
  });

  it("carries nothing into a new game started mid-ball", () => {
    const lights = new Lights(lamps, BALL);
    const bump = { kind: "bumper" as const, index: 0 };
    for (let i = 0; i < letters.length; i++) {
      lights.frame(input({ hits: [bump] }));
    }
    for (const lane of lanes) {
      lights.frame(input({ ball: lane.at }));
    }
    // New game: the ball is put back in the lane and the game is not live yet.
    lights.frame(input({ placed: true, live: false }));
    expect(lights.litLetters).toBe(0);
    expect(lights.litBumpers).toBe(false);
    lights.frame(input());
    for (const lamp of [...letters.slice(1), ...lanes]) {
      expect(level(lights, lamp)).toBe(0);
    }
  });
});
