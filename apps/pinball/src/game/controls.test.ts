import { describe, expect, it } from "vitest";
import { fakeTable } from "../test/fakes.ts";
import { createControls } from "./controls.ts";
import { Game } from "./Game.ts";

/**
 * The rules in `controls.ts`, run through the real `Game` and the app's own
 * wiring, so that a case here is the case the app plays.
 */
function setUp() {
  const table = fakeTable();
  const game = new Game(table, 3, () => 0);
  game.start();
  table.calls.length = 0;
  return { table, game, actions: createControls(game, table) };
}

describe("the controls", () => {
  it("raise a flipper while any input holds it", () => {
    const { table, actions } = setUp();
    actions.flipper(0, true, "ShiftLeft");
    actions.flipper(0, true, "KeyZ");
    actions.flipper(0, false, "ShiftLeft");
    expect(table.calls).toEqual(["flipper 0 true", "flipper 0 true", "flipper 0 true"]);
    actions.flipper(0, false, "KeyZ");
    expect(table.calls.at(-1)).toBe("flipper 0 false");
  });

  it("shoot on the last of two holders to let go", () => {
    const { game, table, actions } = setUp();
    const left = { grip: "left" };
    const right = { grip: "right" };
    actions.plunger("pull", left);
    actions.plunger("pull", right);
    actions.plunger("shoot", left);
    expect(game.state.pulling).toBe(true);
    expect(table.calls).toEqual([]);
    actions.plunger("shoot", right);
    expect(game.state.pulling).toBe(false);
    expect(table.calls).toHaveLength(1);
    expect(table.calls[0]).toMatch(/^launch/);
  });

  it("let a key pull while a refused grip rests closed, and shoot on the key alone", () => {
    const { game, table, actions } = setUp();
    const grip = { grip: "right" };
    table.setInLane(false);
    actions.plunger("pull", grip);
    expect(game.state.pulling).toBe(false);
    table.setInLane(true);
    actions.plunger("pull", "Space");
    expect(game.state.pulling).toBe(true);
    // The grip never had the plunger, so opening it is nothing.
    actions.plunger("shoot", grip);
    expect(game.state.pulling).toBe(true);
    actions.plunger("shoot", "Space");
    expect(table.calls.at(-1)).toMatch(/^launch/);
  });

  for (const [how, end] of [
    ["a drain", (game: Game) => game.drained()],
    ["a new game", (game: Game) => game.start()],
  ] as const) {
    it(`forget the holders when the game ends a pull itself, on ${how}`, () => {
      const { game, table, actions } = setUp();
      const grip = { grip: "right" };
      // The grip holds the pull when the game ends it, and stays closed.
      actions.plunger("pull", grip);
      expect(game.state.pulling).toBe(true);
      end(game);
      expect(game.state.pulling).toBe(false);
      table.calls.length = 0;
      // The key pulls afresh and shoots on its own: the grip is no holder
      // of this pull, and its opening later is nothing.
      actions.plunger("pull", "Space");
      actions.plunger("shoot", "Space");
      expect(table.calls).toHaveLength(1);
      expect(table.calls[0]).toMatch(/^launch/);
      actions.plunger("shoot", grip);
      expect(table.calls).toHaveLength(1);
    });
  }

  it("drop a lost hold without a shot", () => {
    const { game, table, actions } = setUp();
    actions.plunger("pull", "Space");
    game.tick(1);
    actions.plunger("drop", "Space");
    expect(game.state).toMatchObject({ pulling: false, pull: 0, phase: "ready" });
    expect(table.calls).toEqual([]);
  });

  it("take a shoot or a drop from an input that holds nothing as nothing", () => {
    const { game, table, actions } = setUp();
    actions.plunger("shoot", "Space");
    actions.plunger("drop", { grip: "left" });
    actions.flipper(1, false, "Slash");
    expect(game.state.pulling).toBe(false);
    expect(table.calls).toEqual(["flipper 1 false"]);
  });

  it("let go of everything at once, after which the old holders' releases are nothing", () => {
    const { game, table, actions } = setUp();
    actions.flipper(0, true, "KeyZ");
    actions.plunger("pull", "Space");
    actions.letGo();
    expect(table.calls.slice(-2)).toEqual(["flipper 0 false", "flipper 1 false"]);
    expect(game.state).toMatchObject({ phase: "ready", pulling: false, pull: 0 });
    actions.plunger("shoot", "Space");
    expect(table.calls.at(-1)).toBe("flipper 1 false");
  });

  it("lower the flippers as the table tilts, and until they are pressed on the next ball", () => {
    const { game, table, actions } = setUp();
    actions.plunger("pull", "Space");
    actions.plunger("shoot", "Space");
    actions.flipper(0, true, "KeyZ");
    table.calls.length = 0;
    actions.nudge("left");
    actions.nudge("left");
    expect(table.calls).toEqual(["nudge left", "nudge left"]);
    actions.nudge("left");
    expect(game.state.tilted).toBe(true);
    expect(table.calls.slice(2)).toEqual(["nudge left", "flipper 0 false", "flipper 1 false"]);
    actions.flipper(1, true, "Slash");
    expect(table.calls.at(-1)).toBe("flipper 1 false");
    game.drained();
    // Slash is still down: its release raises nothing, and its next press does.
    actions.flipper(1, false, "Slash");
    expect(table.calls.at(-1)).toBe("flipper 1 false");
    actions.flipper(1, true, "Slash");
    expect(table.calls.at(-1)).toBe("flipper 1 true");
  });
});
