import { describe, expect, it } from "vitest";
import { fakeTable } from "../test/fakes.ts";
import { createControls } from "./controls.ts";
import { Game } from "./Game.ts";
import { Menu } from "./menu.ts";

/** The menu over the real game and controls, on a fake table. */
function cabinet() {
  const table = fakeTable();
  const game = new Game(table, 1);
  return { table, game, controls: createControls(game, table) };
}

function setUp() {
  const standing = cabinet();
  let placed = 0;
  const menu = new Menu(
    () => standing,
    () => placed++,
  );
  return { ...standing, menu, placed: () => placed };
}

describe("the menu", () => {
  it("is open before the first game, with nothing paused behind it", () => {
    const { menu } = setUp();
    expect(menu.state).toMatchObject({ open: true, tab: "game" });
    expect(menu.paused).toBe(false);
  });

  it("closes for a new game", () => {
    const { menu, game } = setUp();
    menu.newGame();
    expect(menu.state.open).toBe(false);
    expect(game.state.phase).toBe("ready");
  });

  it("pauses the game it opens over, and goes back to it", () => {
    const { menu, game } = setUp();
    menu.newGame();
    game.state.score = 300;
    menu.menu();
    expect(menu.paused).toBe(true);
    menu.menu();
    expect(menu.state.open).toBe(false);
    expect(game.state).toMatchObject({ phase: "ready", score: 300 });
  });

  it("carries a paused game on when New game is pressed, and restarts it only when told to", () => {
    const { menu, game } = setUp();
    menu.newGame();
    game.state.score = 300;
    menu.menu();
    menu.newGame();
    expect(menu.state.open).toBe(false);
    expect(game.state.score).toBe(300);
    menu.menu();
    menu.restart();
    expect(menu.state.open).toBe(false);
    expect(game.state).toMatchObject({ phase: "ready", score: 0 });
  });

  it("is put back in its place when asked for, open or not", () => {
    const { menu, placed } = setUp();
    menu.menu();
    expect(placed()).toBe(1);
    menu.newGame();
    menu.menu();
    expect(placed()).toBe(2);
    // Under the player's hand it stays where they put it.
    menu.endGame();
    expect(placed()).toBe(2);
  });

  it("stays open with no game to go back to, and returns to its first tab", () => {
    const { menu } = setUp();
    menu.state.tab = "settings";
    menu.menu();
    expect(menu.state).toMatchObject({ open: true, tab: "game" });
  });

  it("ends a game and stays up", () => {
    const { menu, game } = setUp();
    menu.newGame();
    menu.menu();
    menu.endGame();
    expect(game.state.phase).toBe("off");
    expect(menu.state.open).toBe(true);
    expect(menu.paused).toBe(false);
  });

  it("keeps the flippers and the plunger from the table while it is open", () => {
    const { menu, table, game } = setUp();
    menu.flipper(0, true, "KeyZ");
    menu.plunger("pull", "Space");
    expect(table.calls).toEqual([]);
    expect(game.state.pulling).toBe(false);
  });

  it("lets go of what is held as it opens, so that a late release is nothing", () => {
    const { menu, table, game } = setUp();
    menu.newGame();
    menu.flipper(1, true, "Slash");
    menu.plunger("pull", "Space");
    menu.menu();
    expect(table.calls.slice(-2)).toEqual(["flipper 0 false", "flipper 1 false"]);
    expect(game.state.pulling).toBe(false);
    menu.menu();
    const before = table.calls.length;
    menu.plunger("shoot", "Space");
    expect(table.calls).toHaveLength(before);
    expect(game.state.phase).toBe("ready");
  });

  it("acts on whichever cabinet stands when an input comes", () => {
    const first = cabinet();
    const second = cabinet();
    let standing = first;
    const menu = new Menu(
      () => standing,
      () => {},
    );
    standing = second;
    menu.newGame();
    expect(first.game.state.phase).toBe("off");
    expect(second.game.state.phase).toBe("ready");
  });
});
