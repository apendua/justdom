import { describe, expect, it } from "vitest";
import { TABLES } from "../machine/tables.ts";
import { crownMachine } from "../machine/crown.ts";
import { swingTop } from "../machine/geometry.ts";
import type { Point } from "../machine/types.ts";
import { cellMiddle, createField, nearestPart, reaches } from "../style/field.ts";
import { seeded } from "../style/print.ts";
import {
  BALL_ROOM,
  KINDS,
  LEAVING,
  OVER_FLIPPERS,
  type PickupKind,
  Pickups,
  TAKEN,
} from "./Pickups.ts";
import type { Phase } from "./Game.ts";

/** The rules in the header of `Pickups.ts`, run on their own. */

const FRAME = 1 / 60;
const LANE: Point = crownMachine.plunger.rest;
const crownField = createField(crownMachine);

function setUp(field = crownField, seed = 1) {
  const wanted: Record<PickupKind, boolean> = { coin: true, drone: true };
  const pickups = new Pickups(field, (kind) => wanted[kind], seeded(seed));
  const run = (
    seconds: number,
    phase: Phase = "live",
    turn = 1,
    ball = LANE,
    each?: () => void,
    dt = FRAME,
  ) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      pickups.frame(dt, phase, turn, ball);
      each?.();
    }
  };
  const out = (kind?: string) =>
    pickups.slots.filter(({ state, target }) => state === "out" && (!kind || target.kind === kind));
  return { pickups, run, out, wanted };
}

describe("coins and drones", () => {
  it("appear in a live game, each kind up to its count, and in no other phase", () => {
    const { run, out } = setUp();
    run(20, "off", 0);
    run(20, "ready", 1);
    run(20, "ready", 2);
    run(20, "over", 3);
    expect(out()).toEqual([]);
    run(KINDS.coin.wait[1] + FRAME);
    expect(out("coin")).toHaveLength(1);
    let coins = 0;
    let drones = 0;
    run(60, "live", 1, LANE, () => {
      coins = Math.max(coins, out("coin").length);
      drones = Math.max(drones, out("drone").length);
    });
    expect(coins).toBe(KINDS.coin.count);
    expect(drones).toBe(KINDS.drone.count);
  });

  for (const [name, machine] of Object.entries(TABLES)) {
    it(`keep clear of the parts, the lane, the flippers and each other on ${name}`, () => {
      const field = createField(machine);
      const { run, out } = setUp(field, 5);
      const seen = new Set<string>();
      // Half a cell each way for the grid, on top of what is asserted.
      const slack = 0.36;
      let frame = 0;
      run(90, "live", 1, LANE, () => {
        // Every sixth is enough, a drone moving under a centimetre and a half
        // between two of them.
        if (frame++ % 6 !== 0) {
          return;
        }
        const now = out();
        for (const { target, home } of now) {
          const { at, radius } = target;
          seen.add(home.join());
          expect(reaches(field, at)).toBe(true);
          expect(nearestPart(field.parts, at).distance).toBeGreaterThan(radius - slack);
          expect(at[1]).toBeGreaterThan(swingTop(machine));
          expect(at[0] + radius).toBeLessThan(machine.plunger.rest[0] - machine.ballRadius);
          for (const { target: other } of now) {
            if (other !== target) {
              const apart = Math.hypot(at[0] - other.at[0], at[1] - other.at[1]);
              expect(apart).toBeGreaterThan(radius + other.radius);
            }
          }
        }
      });
      expect(seen.size).toBeGreaterThan(12);
    });
  }

  it("have no place within reach of the flippers on any table", () => {
    for (const machine of Object.values(TABLES)) {
      const field = createField(machine);
      const { places } = new Pickups(field, () => true);
      for (const cells of Object.values(places)) {
        const lowest = Math.min(...cells.map((cell) => cellMiddle(field, cell)[1]));
        expect(lowest).toBeGreaterThanOrEqual(swingTop(machine) + OVER_FLIPPERS);
      }
    }
  });

  it("never appear beside the ball, nor with a line that comes beside it", () => {
    const ball: Point = [0, 52];
    const appeared = { coin: 0, drone: 0 };
    for (let seed = 1; seed <= 6; seed++) {
      const { run, out } = setUp(crownField, seed);
      run(120, "live", 1, ball, () => {
        for (const { target, home, reach } of out()) {
          appeared[target.kind]++;
          const away = Math.hypot(home[0] - ball[0], home[1] - ball[1]);
          expect(away - reach).toBeGreaterThanOrEqual(BALL_ROOM);
          // Taken at once, so that another comes.
          target.live = false;
        }
      });
    }
    expect(appeared.coin).toBeGreaterThan(100);
    expect(appeared.drone).toBeGreaterThan(40);
  });

  it("fly to and fro if they are drones, and stand still if they are coins", () => {
    const { run, out } = setUp();
    run(KINDS.drone.wait[1] + 1);
    const moved = (kind: string) => {
      const [{ target }] = out(kind);
      const from = [...target.at];
      let furthest = 0;
      run(1.5, "live", 1, LANE, () => {
        furthest = Math.max(furthest, Math.hypot(target.at[0] - from[0], target.at[1] - from[1]));
      });
      return furthest;
    };
    expect(moved("drone")).toBeGreaterThan(1);
    expect(moved("coin")).toBe(0);
  });

  it("play their end once the ball has met them, and make room for another", () => {
    const { run, out, pickups } = setUp();
    run(KINDS.coin.wait[1] + FRAME);
    const [coin] = out("coin");
    coin.target.live = false;
    run(FRAME);
    expect(coin.state).toBe("taken");
    pickups.frame(TAKEN, "live", 1, LANE);
    expect(coin.state).toBe("empty");
  });

  it("leave when their stay runs out, which counts only while a ball is live", () => {
    const { run, out } = setUp();
    run(KINDS.coin.wait[1] + FRAME);
    const [coin] = out("coin");
    run(KINDS.coin.stay * 2, "ready", 2);
    expect(coin.state).toBe("out");
    expect(coin.target.live).toBe(true);
    let left = 0;
    run(KINDS.coin.stay, "live", 2, LANE, () => {
      left += coin.state === "leaving" ? 1 : 0;
    });
    expect(left).toBeGreaterThan(0);
  });

  it("are all gone for a new game, and once the last ball is lost", () => {
    for (const [phase, turn] of [
      ["ready", 1],
      ["off", 0],
      ["over", 3],
    ] as const) {
      const { run, out, pickups } = setUp();
      run(14);
      expect(out().length).toBeGreaterThan(2);
      run(FRAME, phase, turn);
      expect(pickups.targets.some(({ live }) => live)).toBe(false);
      run(LEAVING + FRAME, phase, turn);
      expect(pickups.slots.every(({ state }) => state === "empty")).toBe(true);
      // And the next game's first waits as long as any other.
      run(KINDS.coin.wait[0] - FRAME);
      expect(out()).toEqual([]);
    }
  });

  it("leave and stay away while the player has their kind turned off, and no other", () => {
    for (const [kind, other] of [
      ["coin", "drone"],
      ["drone", "coin"],
    ] as const) {
      const { run, out, wanted } = setUp();
      run(14);
      expect(out(kind).length).toBeGreaterThan(0);
      expect(out(other).length).toBeGreaterThan(0);
      wanted[kind] = false;
      // At once, on a paused frame too.
      run(FRAME, "live", 1, LANE, undefined, 0);
      expect(out(kind)).toEqual([]);
      expect(out(other).length).toBeGreaterThan(0);
      run(40, "live", 1, LANE, () => expect(out(kind)).toEqual([]));
      expect(out(other).length).toBeGreaterThan(0);
      wanted[kind] = true;
      run(KINDS[kind].wait[0] - FRAME);
      expect(out(kind)).toEqual([]);
      run(KINDS[kind].wait[1]);
      expect(out(kind).length).toBeGreaterThan(0);
    }
  });

  it("stand still while no time passes", () => {
    const { run, pickups } = setUp();
    run(14);
    const before = JSON.stringify(pickups.slots);
    run(500 * FRAME, "live", 1, LANE, undefined, 0);
    expect(JSON.stringify(pickups.slots)).toBe(before);
  });

  it("do not appear while no time passes, though a place was still being looked for", () => {
    // Draws that all land beside the ball, until the game is paused.
    let draw = 0;
    const pickups = new Pickups(
      crownField,
      () => true,
      () => draw,
    );
    const { places } = pickups;
    const beside = cellMiddle(crownField, places.coin[0]);
    for (let i = 0; i < 60 * 13; i++) {
      pickups.frame(FRAME, "live", 1, beside);
    }
    expect(pickups.slots.every(({ state }) => state === "empty")).toBe(true);
    draw = 0.5;
    pickups.frame(0, "live", 1, beside);
    expect(pickups.slots.every(({ state }) => state === "empty")).toBe(true);
    pickups.frame(FRAME, "live", 1, beside);
    expect(pickups.slots.some(({ state }) => state === "out")).toBe(true);
  });
});
