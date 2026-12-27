import { describe, expect, it } from "vitest";
import { fakeTable } from "../test/fakes.ts";
import { forwardActions, type Actions } from "../input/actions.ts";
import { createControls } from "./controls.ts";
import { Game } from "./Game.ts";

/**
 * The rules in `controls.ts`, run through the real `Game` and the app's own
 * wiring, so that a case here is the case the app plays.
 */
function setUp() {
  const table = fakeTable();
  const game = new Game(table, 3);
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

  it("start a game", () => {
    const { game, actions } = setUp();
    game.state.score = 50;
    actions.newGame();
    expect(game.state).toMatchObject({ phase: "ready", score: 0 });
  });
});

describe("the controls forwarded across a change of table", () => {
  it("leave the new table's flipper down when a flipper held on the old one is let go", () => {
    const before = setUp();
    const after = setUp();
    let target: Actions = before.actions;
    const actions = forwardActions(() => target);
    actions.flipper(0, true, "KeyZ");
    expect(before.table.calls).toEqual(["flipper 0 true"]);
    target = after.actions;
    actions.flipper(0, false, "KeyZ");
    // Lowered, as it already is; never raised.
    expect(after.table.calls).toEqual(["flipper 0 false"]);
  });

  it("shoot nothing with a plunger pulled on the old table and let go on the new", () => {
    const before = setUp();
    const after = setUp();
    let target: Actions = before.actions;
    const actions = forwardActions(() => target);
    actions.plunger("pull", "Space");
    target = after.actions;
    actions.plunger("shoot", "Space");
    expect(after.table.calls).toEqual([]);
    expect(after.game.state.phase).toBe("ready");
  });

  it("drop every call while there is no table", () => {
    const actions = forwardActions(() => undefined);
    expect(() => {
      actions.flipper(1, true, "Slash");
      actions.plunger("pull", "Space");
      actions.newGame();
    }).not.toThrow();
  });
});
