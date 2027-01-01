import type { StandUp } from "../machine/types.ts";

/**
 * The banks of stand-up targets, by these rules:
 *
 * - **A hit** on a target while the game is live and not tilted lights it. A
 *   hit on one that is lit already scores what the target scores and changes
 *   nothing.
 * - **The last of a bank** to light scores `BANK_BONUS` on top. The whole bank
 *   flashes for `BANK_FLASH` seconds and goes out, and can be lit again. Hits
 *   on it while it flashes light nothing.
 * - **The ball put back by hand**, by the drain or a new game, puts every
 *   target out, as it does the lanes and the letters (`style/lights.ts`).
 * - **A tilt** puts every target out too, and with them a bank's flash, since
 *   a tilted table is dark.
 *
 * `levels` is how brightly each target is lit, from 0 to 1, for the scene and
 * for the lamps that go with them. Nothing is allocated per frame.
 */

export const BANK_BONUS = 1000;
export const BANK_FLASH = 1.2;

/** How many times a second a finished bank flashes. */
const FLASH_RATE = 5;

export class Banks {
  /** Every target's level, in the drawing's order. */
  readonly levels: Float32Array;
  private readonly lit: Uint8Array;
  /** How many seconds each target has left to flash. */
  private readonly flash: Float32Array;

  constructor(private readonly targets: readonly StandUp[]) {
    this.levels = new Float32Array(targets.length);
    this.lit = new Uint8Array(targets.length);
    this.flash = new Float32Array(targets.length);
  }

  /** Light target `index`, and say what that is worth past its own score. */
  hit(index: number): number {
    if (this.lit[index] || this.flash[index] > 0) {
      return 0;
    }
    this.lit[index] = 1;
    const { targets, lit, flash } = this;
    const { bank } = targets[index];
    for (let i = 0; i < targets.length; i++) {
      if (targets[i].bank === bank && !lit[i]) {
        return 0;
      }
    }
    for (let i = 0; i < targets.length; i++) {
      if (targets[i].bank === bank) {
        lit[i] = 0;
        flash[i] = BANK_FLASH;
      }
    }
    return BANK_BONUS;
  }

  /** Put every target out. */
  reset(): void {
    this.lit.fill(0);
    this.flash.fill(0);
  }

  /** Once a frame, after its hits: `dt` seconds have passed. */
  tick(dt: number): void {
    for (let i = 0; i < this.levels.length; i++) {
      const left = (this.flash[i] = Math.max(0, this.flash[i] - dt));
      this.levels[i] = left > 0 ? ((left * FLASH_RATE) % 1 < 0.5 ? 1 : 0.15) : this.lit[i];
    }
  }
}
