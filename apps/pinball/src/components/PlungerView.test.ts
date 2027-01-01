import { Derived } from "justdom-signal";
import { describe, expect, it } from "vitest";
import { cabinetLoop, createCabinet } from "../cabinet.ts";
import { crownMachine } from "../machine/crown.ts";
import { laneFloor } from "../machine/geometry.ts";
import { createSettings, SPEED_RANGE } from "../settings.ts";
import { silentSounds } from "../test/fakes.ts";
import { TRAVEL } from "./PlungerView.ts";

const FRAME_MS = 1000 / 90;

describe("the plunger's tip", () => {
  it.each([
    ["a tap at the slowest", 2, SPEED_RANGE.min],
    ["a full pull at the slowest", 130, SPEED_RANGE.min],
    ["a full pull at full speed", 130, 1],
  ])("never goes into the ball on %s", (_, held, speed) => {
    const cabinet = new Derived(() =>
      createCabinet(crownMachine, "comet", silentSounds(), createSettings()),
    ).get();
    const { table, game, rod } = cabinet;
    table.setSpeed(speed);
    const loop = cabinetLoop(
      cabinet,
      () => false,
      () => null,
    );
    const ball = { x: 0, y: 0, z: 0 };
    let time = 0;
    let furthest = 0;
    const frames = (count: number) => {
      for (let i = 0; i < count; i++) {
        loop((time += FRAME_MS));
        furthest = Math.min(furthest, rod.at);
        table.readBall(ball);
        if (table.ballInLane()) {
          const tip = laneFloor(crownMachine) - rod.at * TRAVEL;
          // Rapier lets a ball at rest sink into the floor by a hair.
          expect(-ball.z - crownMachine.ballRadius - tip).toBeGreaterThan(-0.05);
        }
      }
    };
    game.start();
    frames(60);
    game.pull();
    frames(held);
    expect(rod.at).toBeGreaterThan(0.1);
    game.release();
    // Time enough for a tap's ball to roll back onto the floor.
    frames(300);
    expect(furthest).toBeLessThan(0);
    expect(rod.at).toBeCloseTo(0);
  });
});
