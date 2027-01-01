import { batch, store } from "justdom-signal";
import type { Nudge } from "../physics/table.ts";

/**
 * The rules of a game, apart from the physics.
 *
 * A game is in one of four phases, and every input below says what it does in
 * each:
 *
 * - `off`: no game. A ball sits in the lane for the player to shoot about, and
 *   nothing scores.
 * - `ready`: a game is on and the ball waits in the lane for the plunger.
 * - `live`: a ball is in play and scores.
 * - `over`: the balls are spent. The ball sits in the lane as in `off`, and
 *   the score stands until the next game.
 *
 * The inputs:
 *
 * - **New game** starts `ready` from any phase with the score at nought and
 *   the machine's count of balls, and puts the ball in the lane.
 * - **End game** goes to `off` from any phase, with the score at nought and
 *   the ball in the lane.
 * - **The plunger** pulls while the ball is in the lane, in any phase, and
 *   charges while it is held. Releasing it shoots the ball at a strength
 *   between `MIN_LAUNCH` of full and full, growing over `FULL_PULL` seconds of
 *   hold, less a random share of it up to `SHOT_SPREAD`, and makes `ready` into
 *   `live`; the other phases keep their name. A ball that does not make the top
 *   rolls back into the lane and the plunger reaches it again. A ball gone from
 *   the lane by the time the plunger is let go is out of its reach, and the
 *   release shoots nothing. Dropping the plunger, as an input does when its
 *   hold is lost rather than let go, ends the charge and shoots nothing, in
 *   every phase. Which input's hold counts is `controls.ts`'s rule, not the
 *   game's.
 * - **A hit** on a bumper, a post, a slingshot's face, a coin or a drone scores
 *   in `live` and nowhere else, and not on a tilted table.
 * - **A nudge** in `live` shoves the table, and in every other phase is
 *   nothing, so that a ball waiting for the plunger cannot be shaken out of the
 *   lane past it. It sets the table swaying, by `NUDGE_SWAY`, and the sway dies
 *   down by `SWAY_SETTLE` a second. Over `SWAY_WARNING` the player is `warned`.
 *   At 1 the table is `tilted`: until the ball drains, or the game ends or
 *   starts again, nothing scores, a nudge is nothing, and `controls.ts` holds
 *   the flippers down. So the odd nudge is free, and three in a second cost the
 *   ball. The plunger still works on a tilted table, since a ball that rolled
 *   back into the lane could not drain without it.
 * - **The drain** in `live` spends a ball: `ready` for the next one if any are
 *   left, `over` if none. In every other phase it only puts the ball back in
 *   the lane. In every phase the table stops swaying.
 * - **The flippers** are mechanical and are not the game's: they move in
 *   every phase, from the table, unless it is tilted.
 *
 * An input that writes more than one key of the state writes them in one
 * `batch`, so that what reads the state never sees half of a change.
 *
 * What the game does to the table goes through `TableControls`, so these
 * rules are tested against a fake and the table against the real Rapier.
 */

export type Phase = "off" | "ready" | "live" | "over";

export interface TableControls {
  placeBall(): void;
  launch(strength: number): void;
  ballInLane(): boolean;
  nudge(way: Nudge): void;
}

export interface GameState {
  phase: Phase;
  score: number;
  /** Balls still to play, the one in play not counted. */
  ballsLeft: number;
  /** Which ball of the game is in play or waiting, from 1. */
  ball: number;
  /** How far the plunger is pulled, 0 to 1. */
  pull: number;
  pulling: boolean;
  /** The table sways so much that another nudge or two tilts it. */
  warned: boolean;
  /** The table was nudged too much, and this ball is lost. */
  tilted: boolean;
}

/** The weakest shot a tap of the plunger gives, as a share of full. */
export const MIN_LAUNCH = 0.45;

/**
 * How much weaker than its pull a shot can come out, as a share of it. A
 * spring never gives the same shot twice. Without this, every full pull sent
 * the ball down the same path.
 */
export const SHOT_SPREAD = 0.04;

/** How long the plunger takes to charge to full, in seconds. */
export const FULL_PULL = 1.2;

/** What one nudge adds to the table's sway, as a share of what tilts it. */
export const NUDGE_SWAY = 0.4;

/** How much of the sway dies down in a second. */
export const SWAY_SETTLE = 0.2;

/** The sway past which the player is warned: more than one nudge can leave. */
export const SWAY_WARNING = 0.45;

/** The strength a shot has at a charge of `pull`, before the spring's spread. */
export function strengthAt(pull: number): number {
  return MIN_LAUNCH + (1 - MIN_LAUNCH) * pull;
}

export class Game {
  readonly state: GameState;
  /** How much the table sways, from 0 at rest to 1, where it is tilted. */
  private sway = 0;

  constructor(
    private readonly table: TableControls,
    private readonly balls: number,
    private readonly random: () => number = Math.random,
  ) {
    this.state = store<GameState>({
      phase: "off",
      score: 0,
      ballsLeft: 0,
      ball: 0,
      pull: 0,
      pulling: false,
      warned: false,
      tilted: false,
    });
  }

  start(): void {
    this.reset("ready", 1);
  }

  /** Give the game up, whatever phase it is in. */
  end(): void {
    this.reset("off", 0);
  }

  /** The state a game starts from, or none does, on ball number `ball`. */
  private reset(phase: Phase, ball: 0 | 1): void {
    batch(() => {
      this.state.phase = phase;
      this.state.score = 0;
      this.state.ballsLeft = ball === 0 ? 0 : this.balls - 1;
      this.state.ball = ball;
      this.steady();
      this.cancelPull();
    });
    this.table.placeBall();
  }

  pull(): void {
    if (this.state.pulling || !this.table.ballInLane()) {
      return;
    }
    batch(() => {
      this.state.pulling = true;
      this.state.pull = 0;
    });
  }

  nudge(way: Nudge): void {
    if (this.state.phase !== "live" || this.state.tilted) {
      return;
    }
    this.table.nudge(way);
    this.sway += NUDGE_SWAY;
    batch(() => {
      this.state.tilted = this.sway >= 1;
      this.state.warned = this.sway > SWAY_WARNING && !this.state.tilted;
    });
  }

  /** Stop the table swaying, for the next ball or game. */
  private steady(): void {
    this.sway = 0;
    this.state.warned = false;
    this.state.tilted = false;
  }

  /**
   * Charge the plunger by `dt` seconds of hold, and let the sway die down by
   * the same.
   */
  tick(dt: number): void {
    if (this.state.pulling) {
      this.state.pull = Math.min(1, this.state.pull + dt / FULL_PULL);
    }
    this.sway = Math.max(0, this.sway - dt * SWAY_SETTLE);
    if (this.state.warned && this.sway <= SWAY_WARNING) {
      this.state.warned = false;
    }
  }

  release(): void {
    if (!this.state.pulling) {
      return;
    }
    const strength = strengthAt(this.state.pull) * (1 - SHOT_SPREAD * this.random());
    this.cancelPull();
    // The ball may have left while the plunger was held: shot once already
    // and on its way round the table. The plunger reaches the lane and
    // nothing else, so a release with the ball gone shoots nothing.
    if (!this.table.ballInLane()) {
      return;
    }
    this.table.launch(strength);
    if (this.state.phase === "ready") {
      this.state.phase = "live";
    }
  }

  /** Let the charge go without a shot. */
  cancelPull(): void {
    batch(() => {
      this.state.pulling = false;
      this.state.pull = 0;
    });
  }

  hit(score: number): void {
    if (this.state.phase === "live" && !this.state.tilted) {
      this.state.score += score;
    }
  }

  drained(): void {
    batch(() => {
      if (this.state.phase === "live") {
        if (this.state.ballsLeft > 0) {
          this.state.ballsLeft -= 1;
          this.state.ball += 1;
          this.state.phase = "ready";
        } else {
          this.state.phase = "over";
        }
      }
      this.steady();
      this.cancelPull();
    });
    this.table.placeBall();
  }
}
