import { describe, expect, it } from "vitest";
import { KINDS, type Pickup, TAKEN } from "../game/Pickups.ts";
import { PART_HEIGHT } from "../machine/frame.ts";
import { coinHeight, SHARD_RADIUS, shardHeight, sizeOf } from "./PickupsView.ts";

function slot(time: number, left: number): Pickup {
  return {
    target: { kind: "coin", at: [0, 0], radius: 1, score: 0, kick: 0, live: true },
    state: "out",
    time,
    left,
    home: [0, 0],
    way: [1, 0],
    reach: 0,
  };
}

/** The sizes over a second of frames, by what is left of the stay at each. */
function sizes(left: (elapsed: number) => number): Set<number> {
  const seen = new Set<number>();
  for (let i = 0; i < 60; i++) {
    seen.add(sizeOf(slot(5 + i / 60, left(i / 60))));
  }
  return seen;
}

describe("the size a coin or a drone is drawn at", () => {
  it("is whole until its stay is nearly out, and then blinks", () => {
    expect(sizes((elapsed) => 10 - elapsed)).toEqual(new Set([1]));
    expect(sizes((elapsed) => 2 - elapsed)).toEqual(new Set([0, 1]));
  });

  it("goes on blinking while its stay stands still between two balls", () => {
    for (const left of [0.05, 1, 2.05]) {
      expect(sizes(() => left)).toEqual(new Set([0, 1]));
    }
  });
});

describe("what is seen of one the ball meets", () => {
  it("jumps with a coin's top under the glass", () => {
    for (let taken = 0; taken <= 1; taken += 0.05) {
      const top = coinHeight(taken) + KINDS.coin.radius * (1 - taken);
      expect(top, `${taken} of the way`).toBeLessThanOrEqual(PART_HEIGHT);
    }
    expect(coinHeight(1)).toBeGreaterThan(coinHeight(0) + 1);
  });

  it("throws a drone's pieces no higher than the glass", () => {
    for (let time = 0; time <= TAKEN; time += 0.02) {
      const size = 1 - time / TAKEN;
      const top = shardHeight(30, time, size) + SHARD_RADIUS * size;
      expect(top, `after ${time} s`).toBeLessThanOrEqual(PART_HEIGHT + 1e-9);
    }
  });
});
