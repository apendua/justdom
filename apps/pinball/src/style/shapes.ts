import type { Point } from "../machine/types.ts";
import type { LampShape } from "./types.ts";

/**
 * Every lamp shape as an outline one unit across from its middle to its
 * furthest point, pointing along +x. The printed art draws these and the
 * scene lights meshes cut from the same outlines, so a lamp lights exactly
 * over its print.
 */

/** How many sides a round lamp is drawn with. */
const ROUND_SIDES = 32;

/** A ring's inner edge, as a share of its outer one. */
export const RING_INNER = 0.88;

function round(radius: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < ROUND_SIDES; i++) {
    const a = (i / ROUND_SIDES) * Math.PI * 2;
    points.push([radius * Math.cos(a), radius * Math.sin(a)]);
  }
  return points;
}

/** The outer outline of a lamp shape, anticlockwise. */
export function lampOutline(shape: LampShape): Point[] {
  switch (shape) {
    case "arrow":
      return [
        [1, 0],
        [-0.7, 0.85],
        [-0.25, 0],
        [-0.7, -0.85],
      ];
    case "star": {
      const points: Point[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = i % 2 ? 0.42 : 1;
        points.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      return points;
    }
    case "circle":
    case "letter":
    case "ring":
      return round(1);
  }
}

/** A ring's hole, clockwise; every other shape has none. */
export function lampHole(shape: LampShape): Point[] | null {
  return shape === "ring" ? round(RING_INNER).reverse() : null;
}
