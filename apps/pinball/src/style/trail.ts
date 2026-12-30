import type { Point } from "../machine/types.ts";
import type { Tail } from "./types.ts";

/**
 * The ball's tail: where the ball has been over its last few frames, as a
 * ribbon that tapers from the ball's width at the head to nothing at the
 * end, apart from the scene.
 *
 * Once a frame, `frame` takes where the ball is and how long the frame was,
 * and rewrites `ribbon` and `shade` in place:
 *
 * - The ribbon has two points for each of the last `tail.length` places the
 *   ball was, the newest first: one each side of the path, square to it, as
 *   far from it as the tail is wide there.
 * - Each place has a height too, how far over the playfield the bottom of the
 *   ball was, which both its points take.
 * - Each point's shade is how bright the tail is there, from 1 at the head
 *   to 0 at the end, times the tail's strength. A place the ball has not
 *   been yet, after a reset, has a shade of 0.
 * - The strength follows the ball's speed: none at `SLOW` or under, all of
 *   it at `FAST` or over, and in proportion between. So a ball at rest, in
 *   the lane say, has no tail.
 * - `reset` forgets every place and the speed. The app calls it when the
 *   table reports the ball put somewhere by hand (`Table.placements`), so
 *   the tail starts again from where the ball now is, rather than drawing a
 *   streak from where it was.
 * - A frame of no length, as every frame of a paused game is, adds no place,
 *   so the tail stands still with the ball. Only the first after a reset is
 *   taken, to draw what the reset left.
 *
 * Nothing is allocated per frame.
 */

/** Speeds in centimetres a second. */
export const SLOW = 60;
export const FAST = 250;

/** How much of a frame's measured speed the strength takes on. */
const SMOOTHING = 0.4;

export class Trail {
  /** Two points a place, `x` then `y`, the newest place first. */
  readonly ribbon: Float32Array;
  /** One shade a point of the ribbon. */
  readonly shade: Float32Array;
  /** One height a place, the newest first, in centimetres. */
  readonly heights: Float32Array;
  private readonly path: Float32Array;
  private readonly pathHeights: Float32Array;
  private head = 0;
  private count = 0;
  private speed = 0;

  constructor(
    private readonly tail: Tail,
    private readonly ballRadius: number,
  ) {
    this.path = new Float32Array(tail.length * 2);
    this.pathHeights = new Float32Array(tail.length);
    this.heights = new Float32Array(tail.length);
    this.ribbon = new Float32Array(tail.length * 4);
    this.shade = new Float32Array(tail.length * 2);
  }

  /** How strong the tail is, from 0 to 1, by the ball's speed. */
  get strength(): number {
    return Math.min(1, Math.max(0, (this.speed - SLOW) / (FAST - SLOW)));
  }

  /** Forget every place and the speed: the ball did not roll to the next. */
  reset(): void {
    this.count = 0;
    this.speed = 0;
  }

  /** The ball is at `at` with its bottom `height` over the playfield. */
  frame(at: Point, dt: number, height = 0): void {
    const { path, pathHeights, tail } = this;
    const n = tail.length;
    if (this.count > 0) {
      if (dt === 0) {
        return;
      }
      const last = this.head * 2;
      const moved = Math.hypot(
        at[0] - path[last],
        at[1] - path[last + 1],
        height - pathHeights[this.head],
      );
      this.speed += (moved / dt - this.speed) * SMOOTHING;
    }
    this.head = (this.head + 1) % n;
    path[this.head * 2] = at[0];
    path[this.head * 2 + 1] = at[1];
    pathHeights[this.head] = height;
    this.count = Math.min(n, this.count + 1);

    const strength = this.strength;
    const width = tail.width * this.ballRadius;
    for (let k = 0; k < n; k++) {
      const known = Math.min(k, this.count - 1);
      const here = this.index(known);
      const x = path[here];
      const y = path[here + 1];
      this.heights[k] = pathHeights[here / 2];
      // Square to the path, from the places either side of this one.
      const before = this.index(Math.max(0, known - 1));
      const after = this.index(Math.min(this.count - 1, known + 1));
      let dx = path[before] - path[after];
      let dy = path[before + 1] - path[after + 1];
      const length = Math.hypot(dx, dy);
      if (length > 0) {
        dx /= length;
        dy /= length;
      } else {
        dx = 1;
        dy = 0;
      }
      const taper = n > 1 ? 1 - k / (n - 1) : 1;
      const half = width * taper;
      this.ribbon[k * 4] = x - dy * half;
      this.ribbon[k * 4 + 1] = y + dx * half;
      this.ribbon[k * 4 + 2] = x + dy * half;
      this.ribbon[k * 4 + 3] = y - dx * half;
      const shade = k < this.count ? taper * strength : 0;
      this.shade[k * 2] = shade;
      this.shade[k * 2 + 1] = shade;
    }
  }

  /** Where in `path` the `k`th newest place's `x` is. */
  private index(k: number): number {
    return ((this.head - k + this.tail.length) % this.tail.length) * 2;
  }
}
