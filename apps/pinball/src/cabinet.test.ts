import { Derived, Effect } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { cabinetLoop, createCabinet } from "./cabinet.ts";
import { Menu } from "./game/menu.ts";
import { BANK_BONUS } from "./game/Banks.ts";
import { crownMachine } from "./machine/crown.ts";
import { novaMachine } from "./machine/nova.ts";
import type { Machine } from "./machine/types.ts";
import { createSettings } from "./settings.ts";
import type { Sounds } from "./sounds.ts";
import { silentSounds } from "./test/fakes.ts";

const FRAME_MS = 1000 / 90;

/** A table's own cabinet and loop, with the menu that pauses it. */
function setUp(machine: Machine = crownMachine, sounds: Sounds = silentSounds()) {
  const settings = createSettings();
  const cabinet = new Derived(() => createCabinet(machine, "comet", sounds, settings)).get();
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

/** Throw the ball at a target of Nova's, from in front of it. */
function strike({ cabinet, frames }: ReturnType<typeof setUp>, index: number): void {
  const { from, to } = novaMachine.standUps[index];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const out = [(to[1] - from[1]) / length, -(to[0] - from[0]) / length];
  cabinet.table.dropBall(
    [(from[0] + to[0]) / 2 + out[0] * 5, (from[1] + to[1]) / 2 + out[1] * 5],
    [-out[0] * 200, -out[1] * 200],
  );
  // The frame the ball is put down on puts the targets out.
  frames(5);
}

describe("a bank of targets", () => {
  it("lights each target that is hit in a game, pays the bonus, and goes out on the drain", () => {
    const app = setUp(novaMachine);
    const { cabinet, menu, frames } = app;
    const { table, banks, game } = cabinet;
    const bank = novaMachine.standUps.flatMap(({ bank }, i) => (bank === 3 ? [i] : []));
    strike(app, bank[0]);
    expect(banks.levels[bank[0]], "with no game on").toBe(0);
    menu.newGame();
    game.state.phase = "live";
    strike(app, bank[0]);
    expect(banks.levels[bank[0]]).toBe(1);
    expect(game.state.score).toBe(50);
    banks.hit(bank[1]);
    // Thrown rather than put down, so that the lit ones stay lit.
    const { from, to } = novaMachine.standUps[bank[2]];
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setTranslation(
          { x: (from[0] + to[0]) / 2 + 2.4, y: 1.35, z: -(from[1] + to[1]) / 2 + 0.9 },
          true,
        );
        body.setLinvel({ x: -200, y: 0, z: -75 }, true);
      }
    });
    frames(5);
    expect(game.state.score).toBe(100 + BANK_BONUS);
    game.drained();
    frames(1);
    expect(bank.map((i) => banks.levels[i])).toEqual([0, 0, 0]);
  });

  it("goes out as the table tilts, and lights and pays nothing after that", () => {
    const app = setUp(novaMachine);
    const { cabinet, menu, frames } = app;
    const { banks, game } = cabinet;
    const bank = novaMachine.standUps.flatMap(({ bank }, i) => (bank === 3 ? [i] : []));
    menu.newGame();
    game.state.phase = "live";
    strike(app, bank[0]);
    expect(banks.levels[bank[0]]).toBe(1);
    const { score } = game.state;
    for (let i = 0; i < 3; i++) {
      menu.nudge("up");
    }
    expect(game.state.tilted).toBe(true);
    frames(1);
    expect(banks.levels[bank[0]]).toBe(0);
    strike(app, bank[1]);
    expect(Math.max(...banks.levels)).toBe(0);
    expect(game.state.score).toBe(score);
  });
});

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
    const app = setUp(crownMachine, { ...silentSounds(), tilt: () => buzzes++ });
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

  it("keeps the one loop through a tilt, where an effect builds it as the app does", () => {
    const { cabinet, menu } = setUp();
    let built = 0;
    const effect = new Effect(() => {
      built++;
      cabinetLoop(
        cabinet,
        () => menu.paused,
        () => null,
      );
    });
    menu.newGame();
    cabinet.game.state.phase = "live";
    for (let i = 0; i < 3; i++) {
      menu.nudge("up");
    }
    expect(cabinet.game.state.tilted).toBe(true);
    expect(built).toBe(1);
    effect.dispose();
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
