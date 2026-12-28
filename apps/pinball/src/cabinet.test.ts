import { Derived } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { cabinetLoop, createCabinet } from "./cabinet.ts";
import { Menu } from "./game/menu.ts";
import { cometMachine } from "./machine/comet.ts";
import { createSettings } from "./settings.ts";
import { silentSounds } from "./test/fakes.ts";

const FRAME_MS = 1000 / 90;

/** The Comet table's own cabinet and loop, with the menu that pauses it. */
function setUp() {
  const cabinet = new Derived(() =>
    createCabinet(cometMachine, silentSounds(), createSettings()),
  ).get();
  const menu = new Menu(
    () => cabinet,
    () => {},
  );
  const loop = cabinetLoop(
    cabinet,
    () => menu.paused,
    () => null,
  );
  let time = 0;
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) {
      time += FRAME_MS;
      loop(time);
    }
  };
  return { cabinet, menu, frames };
}

describe("a paused game", () => {
  it("keeps a hit's lamp lit and the ball's tail as it was, and then goes on", () => {
    const { cabinet, menu, frames } = setUp();
    const { table, lamps, trail } = cabinet;
    if (!trail) {
      throw new Error("The comet style gives the ball a tail");
    }
    menu.newGame();
    frames(1);
    // Up into the lowest bumper from under it, fast enough for a tail.
    const [x, y] = cometMachine.bumpers.reduce((a, b) => (a.at[1] < b.at[1] ? a : b)).at;
    const lit = () => cometMachine.bumpers.some((_, i) => lamps.bumper.lit(i));
    table.dropBall([x, y - 15], [0, 300]);
    for (let i = 0; i < 30 && !lit(); i++) {
      frames(1);
    }
    expect(lit()).toBe(true);
    const ribbon = [...trail.ribbon];
    const shade = [...trail.shade];
    expect(Math.max(...shade)).toBeGreaterThan(0.5);

    menu.menu();
    frames(90);
    expect(lit()).toBe(true);
    expect([...trail.ribbon]).toEqual(ribbon);
    expect([...trail.shade]).toEqual(shade);

    menu.menu();
    frames(1);
    expect(lit()).toBe(true);
    expect([...trail.ribbon]).not.toEqual(ribbon);
    frames(20);
    expect(lit()).toBe(false);
  });

  it("drops the plunger's pull without a shot", () => {
    const { cabinet, menu, frames } = setUp();
    menu.newGame();
    menu.plunger("pull", "Space");
    frames(30);
    expect(cabinet.game.state.pull).toBeGreaterThan(0);
    menu.menu();
    frames(1);
    expect(cabinet.game.state).toMatchObject({ phase: "ready", pulling: false, pull: 0 });
  });
});
