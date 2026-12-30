import { describe, expect, it } from "vitest";
import { FAST, SLOW, Trail } from "./trail.ts";
import type { Tail } from "./types.ts";

const tail: Tail = { color: "#ffffff", length: 8, width: 1 };
const RADIUS = 1.35;
const DT = 1 / 90;

/** Roll the ball up the table at `speed` for `frames` frames from `y`. */
function roll(trail: Trail, speed: number, frames: number, y = 0): number {
  for (let i = 0; i < frames; i++) {
    y += speed * DT;
    trail.frame([0, y], DT);
  }
  return y;
}

describe("the ball's tail", () => {
  it("has none while the ball is at rest", () => {
    const trail = new Trail(tail, RADIUS);
    for (let i = 0; i < 20; i++) {
      trail.frame([5, 5], DT);
    }
    expect(trail.strength).toBe(0);
    expect(trail.shade.every((shade) => shade === 0)).toBe(true);
  });

  it("is at full strength on a fast ball, brightest and widest at the head", () => {
    const trail = new Trail(tail, RADIUS);
    const y = roll(trail, FAST * 2, 30);
    expect(trail.strength).toBeCloseTo(1);
    expect(trail.shade[0]).toBeCloseTo(1);
    for (let k = 1; k < tail.length; k++) {
      expect(trail.shade[k * 2]).toBeLessThan(trail.shade[(k - 1) * 2]);
    }
    expect(trail.shade[(tail.length - 1) * 2]).toBe(0);
    // The head's two points stand either side of the ball, a ball's radius off.
    expect([trail.ribbon[0], trail.ribbon[1]]).toEqual([
      expect.closeTo(-RADIUS, 5),
      expect.closeTo(y, 3),
    ]);
    expect([trail.ribbon[2], trail.ribbon[3]]).toEqual([
      expect.closeTo(RADIUS, 5),
      expect.closeTo(y, 3),
    ]);
  });

  it("grows in strength with the speed between slow and fast", () => {
    const trail = new Trail(tail, RADIUS);
    roll(trail, (SLOW + FAST) / 2, 40);
    expect(trail.strength).toBeCloseTo(0.5, 1);
  });

  it("starts again after a reset, drawing nothing from where the ball was", () => {
    const trail = new Trail(tail, RADIUS);
    const y = roll(trail, FAST * 2, 30);
    // Put back 13 cm off, as a drain beside the lane does: near enough to
    // read as a roll if nothing said otherwise.
    trail.reset();
    trail.frame([13, y], DT);
    expect(trail.strength).toBe(0);
    expect(trail.shade.every((shade) => shade === 0)).toBe(true);
    roll(trail, FAST * 4, 2, y);
    // Three places known since the reset; the rest of the ribbon stays dark.
    expect(trail.shade[2 * 2]).toBeGreaterThan(0);
    expect(trail.shade[3 * 2]).toBe(0);
  });

  it("keeps the tail through a long frame of a fast ball", () => {
    const trail = new Trail(tail, RADIUS);
    const y = roll(trail, 300, 30);
    // The longest frame the table steps, 0.1 s, at the plunger's top speed.
    trail.frame([0, y + 30], 0.1);
    expect(trail.strength).toBeGreaterThan(0.9);
    expect(trail.shade[2]).toBeGreaterThan(0);
  });

  it("follows the ball up, each place at the height the ball had there", () => {
    const trail = new Trail(tail, RADIUS);
    for (let i = 0; i <= 10; i++) {
      trail.frame([0, i], DT, i / 2);
    }
    expect([...trail.heights]).toEqual([5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5]);
    trail.reset();
    trail.frame([0, 0], DT);
    expect(trail.heights.every((height) => height === 0)).toBe(true);
  });
});
