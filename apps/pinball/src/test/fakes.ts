import * as THREE from "three";
import type { Actions } from "../input/actions.ts";
import type { TableControls } from "../game/Game.ts";
import type { Side } from "../physics/table.ts";
import type { Sounds } from "../sounds.ts";

/**
 * The stand-ins the tests share: a table that only says whether the ball is
 * in the lane and records what it was told, an `Actions` that records what it
 * was asked, and noises nobody hears.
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
    nudge: (way) => {
      calls.push(`nudge ${way}`);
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
    nudge: (way) => calls.push(`nudge ${way}`),
    newGame: () => calls.push("new game"),
    menu: () => calls.push("menu"),
  };
}

export function silentSounds(): Sounds {
  const play = () => {};
  return {
    object: new THREE.Object3D(),
    flipper: play,
    bumper: play,
    slingshot: play,
    post: play,
    knock: play,
    rail: play,
    coin: play,
    drone: play,
    plunger: play,
    drain: play,
    nudge: play,
    tilt: play,
  };
}
