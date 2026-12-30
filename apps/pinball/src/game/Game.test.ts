import { Effect } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { fakeTable } from "../test/fakes.ts";
import {
  FULL_PULL,
  Game,
  MIN_LAUNCH,
  NUDGE_SWAY,
  SHOT_SPREAD,
  SWAY_SETTLE,
  SWAY_WARNING,
} from "./Game.ts";

describe("a game", () => {
  it("opens off, with a ball in the lane and nothing to score", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    expect(game.state.phase).toBe("off");
    game.hit(100);
    expect(game.state.score).toBe(0);
  });

  it("starts ready with the machine's balls and a clean score", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.state.score = 500;
    game.start();
    expect(game.state).toMatchObject({ phase: "ready", score: 0, ball: 1, ballsLeft: 2 });
    expect(table.calls).toEqual(["place"]);
  });

  it("charges the plunger while it is held and shoots on release", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    expect(game.state.pulling).toBe(true);
    game.tick(FULL_PULL / 2);
    expect(game.state.pull).toBeCloseTo(0.5);
    game.tick(FULL_PULL);
    expect(game.state.pull).toBe(1);
    game.release();
    expect(table.calls).toEqual(["place", "launch 1.00"]);
    expect(game.state).toMatchObject({ phase: "live", pulling: false, pull: 0 });
  });

  it("shoots a tap at the weakest strength", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.release();
    expect(table.calls.at(-1)).toBe(`launch ${MIN_LAUNCH.toFixed(2)}`);
  });

  it("takes a random share off a shot, up to the spread", () => {
    for (const drawn of [0.5, 1]) {
      const table = fakeTable();
      const game = new Game(table, 3, () => drawn);
      game.start();
      game.pull();
      game.tick(FULL_PULL);
      game.release();
      expect(table.calls.at(-1)).toBe(`launch ${(1 - SHOT_SPREAD * drawn).toFixed(2)}`);
    }
  });

  it("only pulls while the ball is in the lane", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    table.setInLane(false);
    game.pull();
    expect(game.state.pulling).toBe(false);
    game.release();
    expect(table.calls).toEqual(["place"]);
  });

  it("shoots nothing when the ball has left the lane by the release", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    table.setInLane(false);
    game.release();
    expect(table.calls).toEqual(["place"]);
    expect(game.state).toMatchObject({ phase: "ready", pulling: false, pull: 0 });
  });

  it("lets a ball that rolled back be shot again without spending it", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.release();
    table.setInLane(true);
    game.pull();
    game.release();
    expect(game.state).toMatchObject({ phase: "live", ball: 1, ballsLeft: 2 });
  });

  it("scores hits only while a ball is live", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.hit(100);
    expect(game.state.score).toBe(0);
    game.pull();
    game.release();
    game.hit(100);
    game.hit(10);
    expect(game.state.score).toBe(110);
  });

  it("spends a ball on the drain and readies the next", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.release();
    game.drained();
    expect(game.state).toMatchObject({ phase: "ready", ball: 2, ballsLeft: 1 });
    expect(table.calls.at(-1)).toBe("place");
  });

  it("ends on the last ball's drain and keeps the score", () => {
    const table = fakeTable();
    const game = new Game(table, 1);
    game.start();
    game.pull();
    game.release();
    game.hit(100);
    game.drained();
    expect(game.state).toMatchObject({ phase: "over", score: 100, ballsLeft: 0 });
    game.hit(100);
    expect(game.state.score).toBe(100);
    expect(table.calls.at(-1)).toBe("place");
  });

  it("puts a ball lost outside a game back in the lane and stays where it was", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.pull();
    game.release();
    game.drained();
    expect(game.state.phase).toBe("off");
    expect(table.calls).toEqual([`launch ${MIN_LAUNCH.toFixed(2)}`, "place"]);
  });

  it("drops a charge without a shot", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.tick(FULL_PULL);
    game.cancelPull();
    expect(game.state).toMatchObject({ phase: "ready", pulling: false, pull: 0 });
    game.release();
    expect(table.calls).toEqual(["place"]);
  });

  it("lets go of a pull the drain interrupts", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.drained();
    expect(game.state.pulling).toBe(false);
    game.release();
    expect(table.calls).toEqual(["place", "place"]);
  });

  it("ends a game from any phase, with the ball back in the lane", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    game.pull();
    game.release();
    game.hit(100);
    game.end();
    expect(game.state).toMatchObject({ phase: "off", score: 0, ball: 0, ballsLeft: 0 });
    expect(table.calls.at(-1)).toBe("place");
  });

  it("spends a ball in one update, so that nothing reads half of it", () => {
    const game = new Game(fakeTable(), 3);
    game.start();
    game.pull();
    game.release();
    const seen: string[] = [];
    const effect = new Effect(() => {
      const { phase, ball, ballsLeft } = game.state;
      seen.push(`${phase} ${ball} ${ballsLeft}`);
    });
    game.drained();
    effect.dispose();
    expect(seen).toEqual(["live 1 2", "ready 2 1"]);
  });

  /** A game with its first ball in play. */
  const live = (balls = 3) => {
    const table = fakeTable();
    const game = new Game(table, balls, () => 0);
    game.start();
    game.pull();
    game.release();
    table.calls.length = 0;
    return { table, game };
  };

  it("lets one nudge go by, warns on a second soon after, and tilts on a third", () => {
    const { table, game } = live();
    game.nudge("left");
    expect(game.state).toMatchObject({ warned: false, tilted: false });
    game.nudge("up");
    expect(game.state).toMatchObject({ warned: true, tilted: false });
    game.nudge("right");
    expect(game.state).toMatchObject({ warned: false, tilted: true });
    // The tilted table is not nudged any more.
    game.nudge("right");
    expect(table.calls).toEqual(["nudge left", "nudge up", "nudge right"]);
  });

  it("takes back the warning as the sway dies down, and forgives nudges far apart", () => {
    const { game } = live();
    game.nudge("left");
    game.nudge("left");
    game.tick((2 * NUDGE_SWAY - SWAY_WARNING) / SWAY_SETTLE + 0.01);
    expect(game.state.warned).toBe(false);
    for (let i = 0; i < 10; i++) {
      game.tick(NUDGE_SWAY / SWAY_SETTLE);
      game.nudge("left");
      expect(game.state.tilted).toBe(false);
    }
  });

  it("scores nothing on a tilted table, spends the ball on the drain, and steadies", () => {
    const { game } = live();
    game.hit(100);
    for (let i = 0; i < 3; i++) {
      game.nudge("up");
    }
    game.hit(100);
    expect(game.state.score).toBe(100);
    game.drained();
    expect(game.state).toMatchObject({ phase: "ready", ball: 2, score: 100, tilted: false });
    game.pull();
    game.release();
    game.nudge("up");
    expect(game.state).toMatchObject({ warned: false, tilted: false });
    game.hit(100);
    expect(game.state.score).toBe(200);
  });

  it("still shoots a tilted ball that rolled back into the lane", () => {
    const { table, game } = live();
    for (let i = 0; i < 3; i++) {
      game.nudge("up");
    }
    table.setInLane(true);
    game.pull();
    game.release();
    expect(table.calls.at(-1)).toMatch(/^launch/);
    expect(game.state.tilted).toBe(true);
  });

  it("nudges nothing while the ball waits for the plunger", () => {
    const table = fakeTable();
    const game = new Game(table, 3, () => 0);
    game.start();
    for (let i = 0; i < 5; i++) {
      game.nudge("up");
    }
    expect(table.calls).toEqual(["place"]);
    expect(game.state).toMatchObject({ warned: false, tilted: false });
  });

  for (const [how, again] of [
    ["a new game", (game: Game) => game.start()],
    ["the game given up", (game: Game) => game.end()],
  ] as const) {
    it(`steadies a tilted table on ${how}`, () => {
      const { game } = live();
      for (let i = 0; i < 3; i++) {
        game.nudge("up");
      }
      again(game);
      expect(game.state.tilted).toBe(false);
    });
  }
});
