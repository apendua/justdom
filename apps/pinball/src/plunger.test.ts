import { describe, expect, it } from "vitest";
import { MIN_LAUNCH } from "./game/Game.ts";
import { PlungerRod } from "./plunger.ts";

const FRAME = 1 / 90;

/** Hold a rod at a full charge until it stands still. */
function pulled(): PlungerRod {
  const rod = new PlungerRod();
  for (let i = 0; i < 90; i++) {
    rod.tick(FRAME, 1, null);
  }
  return rod;
}

/** Where the rod stands on each of the frames after it was let go. */
function after(rod: PlungerRod, launched: number | null, frames = 60): number[] {
  return Array.from({ length: frames }, (_, i) => {
    rod.tick(FRAME, null, i === 0 ? launched : null);
    return rod.at;
  });
}

describe("the plunger's rod", () => {
  it("goes back to the strength the shot would have, and on with the charge", () => {
    const rod = new PlungerRod();
    for (let i = 0; i < 90; i++) {
      rod.tick(FRAME, 0, null);
    }
    expect(rod.at).toBeCloseTo(MIN_LAUNCH);
    expect(pulled().at).toBeCloseTo(1);
  });

  it("snaps home on a shot, swings a little past it, and comes to rest there", () => {
    const places = after(pulled(), 1);
    expect(places.findIndex((at) => at <= 0)).toBeLessThan(3);
    expect(Math.min(...places)).toBeLessThan(-0.05);
    expect(Math.min(...places)).toBeGreaterThan(-0.25);
    expect(places[places.length - 1]).toBeCloseTo(0);
  });

  it("goes home without passing it when the pull ends in no shot", () => {
    const places = after(pulled(), null);
    expect(places[0]).toBeGreaterThan(0.5);
    expect(Math.min(...places)).toBeGreaterThanOrEqual(0);
    expect(places[places.length - 1]).toBeCloseTo(0);
  });

  it("is caught where it is by the next pull", () => {
    const rod = pulled();
    after(rod, null, 3);
    const { at } = rod;
    rod.tick(0, 0, null);
    expect(rod.at).toBe(at);
  });

  it("stands still in a frame with no time, held, shot or let down", () => {
    const rod = pulled();
    rod.tick(FRAME, null, 1);
    const { at } = rod;
    rod.tick(0, null, null);
    expect(rod.at).toBe(at);
    const dropped = pulled();
    dropped.tick(0, null, null);
    expect(dropped.at).toBeCloseTo(1);
  });
});
