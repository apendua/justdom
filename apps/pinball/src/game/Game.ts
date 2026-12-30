import { batch, store } from "justdom-signal";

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
 *   in `live` and nowhere else.
 * - **The drain** in `live` spends a ball: `ready` for the next one if any are
 *   left, `over` if none. In every other phase it only puts the ball back in
 *   the lane.
 * - **The flippers** are mechanical and are not the game's: they move in
 *   every phase, from the table.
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

export class Game {
  readonly state: GameState;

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

  /** Charge the plunger by `dt` seconds of hold. */
  tick(dt: number): void {
    if (this.state.pulling) {
      this.state.pull = Math.min(1, this.state.pull + dt / FULL_PULL);
    }
  }

  release(): void {
    if (!this.state.pulling) {
      return;
    }
    const pulled = MIN_LAUNCH + (1 - MIN_LAUNCH) * this.state.pull;
    const strength = pulled * (1 - SHOT_SPREAD * this.random());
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
    if (this.state.phase === "live") {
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
      this.cancelPull();
    });
    this.table.placeBall();
  }
}
