import type { Point } from "../machine/types.ts";
import type { FlipperMove, Hit } from "../physics/table.ts";
import type { Lamp } from "./types.ts";

/**
 * The rules that light a table's lamps, apart from the scene.
 *
 * Once a frame, `frame` takes what the table and the game report and sets
 * every lamp's level, from 0 (dark) to 1 (fully lit), in `levels`, in the
 * order of the decor's lamps. What sets a level depends on the lamp's kind:
 *
 * - **pass**: 1 while the ball's middle is within the lamp's size and half a
 *   ball's radius of its middle, then falls to 0 over `PASS_FADE` seconds.
 * - **hit**: 1 on the frame the table reports a hit on its part, then falls
 *   to 0 over `HIT_FADE` seconds.
 * - **lane**: latches when the ball's middle comes within the lamp's size and
 *   a ball's radius, while the game is live and the lanes are not flashing.
 *   When every lane is latched, the lanes flash for `LANE_FLASH` seconds and
 *   clear, and the bumpers are lit until the ball is put back.
 * - **letter**: each bumper hit while the game is live lights the next
 *   letter, and the next letter to light blinks. When the last lights, the
 *   show plays for `SHOW` seconds and the letters clear as it ends. Bumper
 *   hits during the show light nothing.
 * - **target**: as bright as its stand-up target (`game/Banks.ts`).
 *
 * A ball over the playfield, on a deck or in a track, lights no pass lamp and
 * latches no lane under it.
 *
 * Across all of them:
 *
 * - **Lit bumpers** keep their halos at `LIT_BUMPER` or brighter, pulsing.
 * - **A flipper going up** moves the latched lanes one lane towards its own
 *   side, the last one round to the other end.
 * - **The show** is a wave up the table that every lamp follows at least.
 * - **Attract**, while the game is not live, is a slower wave every lamp
 *   follows at least. Pass and hit lamps still answer the ball.
 * - **A tilted table** is dark: every lamp is out until the ball is put back.
 * - **The ball put back by hand** clears the latched lanes, the letters,
 *   the lit bumpers and the show, and dims every lamp, which comes back over
 *   `DIM_FADE` seconds. The drain puts the ball back in the lane, and so does
 *   a new game, mid-ball or not, so each starts on a dark table with nothing
 *   carried over. The table reports this (`Table.placements`); the drain
 *   line is not watched on its own, since every drain ends with the ball put
 *   back in the same frame.
 *
 * Nothing is allocated per frame.
 */

export const PASS_FADE = 0.5;
export const HIT_FADE = 0.3;
export const LANE_FLASH = 1;
export const SHOW = 1.6;
export const DIM_FADE = 1.1;
export const LIT_BUMPER = 0.5;

/** How far the ball put back dims every lamp, as a share of its level. */
const DIM_DEPTH = 0.8;

export interface LightsInput {
  /** Seconds since the last frame. */
  dt: number;
  /** Where the ball's middle is, in the drawing. */
  ball: Point;
  /**
   * Whether the ball is over the playfield rather than on it
   * (`Table.ballRaised`). It lights no pass lamp and latches no lane.
   */
  raised: boolean;
  /** Whether the game is live: a ball in play that scores. */
  live: boolean;
  /** Whether the table is tilted, with the ball still on it. */
  tilted: boolean;
  hits: readonly Pick<Hit, "kind" | "index">[];
  /** Whether the ball was put somewhere by hand since the last frame. */
  placed: boolean;
  /** How bright each stand-up target is, in the drawing's order. */
  targets: ArrayLike<number>;
  /** Which way each flipper set off since the last frame. */
  flippers: readonly FlipperMove[];
}

export class Lights {
  /** Every lamp's level, in the order of the lamps. */
  readonly levels: Float32Array;
  /** What a pass or hit lamp's own fade has left of it. */
  private readonly fade: Float32Array;
  private readonly latched: Uint8Array;
  private readonly letterCount: number;
  private letters = 0;
  private laneFlash = 0;
  private show = 0;
  private dim = 0;
  private bumpersLit = false;
  private time = 0;

  constructor(
    private readonly lamps: readonly Lamp[],
    private readonly ballRadius: number,
  ) {
    this.levels = new Float32Array(lamps.length);
    this.fade = new Float32Array(lamps.length);
    this.latched = new Uint8Array(lamps.filter((lamp) => lamp.kind === "lane").length);
    this.letterCount = lamps.filter((lamp) => lamp.kind === "letter").length;
  }

  /**
   * Whether the bumpers are lit, by every lane latched since the ball was
   * last put back.
   */
  get litBumpers(): boolean {
    return this.bumpersLit;
  }

  /** How many letters are lit. */
  get litLetters(): number {
    return this.letters;
  }

  frame({ dt, ball, raised, live, tilted, hits, placed, targets, flippers }: LightsInput): void {
    this.time += dt;
    if (this.show > 0) {
      this.show -= dt;
      if (this.show <= 0) {
        this.letters = 0;
      }
    }
    if (this.laneFlash > 0) {
      this.laneFlash -= dt;
      if (this.laneFlash <= 0) {
        this.latched.fill(0);
      }
    }
    this.dim = Math.max(0, this.dim - dt / DIM_FADE);
    if (placed) {
      this.latched.fill(0);
      this.letters = 0;
      this.laneFlash = 0;
      this.show = 0;
      this.bumpersLit = false;
      this.dim = 1;
    }
    for (let side = 0; side < flippers.length; side++) {
      if (flippers[side] === "up") {
        this.turnLanes(side === 0 ? -1 : 1);
      }
    }

    const { lamps, fade } = this;
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      if (lamp.kind === "pass") {
        fade[i] =
          !raised && this.within(lamp, ball, this.ballRadius / 2)
            ? 1
            : Math.max(0, fade[i] - dt / PASS_FADE);
      } else if (lamp.kind === "hit") {
        fade[i] = Math.max(0, fade[i] - dt / HIT_FADE);
      } else if (
        lamp.kind === "lane" &&
        live &&
        !raised &&
        this.laneFlash <= 0 &&
        !this.latched[lamp.index] &&
        this.within(lamp, ball, this.ballRadius)
      ) {
        this.latched[lamp.index] = 1;
        if (this.latched.every((lit) => lit === 1)) {
          this.laneFlash = LANE_FLASH;
          this.bumpersLit = true;
        }
      }
    }
    for (const hit of hits) {
      for (let i = 0; i < lamps.length; i++) {
        const lamp = lamps[i];
        if (lamp.kind === "hit" && lamp.part === hit.kind && lamp.index === hit.index) {
          fade[i] = 1;
        }
      }
      if (
        hit.kind === "bumper" &&
        live &&
        this.show <= 0 &&
        this.letterCount > 0 &&
        ++this.letters === this.letterCount
      ) {
        this.show = SHOW;
      }
    }

    const shade = tilted ? 0 : 1 - DIM_DEPTH * this.dim;
    const t = this.time;
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      let level = fade[i];
      if (lamp.kind === "lane") {
        level = this.laneFlash > 0 ? ((t * 8) % 2 < 1 ? 1 : 0.15) : this.latched[lamp.index];
      } else if (lamp.kind === "target") {
        level = targets[lamp.index];
      } else if (lamp.kind === "letter") {
        if (lamp.index < this.letters) {
          level = 1;
        } else if (lamp.index === this.letters && live && this.show <= 0) {
          level = t % 1 < 0.5 ? 0.55 : 0.1;
        }
      } else if (lamp.kind === "hit" && lamp.part === "bumper" && this.bumpersLit) {
        level = Math.max(level, LIT_BUMPER + 0.15 * Math.sin(t * 5));
      }
      if (this.show > 0) {
        level = Math.max(level, 0.5 + 0.5 * Math.sin(t * 14 - lamp.at[1] * 0.22));
      }
      if (!live) {
        level = Math.max(
          level,
          0.35 + 0.35 * Math.sin(t * 3 - lamp.at[1] * 0.12 - lamp.at[0] * 0.05),
        );
      }
      this.levels[i] = level * shade;
    }
  }

  private within(lamp: Lamp, ball: Point, margin: number): boolean {
    return Math.hypot(ball[0] - lamp.at[0], ball[1] - lamp.at[1]) < lamp.size + margin;
  }

  /**
   * Move the latched lanes one lane: `-1` towards the left, the first lane
   * round to the last, and `1` towards the right.
   */
  private turnLanes(step: -1 | 1): void {
    const { latched } = this;
    const count = latched.length;
    if (count < 2 || this.laneFlash > 0) {
      return;
    }
    if (step === -1) {
      const first = latched[0];
      latched.copyWithin(0, 1);
      latched[count - 1] = first;
    } else {
      const last = latched[count - 1];
      latched.copyWithin(1, 0, count - 1);
      latched[0] = last;
    }
  }
}
