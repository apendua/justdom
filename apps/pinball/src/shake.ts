import { type Nudge, NUDGES } from "./physics/table.ts";

/**
 * How far the cabinet stands off its place, in centimetres of the drawing: a
 * nudge sends it off the way it pushes at the speed it gives the ball, and it
 * springs back, once and without swinging past. This is for the eye alone.
 * The physics gives the ball its push (`Table.nudge`) and knows nothing of it.
 *
 * It is a critically damped spring, stepped exactly, so that it goes the same
 * way whatever the frame rate. After a push of `v` it is furthest off, by
 * `v * SETTLE / e`, `SETTLE` seconds later: about half a centimetre.
 */
const SETTLE = 0.035;

export class Shake {
  x = 0;
  y = 0;
  private speedX = 0;
  private speedY = 0;

  push(way: Nudge): void {
    this.speedX += NUDGES[way][0];
    this.speedY += NUDGES[way][1];
  }

  tick(dt: number): void {
    const left = Math.exp(-dt / SETTLE);
    const pullX = this.speedX + this.x / SETTLE;
    const pullY = this.speedY + this.y / SETTLE;
    this.x = (this.x + pullX * dt) * left;
    this.y = (this.y + pullY * dt) * left;
    this.speedX = (this.speedX - (pullX * dt) / SETTLE) * left;
    this.speedY = (this.speedY - (pullY * dt) / SETTLE) * left;
  }
}
