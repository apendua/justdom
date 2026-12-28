import type { Actions } from "../input/actions.ts";
import type { TableControls } from "../game/Game.ts";
import type { Side } from "../physics/table.ts";

/**
 * The stand-ins the tests share: a table that only says whether the ball is
 * in the lane and records what it was told, and an `Actions` that records
 * what it was asked.
 */

export interface FakeTable extends TableControls {
  calls: string[];
  setInLane(value: boolean): void;
  setFlipper(side: Side, raised: boolean): void;
}

export function fakeTable(): FakeTable {
  const calls: string[] = [];
  let inLane = true;
  return {
    calls,
    placeBall: () => {
      calls.push("place");
      inLane = true;
    },
    launch: (strength) => {
      calls.push(`launch ${strength.toFixed(2)}`);
      inLane = false;
    },
    ballInLane: () => inLane,
    setInLane: (value) => {
      inLane = value;
    },
    setFlipper: (side, raised) => {
      calls.push(`flipper ${side} ${raised}`);
    },
  };
}

export function recorder(): Actions & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    flipper: (side, held, by) => calls.push(`flipper ${side} ${held} by ${String(by)}`),
    plunger: (action, by) => calls.push(`plunger ${action} by ${String(by)}`),
    newGame: () => calls.push("new game"),
    menu: () => calls.push("menu"),
  };
}
