import { describe, expect, it } from "vitest";
import type { Pickup } from "../game/Pickups.ts";
import { sizeOf } from "./PickupsView.ts";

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
