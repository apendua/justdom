import { Derived } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { cabinetLoop, createCabinet } from "./cabinet.ts";
import { Menu } from "./game/menu.ts";
import { crownMachine } from "./machine/crown.ts";
import { createSettings } from "./settings.ts";
import type { Sounds } from "./sounds.ts";
import { silentSounds } from "./test/fakes.ts";

const FRAME_MS = 1000 / 90;

/** The Crown table's own cabinet and loop, with the menu that pauses it. */
function setUp(sounds: Sounds = silentSounds()) {
  const settings = createSettings();
  const cabinet = new Derived(() => createCabinet(crownMachine, "comet", sounds, settings)).get();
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
  return { cabinet, menu, frames, settings };
}

describe("a paused game", () => {
  it("keeps a hit's lamp lit and the ball's tail as it was, and then goes on", () => {
    const { cabinet, menu, frames } = setUp();
    const { table, lamps, trail } = cabinet;
    menu.newGame();
    frames(1);
    // Up into the lowest bumper from under it, fast enough for a tail.
    const [x, y] = crownMachine.bumpers.reduce((a, b) => (a.at[1] < b.at[1] ? a : b)).at;
    const lit = () => crownMachine.bumpers.some((_, i) => lamps.bumper.lit(i));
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

describe("a nudged table", () => {
  /** Start a game and shoot its first ball. */
  const shoot = ({ menu, frames }: ReturnType<typeof setUp>) => {
    menu.newGame();
    frames(1);
    menu.plunger("pull", "Space");
    menu.plunger("shoot", "Space");
  };

  it("moves the way it is shoved and comes back to its place", () => {
    const app = setUp();
    const { cabinet, menu, frames } = app;
    shoot(app);
    menu.nudge("left");
    frames(4);
    expect(cabinet.shake.x).toBeLessThan(-0.2);
    expect(cabinet.shake.y).toBe(0);
    frames(90);
    expect(cabinet.shake.x).toBeCloseTo(0, 5);
  });

  it("is not nudged from behind the menu", () => {
    const app = setUp();
    const { cabinet, menu, frames } = app;
    shoot(app);
    menu.menu();
    menu.nudge("left");
    menu.menu();
    frames(4);
    expect(cabinet.shake.x).toBe(0);
  });

  it("buzzes once for a tilt", () => {
    let buzzes = 0;
    const app = setUp({ ...silentSounds(), tilt: () => buzzes++ });
    const { cabinet, menu, frames } = app;
    shoot(app);
    for (let i = 0; i < 3; i++) {
      menu.nudge("up");
    }
    frames(20);
    expect(cabinet.game.state.tilted).toBe(true);
    expect(buzzes).toBe(1);
    expect(Math.max(...cabinet.lights.levels)).toBe(0);
  });
});

describe("a coin on the table", () => {
  it("scores for the ball that rolls over it, and is put out", () => {
    const { cabinet, menu, frames } = setUp();
    const { game, pickups, table } = cabinet;
    menu.newGame();
    game.pull();
    game.release();
    expect(game.state.phase).toBe("live");
    const coin = () =>
      pickups.slots.find(({ state, target }) => state === "out" && target.kind === "coin");
    for (let i = 0; i < 90 * 5 && !coin(); i++) {
      table.dropBall([0, 30]);
      frames(1);
    }
    const slot = coin();
    if (!slot) {
      throw new Error("No coin appeared");
    }
    const { score } = game.state;
    table.dropBall(slot.target.at);
    frames(4);
    expect(slot.state).toBe("taken");
    expect(game.state.score).toBe(score + slot.target.score);
  });
});

describe("a coin on a tilted table", () => {
  it("is not met, does not run out, and is there for the next ball", () => {
    const { cabinet, menu, frames } = setUp();
    const { game, pickups, table } = cabinet;
    menu.newGame();
    game.pull();
    game.release();
    const coins = () =>
      pickups.slots.filter(({ state, target }) => state === "out" && target.kind === "coin");
    for (let i = 0; i < 90 * 5 && coins().length === 0; i++) {
      table.dropBall([0, 30]);
      frames(1);
    }
    const [slot] = coins();
    for (let i = 0; i < 3; i++) {
      menu.nudge("up");
    }
    expect(game.state.tilted).toBe(true);
    const { left } = slot;
    for (let i = 0; i < 90 * 5; i++) {
      table.dropBall(slot.target.at);
      frames(1);
    }
    expect(slot.state).toBe("out");
    expect(slot.left).toBe(left);
    expect(coins()).toHaveLength(1);
    // The next ball picks it up.
    game.drained();
    game.pull();
    game.release();
    const { score } = game.state;
    table.dropBall(slot.target.at);
    frames(4);
    expect(slot.state).toBe("taken");
    expect(game.state.score).toBe(score + slot.target.score);
  });
});

describe("the Coins and Drones switches", () => {
  it("each keep their own kind off the table", () => {
    const { cabinet, menu, frames, settings } = setUp();
    const { game, pickups, table } = cabinet;
    menu.newGame();
    game.pull();
    game.release();
    /** Which kinds are out at any time over 15 seconds of play. */
    const seen = () => {
      const kinds = new Set<string>();
      for (let i = 0; i < 90 * 15; i++) {
        table.dropBall([0, 30]);
        frames(1);
        for (const { state, target } of pickups.slots) {
          if (state === "out") {
            kinds.add(target.kind);
          }
        }
      }
      return [...kinds].sort();
    };
    expect(seen()).toEqual(["coin", "drone"]);
    settings.coins = false;
    expect(seen()).toEqual(["drone"]);
    settings.coins = true;
    settings.drones = false;
    expect(seen()).toEqual(["coin"]);
  });
});
