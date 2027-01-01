import { strengthAt } from "./game/Game.ts";

/**
 * How far back the plunger's rod stands, as a share of its full travel: 0 at
 * rest with its tip at the ball, 1 pulled all the way, and a little under 0 as
 * it swings past after a shot. This is for the eye alone. The game charges the
 * shot (`Game.pull`) and the physics shoots the ball (`Table.launch`), and
 * neither knows of it.
 *
 * It is in one of three motions:
 *
 * - **Held**, while the game charges a pull. The rod goes to the strength the
 *   shot would have if let go now, so a pull starts with a quick draw to
 *   `MIN_LAUNCH`, by `HOLD_TIME`, and then creeps back with the charge. It
 *   starts from wherever the rod is, a swing not yet over included.
 * - **Shot**, from the frame the table reports a launch. The spring snaps the
 *   rod home, a little past it and back, and the swing dies down. The further
 *   it was pulled, the further past it goes.
 * - **Let down**, when a pull ends with no launch: a hold lost, the menu, a
 *   new game, or a ball gone from the lane. The rod goes home and never past
 *   it, since the ball may be waiting there.
 *
 * The time is the page's, as the charge's is, and the Ball speed setting leaves
 * it alone. A paused game's frames have none, so the rod then stands still in
 * any of the three.
 */

/** How fast the rod follows the hand, in seconds. */
const HOLD_TIME = 0.04;

/** How fast a rod let down goes home, in seconds. */
const LET_DOWN_TIME = 0.06;

/**
 * A shot's swing: how long one swing to and fro takes, and how fast it dies
 * down, in seconds. The rod is home after a quarter of a swing, when the
 * slowest shot has already taken the ball further than the rod goes past.
 */
const SWING_TIME = 0.09;
const SWING_SETTLE = 0.027;

export class PlungerRod {
  /** Where the rod stands. */
  at = 0;
  /** Where it was let go, how long ago, in seconds, and whether that shot. */
  private from = 0;
  private since = 0;
  private shot = false;
  private held = false;

  /**
   * Move the rod on by `dt` seconds. `pull` is the game's charge, or `null`
   * with none, and `launched` the strength of a shot in this frame, or `null`.
   */
  tick(dt: number, pull: number | null, launched: number | null): void {
    if (launched !== null || (this.held && pull === null)) {
      this.from = this.at;
      this.since = 0;
      this.shot = launched !== null;
    }
    this.held = pull !== null;
    if (pull !== null) {
      this.at += (strengthAt(pull) - this.at) * (1 - Math.exp(-dt / HOLD_TIME));
      return;
    }
    this.since += dt;
    this.at = this.shot
      ? this.from *
        Math.exp(-this.since / SWING_SETTLE) *
        Math.cos((2 * Math.PI * this.since) / SWING_TIME)
      : this.from * Math.exp(-this.since / LET_DOWN_TIME);
  }
}
