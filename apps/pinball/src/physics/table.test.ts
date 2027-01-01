import { afterEach, describe, expect, it, vi } from "vitest";
import { demoMachine, orbit } from "../test/demo.ts";
import { cascadeMachine, kicker } from "../machine/cascade.ts";
import {
  crownMachine,
  LANE_RAIL_BOTTOM,
  LANE_RAIL_TOP,
  LANE_RAILS_X,
  orbits,
} from "../machine/crown.ts";
import { guides, LANE_INNER } from "../machine/frame.ts";
import { climb, climbSides, DECK_HEIGHT, descent, loop, summitMachine } from "../machine/summit.ts";
import { NOVA_DECK_HEIGHT, novaDeck, novaMachine, novaWire } from "../machine/nova.ts";
import { TABLES } from "../machine/tables.ts";
import {
  distanceToRun,
  MIN_SLINGSHOT_THICKNESS,
  RAIL_RADIUS,
  slingshotFace,
  trackLine,
  withinDeck,
  DEGREES,
} from "../machine/geometry.ts";
import { faceOf } from "../test/faces.ts";
import type { Machine, Point } from "../machine/types.ts";
import { createField, nearestPart, partsOf, reaches } from "../style/field.ts";
import { MIN_LAUNCH, SHOT_SPREAD } from "../game/Game.ts";
import { QUIET_IMPACT } from "../feedback.ts";
import {
  type BallPose,
  DEFAULT_WALL_BOUNCE,
  FLIPPER_RISE,
  type Hit,
  type Nudge,
  NUDGES,
  STEP,
  type StepResult,
  swing,
  Table,
  type Target,
} from "./table.ts";

/**
 * The claims the game stands on, made against the real Rapier world the app
 * builds: a shot gets out of the lane and a ball left alone drains, a weak
 * shot comes back, a flipper sends a ball up the table, a bumper and a
 * slingshot's face report their hits and kick, and a rail holds the ball. A
 * drawing whose parts are all in the right place can still fail every one of
 * these, which is why `machine.test.ts` is not enough.
 */

// Many of these follow dozens of balls down a table, which can take CI's
// runner longer than the 5 s a test has by default.
vi.setConfig({ testTimeout: 20_000 });

// Every test here runs from start to end without letting go of the thread, and
// so would the whole file. Vitest waits 60 s for an answer to its progress
// report, and the answer can only be read between tests, so on a slow machine
// the build failed with every test passed. A timer lets the answer in.
afterEach(() => new Promise<void>((done) => setTimeout(done)));

/** The ball's place in the drawing. */
function where(table: Table): [x: number, y: number] {
  const pose: BallPose = { x: 0, y: 0, z: 0 };
  table.readBall(pose);
  return [pose.x, -pose.z];
}

/**
 * Run the table for `seconds` in frames, handing each frame's result to
 * `until` and stopping early once it says so, so that every step is seen
 * exactly once.
 */
function run(table: Table, seconds: number, until?: (result: StepResult) => boolean): number {
  let elapsed = 0;
  const frame = 1 / 60;
  while (elapsed < seconds) {
    const result = table.step(frame);
    elapsed += frame;
    if (until?.(result)) {
      break;
    }
  }
  return elapsed;
}

/**
 * Move the ball, or set its velocity, through Rapier directly rather than
 * through `dropBall`, as the ball's own flight would: so the table's state
 * across steps is left as the flight would leave it.
 */
function throwBall(table: Table, velocity: Point, at?: Point): void {
  table.world.forEachRigidBody((body) => {
    if (body.isDynamic()) {
      if (at) {
        body.setTranslation({ x: at[0], y: demoMachine.ballRadius, z: -at[1] }, true);
      }
      body.setLinvel({ x: velocity[0], y: 0, z: -velocity[1] }, true);
    }
  });
}

/** The ball's velocity across the drawing. */
function velocity(table: Table): [x: number, y: number] {
  let v: [number, number] = [0, 0];
  table.world.forEachRigidBody((body) => {
    if (body.isDynamic()) {
      const { x, z } = body.linvel();
      v = [x, -z];
    }
  });
  return v;
}

describe("the demo table under Rapier", () => {
  it("shoots a full pull out of the lane, over the arc, and drains it with the flippers down", () => {
    const table = new Table(demoMachine);
    table.launch(1);

    const onPlayfield = () => {
      const [x, y] = where(table);
      return x < LANE_INNER && y > 60;
    };
    const left = run(table, 4, onPlayfield);
    expect(onPlayfield(), `the ball was at ${where(table)} after ${left.toFixed(1)}s`).toBe(true);

    let drained = false;
    run(table, 30, (result) => {
      drained ||= result.drained;
      return drained;
    });
    expect(drained).toBe(true);
    expect(where(table)[1]).toBeLessThan(demoMachine.drain);
    table.dispose();
  });

  it("reports the drain once, as the ball crosses it", () => {
    const table = new Table(demoMachine);
    table.dropBall([0, 4]);
    let reports = 0;
    run(table, 3, (result) => {
      if (result.drained) {
        reports += 1;
      }
      return false;
    });
    expect(reports).toBe(1);
    table.dispose();
  });

  it("has the plunger reach the lane and not the corner under the arc", () => {
    const table = new Table(demoMachine);
    expect(table.ballInLane()).toBe(true);
    // Past the lane's top, a ball at the lane's x is on the playfield, come
    // round under the arc.
    table.dropBall([demoMachine.plunger.rest[0], demoMachine.plunger.laneTop + 8]);
    expect(table.ballInLane()).toBe(false);
    table.dropBall([0, 30]);
    expect(table.ballInLane()).toBe(false);
    table.dispose();
  });

  it("lets a tap roll back into the lane", () => {
    const table = new Table(demoMachine);
    table.launch(MIN_LAUNCH);
    run(table, 1);
    // It went somewhere first.
    expect(where(table)[1]).toBeGreaterThan(demoMachine.plunger.rest[1] + 20);
    run(table, 8);
    const [x, y] = where(table);
    expect(table.ballInLane()).toBe(true);
    expect(x).toBeCloseTo(demoMachine.plunger.rest[0], 0);
    expect(y).toBeLessThan(demoMachine.plunger.rest[1] + 2);
    table.dispose();
  });

  it("sends a ball on a flipper up the table, where left alone it drains", () => {
    const [flipper] = demoMachine.flippers;
    // Resting on the blade two thirds of the way out to the tip: the blade's
    // upper edge is at about y = 8 there, and the ball sits its radius above
    // it, square to the slope.
    const onBlade: Point = [flipper.pivot[0] + 5, 9.6];

    const idle = new Table(demoMachine);
    idle.dropBall(onBlade);
    run(idle, 3);
    expect(where(idle)[1], "a ball on a flipper at rest rolls off its tip").toBeLessThan(
      demoMachine.drain,
    );
    idle.dispose();

    const table = new Table(demoMachine);
    table.dropBall(onBlade);
    run(table, 0.05);
    table.setFlipper(0, true);
    // The highest it gets, since on this table a shot that strong meets a
    // bumper within the half second and is kicked back down.
    let highest = 0;
    run(table, 0.5, () => {
      highest = Math.max(highest, where(table)[1]);
      return false;
    });
    expect(highest).toBeGreaterThan(40);
    table.dispose();
  });

  it("kicks a ball off a bumper and scores it", () => {
    const table = new Table(demoMachine);
    const [bumper] = demoMachine.bumpers;
    // Rolling down onto the bumper from just above it.
    table.dropBall([bumper.at[0], bumper.at[1] + bumper.radius + 6], [0, -40]);
    const hits: number[] = [];
    let speedAfter = 0;
    run(table, 2, (result) => {
      for (const hit of result.hits) {
        if (hit.kind !== "bumper") {
          continue;
        }
        hits.push(hit.score);
        const pose: BallPose = { x: 0, y: 0, z: 0 };
        table.readBall(pose);
        speedAfter = Math.hypot(pose.x - bumper.at[0], -pose.z - bumper.at[1]);
      }
      return hits.length > 0;
    });
    expect(hits).toEqual([bumper.score]);
    // Kicked away: a second later it is well clear of the bumper.
    run(table, 0.2);
    const [x, y] = where(table);
    expect(Math.hypot(x - bumper.at[0], y - bumper.at[1])).toBeGreaterThan(speedAfter + 10);
    table.dispose();
  });
});

/** Every hit a table reports in `seconds`, copied out of the reused result. */
function hitsIn(table: Table, seconds: number): Hit[] {
  const hits: Hit[] = [];
  run(table, seconds, (result) => {
    hits.push(...result.hits.map((hit) => ({ ...hit, ball: { ...hit.ball } })));
    return false;
  });
  return hits;
}

describe("what the table reports for the noises and the rumble", () => {
  it("says a flipper went up on the frame after it was raised, and down after it was let go", () => {
    const table = new Table(demoMachine);
    expect(table.step(STEP).flippers).toEqual([null, null]);
    table.setFlipper(1, true);
    // Raised again by a second input: still the one move.
    table.setFlipper(1, true);
    expect(table.step(STEP).flippers).toEqual([null, "up"]);
    expect(table.step(STEP).flippers).toEqual([null, null]);
    table.setFlipper(1, false);
    expect(table.step(STEP).flippers).toEqual([null, "down"]);
    expect(table.step(STEP).flippers).toEqual([null, null]);
    table.dispose();
  });

  it("says a shot was fired, at its strength, on the next frame alone", () => {
    const table = new Table(demoMachine);
    expect(table.step(STEP).launched).toBeNull();
    table.launch(0.6);
    expect(table.step(STEP).launched).toBe(0.6);
    expect(table.step(STEP).launched).toBeNull();
    table.launch(3);
    expect(table.step(STEP).launched, "a shot past full is a full one").toBe(1);
    table.dispose();
  });

  it("reports a ball thrown at a wall as a wall hit, harder the faster it came", () => {
    const thrown = (speed: number): Hit[] => {
      const table = new Table(demoMachine);
      table.dropBall([-15, 45], [-speed, 0]);
      const hits = hitsIn(table, 0.4).filter((hit) => hit.kind === "wall");
      table.dispose();
      return hits;
    };
    const fast = thrown(200);
    const slow = thrown(60);
    expect(fast.length).toBeGreaterThan(0);
    expect(slow.length).toBeGreaterThan(0);
    expect(fast[0].score).toBe(0);
    // In at 200 cm/s and out at about a fifth of it, the default bounce.
    expect(fast[0].impact).toBeGreaterThan(150);
    expect(fast[0].impact).toBeLessThan(300);
    expect(slow[0].impact).toBeLessThan(fast[0].impact / 2);
    expect(slow[0].impact).toBeGreaterThan(QUIET_IMPACT);
  });

  /**
   * The first hit of `kind` a ball rolled from `from` at `velocity` reports,
   * for eight starts a fraction of a millimetre apart: Rapier starts a
   * contact a few millimetres short of the part, and where in a step the
   * ball crosses that line is what the offsets vary.
   */
  function firstHits(kind: Hit["kind"], from: Point, velocity: Point): number[] {
    const impacts: number[] = [];
    for (let k = 0; k < 8; k++) {
      const table = new Table(demoMachine);
      table.dropBall([from[0] - k * 0.0173, from[1]], velocity);
      const [hit] = hitsIn(table, 2).filter((each) => each.kind === kind);
      impacts.push(hit?.impact ?? 0);
      table.dispose();
    }
    return impacts;
  }

  it("hears a slow ball at a wall, wherever in a step it comes within reach", () => {
    // Rolled at 30 cm/s, it reaches the wall at about 20.
    for (const impact of firstHits("wall", [-15, 45], [-30, 0])) {
      expect(impact).toBeGreaterThan(QUIET_IMPACT);
    }
  });

  it("hears a slow ball at a post, wherever in a step it comes within reach", () => {
    const [post] = demoMachine.posts;
    for (const impact of firstHits("post", [post.at[0] + 8, post.at[1]], [-60, 0])) {
      expect(impact).toBeGreaterThan(QUIET_IMPACT);
    }
  });

  it("hears a slow ball onto a resting flipper, wherever in a step it comes within reach", () => {
    const [flipper] = demoMachine.flippers;
    const from: Point = [flipper.pivot[0] + 4, 13.2];
    for (const impact of firstHits("flipper", from, [0, -20])) {
      expect(impact).toBeGreaterThan(QUIET_IMPACT);
    }
  });

  it("reports one flip when the flipper is pressed while the ball's contact waits to push", () => {
    const [flipper] = demoMachine.flippers;
    // Pressed on each step around the ball's arrival, so that some press
    // lands while its contact has started and not yet pushed.
    for (let delay = 0; delay < 40; delay++) {
      const table = new Table(demoMachine);
      table.dropBall([flipper.pivot[0] + 4, 13.2], [0, -40]);
      table.step(delay * STEP);
      table.setFlipper(0, true);
      const flips = hitsIn(table, 0.05).filter((hit) => hit.kind === "flipper");
      expect(flips.length, `pressed ${delay} steps in`).toBe(1);
      expect(flips[0].impact).toBeGreaterThan(QUIET_IMPACT);
      table.dispose();
    }
  });

  it("counts every time the ball is put somewhere by hand, and nothing else", () => {
    const table = new Table(demoMachine);
    expect(table.placements).toBe(0);
    table.launch(1);
    run(table, 0.5);
    expect(table.placements).toBe(0);
    table.placeBall();
    expect(table.placements).toBe(1);
    table.dropBall([0, 40], [0, 50]);
    expect(table.placements).toBe(2);
    run(table, 0.2);
    expect(table.placements).toBe(2);
    table.dispose();
  });

  it("reports nothing of a meeting cut short by putting the ball back in the lane", () => {
    // Thrown hard at the left wall and put back in the lane on each step
    // around its arrival, so that some put lands between the contact's
    // first push and its report.
    for (let steps = 0; steps < 40; steps++) {
      const table = new Table(demoMachine);
      table.dropBall([-15, 45], [-200, 0]);
      table.step(steps * STEP);
      table.placeBall();
      expect(hitsIn(table, 0.1), `put back ${steps} steps in`).toEqual([]);
      table.dispose();
    }
  });

  it("reports a ball put back within reach of the wall it was waiting on once it meets it", () => {
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    const table = new Table(demoMachine);
    // Its contact with the wall waiting, then moved by hand along the wall,
    // still within reach of it, and sent into it.
    table.dropBall([against + 0.1, 60]);
    run(table, 0.3);
    table.dropBall([against + 0.1, 55], [-40, 0]);
    const walls = hitsIn(table, 30 * STEP).filter((hit) => hit.kind === "wall");
    expect(walls.length).toBeGreaterThan(0);
    expect(walls[0].impact).toBeGreaterThan(QUIET_IMPACT);
    table.dispose();
  });

  it("reports nothing for a ball put down at rest within reach of the wall it had just pushed", () => {
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    // Thrown at the wall and moved on each step around its arrival, so that
    // some move lands between its contact's push and its report, then put
    // down at rest just off the same wall, where it never meets it.
    for (let steps = 0; steps < 40; steps++) {
      const table = new Table(demoMachine);
      table.dropBall([against + 3, 60], [-80, 0]);
      table.step(steps * STEP);
      table.dropBall([against + 0.05, 40]);
      const walls = hitsIn(table, 10 * STEP).filter((hit) => hit.kind === "wall");
      expect(walls, `moved ${steps} steps in`).toEqual([]);
      table.dispose();
    }
  });

  it("hears a ball put down moving into a wall as a fresh table does, whatever it met before", () => {
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    /** The wall hits of a ball put down `gap` off the wall moving at `v`. */
    const putDown = (table: Table, v: number, gap: number): Hit[] => {
      table.dropBall([against + gap, 40], [-v, 0]);
      return hitsIn(table, 20 * STEP).filter((hit) => hit.kind === "wall");
    };
    for (const v of [20, 50, 100, 200]) {
      for (const gap of [0.05, 0.1]) {
        const fresh = new Table(demoMachine);
        const [reference] = putDown(fresh, v, gap);
        fresh.dispose();
        // Thrown at the wall first and moved 10 steps in, when its contact
        // has pushed and waits to report, or 12, when it has reported but
        // the ball is still within reach of the wall.
        for (const pre of [10, 12]) {
          const table = new Table(demoMachine);
          table.dropBall([against + 3, 60], [-80, 0]);
          table.step(pre * STEP);
          const hits = putDown(table, v, gap);
          const label = `${v} cm/s, ${gap} cm off, moved ${pre} steps in`;
          expect(hits.length, label).toBe(1);
          expect(hits[0].impact, label).toBeCloseTo(reference.impact, 0);
          table.dispose();
        }
      }
    }
  });

  it("reports a ball that lingered within reach of a wall once it meets it", () => {
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    for (const gap of [0.05, 0.1, 0.15]) {
      const table = new Table(demoMachine);
      // Just off the wall, rolling down along it inside reach for a while.
      table.dropBall([against + gap, 60]);
      run(table, 0.3);
      table.world.forEachRigidBody((body) => {
        if (body.isDynamic()) {
          const v = body.linvel();
          body.setLinvel({ x: -40, y: v.y, z: v.z }, true);
        }
      });
      const walls = hitsIn(table, 0.1).filter((hit) => hit.kind === "wall");
      expect(walls.length, `${gap} cm off the wall`).toBeGreaterThan(0);
      expect(walls[0].impact).toBeGreaterThan(QUIET_IMPACT);
      table.dispose();
    }
  });

  it("reports a ball flipped off a blade it was resting on, though it never left the blade", () => {
    const [flipper] = demoMachine.flippers;
    const table = new Table(demoMachine);
    table.dropBall([flipper.pivot[0] + 5, 9.6]);
    // Landed and settled on the blade, so whatever it was going to report
    // for landing is past.
    run(table, 0.05);
    table.setFlipper(0, true);
    const hits = hitsIn(table, 0.05).filter((hit) => hit.kind === "flipper");
    expect(hits).toHaveLength(1);
    expect(hits[0].index).toBe(0);
    // Flipped from nearly rest to well over a metre a second.
    expect(hits[0].impact).toBeGreaterThan(100);
    table.dispose();
  });

  it("reports a flip again when the flipper is pressed again on its way down", () => {
    const [flipper] = demoMachine.flippers;
    const table = new Table(demoMachine);
    // One flip off the blade, so the flipper has struck the ball once.
    table.dropBall([flipper.pivot[0] + 5, 9.6]);
    run(table, 0.05);
    table.setFlipper(0, true);
    expect(hitsIn(table, 0.05).filter((hit) => hit.kind === "flipper")).not.toEqual([]);
    run(table, 1);
    // Held up, with the ball rolled down into the crook of the raised blade.
    table.dropBall([flipper.pivot[0] + 3, 13]);
    run(table, 1);
    // Let go, and pressed again two steps later, before it is back at rest.
    table.setFlipper(0, false);
    table.step(2 * STEP);
    expect(table.flipperAngle(0)).toBeGreaterThan(flipper.rest);
    table.setFlipper(0, true);
    const hits = hitsIn(table, 0.05).filter((hit) => hit.kind === "flipper");
    expect(hits, "the second swing struck the ball resting on its blade").toHaveLength(1);
    table.dispose();
  });

  it("measures a wall hit on the wall alone, not on the playfield met in the same step", () => {
    const table = new Table(demoMachine);
    // Against the left wall and just over the wood, coming down at it hard
    // and at the wall gently: both contacts start in the first step.
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setTranslation({ x: against + 0.05, y: demoMachine.ballRadius + 0.05, z: -45 }, true);
        body.setLinvel({ x: -30, y: -300, z: 0 }, true);
      }
    });
    const walls = hitsIn(table, 0.1).filter((hit) => hit.kind === "wall");
    expect(walls).toHaveLength(1);
    // In at 30 cm/s and back out at about a fifth of that.
    expect(walls[0].impact).toBeGreaterThan(20);
    expect(walls[0].impact).toBeLessThan(60);
    table.dispose();
  });

  it("reports where the ball was at the hit", () => {
    const table = new Table(demoMachine);
    table.dropBall([-15, 45], [-200, 0]);
    const [hit] = hitsIn(table, 0.4).filter((each) => each.kind === "wall");
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    expect(hit.ball.x).toBeLessThan(against + 2);
    expect(-hit.ball.z).toBeCloseTo(45, 0);
    table.dispose();
  });

  it("reports nothing for a flipper swung with no ball on it", () => {
    const table = new Table(demoMachine);
    table.setFlipper(0, true);
    table.setFlipper(1, true);
    // The ball sits in the lane, against nothing a flipper reaches.
    expect(hitsIn(table, 0.2).filter((hit) => hit.kind === "flipper")).toEqual([]);
    table.dispose();
  });
});

describe("the demo table's slingshots and rails", () => {
  it("kicks a ball off a slingshot's face, square to it, and scores it", () => {
    for (const [index, slingshot] of demoMachine.slingshots.entries()) {
      const table = new Table(demoMachine);
      const face = faceOf(slingshot);
      // In front of the face's middle, rolling slowly into it.
      const along = face.length / 2;
      const gap = demoMachine.ballRadius + 1;
      table.dropBall(
        [
          face.from[0] + face.along[0] * along + face.out[0] * gap,
          face.from[1] + face.along[1] * along + face.out[1] * gap,
        ],
        [-face.out[0] * 40, -face.out[1] * 40],
      );
      const hits: string[] = [];
      let away = 0;
      run(table, 0.5, (result) => {
        for (const hit of result.hits) {
          hits.push(`${hit.kind} ${hit.index} ${hit.score}`);
          const [vx, vy] = velocity(table);
          away = vx * face.out[0] + vy * face.out[1];
        }
        return hits.length > 0;
      });
      expect(hits).toEqual([`slingshot ${index} ${slingshot.score}`]);
      // It came in at 40 and leaves at the kick; the rubber alone would
      // have given back 36.
      expect(away).toBeCloseTo(slingshot.kick, -1);
      table.dispose();
    }
  });

  it("kicks a ball that touches a slingshot's corner first and rolls onto the face", () => {
    const [slingshot] = demoMachine.slingshots;
    const face = faceOf(slingshot);
    const table = new Table(demoMachine);
    // At rest on the corner at the face's top end, a little past the end,
    // so the touch starts where the face does not kick. The slope rolls it
    // round the corner onto the face without letting go.
    const before = -0.5;
    const reach = demoMachine.ballRadius + 0.02;
    const across = Math.sqrt(reach ** 2 - before ** 2);
    table.dropBall([
      face.from[0] + face.along[0] * before + face.out[0] * across,
      face.from[1] + face.along[1] * before + face.out[1] * across,
    ]);
    // Set down against the rubber, it thuds there first; the kick is the
    // second meeting, on the face.
    const hits: string[] = [];
    run(table, 0.6, (result) => {
      for (const hit of result.hits) {
        hits.push(`${hit.kind} ${hit.index}`);
      }
      return hits.includes("slingshot 0");
    });
    expect(hits.filter((hit) => hit === "slingshot 0")).toHaveLength(1);
    table.dispose();
  });

  it("leaves out a slingshot dragged flat, and lets a ball through where it was", () => {
    // The left slingshot with its back corner dragged onto its face.
    const [left, right] = demoMachine.slingshots;
    const flat = {
      ...left,
      back: [(left.from[0] + left.to[0]) / 2, (left.from[1] + left.to[1]) / 2] as const,
    };
    const machine = { ...demoMachine, slingshots: [flat, right] };
    const table = new Table(machine);
    // Thrown across the line the face was on, clear of the guide below.
    const middle = flat.back;
    table.dropBall([middle[0] - 4, middle[1]], [150, 0]);
    let hits = 0;
    run(table, 0.1, (result) => {
      hits += result.hits.length;
      return false;
    });
    expect(hits).toBe(0);
    expect(where(table)[0]).toBeGreaterThan(middle[0] + 4);
    table.dispose();
  });

  describe("a slingshot's contact, across steps", () => {
    const [slingshot] = demoMachine.slingshots;
    const face = faceOf(slingshot);
    const r = demoMachine.ballRadius;
    /** A point `along` the face from `from` and `across` it, outward. */
    const at = (along: number, across: number): Point => [
      face.from[0] + face.along[0] * along + face.out[0] * across,
      face.from[1] + face.along[1] * along + face.out[1] * across,
    ];
    const into = (speed: number): Point => [-face.out[0] * speed, -face.out[1] * speed];
    /** Where the ball is, along the face and across it. */
    const place = (table: Table): [along: number, across: number] => {
      const [x, y] = where(table);
      const dx = x - face.from[0];
      const dy = y - face.from[1];
      return [dx * face.along[0] + dy * face.along[1], dx * face.out[0] + dy * face.out[1]];
    };
    /**
     * A table with no slope, so the ball goes only where it is thrown and
     * nothing presses it against the face but the throw.
     */
    const level = () => {
      const table = new Table(demoMachine);
      table.world.gravity = { x: 0, y: 0, z: 0 };
      return table;
    };
    const kicks = (table: Table, seconds: number, until?: () => boolean) => {
      let count = 0;
      run(table, seconds, (result) => {
        // The left slingshot's, the one these throw at; a ball that goes on
        // to meet the other has met a face of its own.
        count += result.hits.filter((hit) => hit.kind === "slingshot" && hit.index === 0).length;
        return until?.() ?? false;
      });
      return count;
    };

    it("kicks a ball thrown square into the face at any speed the game gives", () => {
      // The plunger shoots at up to 300 and a bumper kicks at 190. Rapier
      // bounces a fast ball off the face within the step that reports the
      // touch, so this guards that the face is judged where the contact was
      // found, before the step, and not where the bounce left the ball.
      for (const speed of [40, 150, 250, 300, 400, 600]) {
        for (const sloped of [false, true]) {
          const table = sloped ? new Table(demoMachine) : level();
          table.dropBall(at(face.length / 2, r + 3), into(speed));
          // A step at a time, to the first kick or half a second.
          let kicked = false;
          for (let i = 0; i < 120 && !kicked; i++) {
            kicked = table.step(STEP).hits.some((hit) => hit.kind === "slingshot");
          }
          const how = `thrown at ${speed} cm/s, ${sloped ? "sloped" : "level"}`;
          expect(kicked, how).toBe(true);
          const [vx, vy] = velocity(table);
          expect(vx * face.out[0] + vy * face.out[1], how).toBeCloseTo(slingshot.kick, -1);
          table.dispose();
        }
      }
    });

    it("kicks nothing that leaves a corner fast across the front of the face", () => {
      // Rapier still reports the corner's contact on the step the ball
      // leaves it, and by the end of that step a fast ball is out in front
      // of the face without having touched it. A ball leaving a corner is
      // kicked only when Rapier still has the contact after a step that
      // started with it within `FACE_MARGIN` in front of the face; that
      // turns on the throw, not simply its speed, and is the margin's cost.
      // None of these throws leaves it so.
      for (const [corner, before, sign] of [
        ["top", -0.5, 1],
        ["bottom", face.length + 0.5, -1],
      ] as const) {
        for (const speed of [300, 400, 600]) {
          for (const tilt of [20, 40, 60]) {
            const table = level();
            // At rest against the corner, a little past the face's end.
            const off = before < 0 ? -before : before - face.length;
            table.dropBall(at(before, Math.sqrt((r - 0.02) ** 2 - off ** 2)));
            expect(kicks(table, 0.1)).toBe(0);
            // Off the corner across the front of the face, along its line
            // and tilted out from it, so it never touches the face.
            const a = (tilt * Math.PI) / 180;
            const ax = sign * face.along[0] * Math.cos(a) + face.out[0] * Math.sin(a);
            const ay = sign * face.along[1] * Math.cos(a) + face.out[1] * Math.sin(a);
            throwBall(table, [ax * speed, ay * speed]);
            const how = `off the ${corner} corner at ${speed} cm/s, ${tilt} degrees out`;
            // Long enough to leave the corner and the face behind.
            expect(kicks(table, 0.05), how).toBe(0);
            table.dispose();
          }
        }
      }
    });

    it("kicks a ball again that was kicked, left the face and came back", () => {
      const table = level();
      table.dropBall(at(face.length / 2, r + 1), into(40));
      expect(kicks(table, 0.5, () => place(table)[1] > r + 3)).toBe(1);
      // Clear of the face, so the contact has ended; thrown back at it.
      throwBall(table, into(40));
      expect(kicks(table, 0.5)).toBe(1);
      table.dispose();
    });

    it("kicks nothing that touched a corner, left, and then passed the face without touching it", () => {
      const table = level();
      // At rest against the top corner, a little past the face's end.
      const before = -0.5;
      table.dropBall(at(before, Math.sqrt((r - 0.02) ** 2 - before ** 2)));
      expect(kicks(table, 0.1)).toBe(0);
      // Off the corner and out, until the contact has ended.
      throwBall(table, [face.out[0] * 40, face.out[1] * 40]);
      run(table, 0.2);
      expect(place(table)[1]).toBeGreaterThan(r + 3);
      // Then past the face, a quarter of a centimetre clear of it.
      throwBall(table, [face.along[0] * 100, face.along[1] * 100], at(-1, r + 0.25));
      expect(kicks(table, 0.5, () => place(table)[0] > face.length + 1)).toBe(0);
      expect(place(table)[0]).toBeGreaterThan(face.length);
      table.dispose();
    });

    it("kicks a ball put down against the face it has just kicked", () => {
      const table = level();
      table.dropBall(at(face.length / 2, r + 1), into(40));
      // Stopped on the step of the kick, a step at a time, while Rapier
      // still has the contact, and put straight back against the face,
      // moving into it.
      let steps = 0;
      while (table.step(STEP).hits.length === 0) {
        steps += 1;
        expect(steps, "the first throw was never kicked").toBeLessThan(240);
      }
      table.dropBall(at(face.length / 2, r + 0.01), into(40));
      expect(kicks(table, 0.3)).toBe(1);
      table.dispose();
    });
  });

  it("builds the thinnest slingshot it keeps", () => {
    // Long, and a whisker over the least thickness: the face is 40 long and
    // the back is just past `MIN_SLINGSHOT_THICKNESS` off it.
    const by = MIN_SLINGSHOT_THICKNESS * 1.01;
    const needle = {
      from: [-20, 40],
      to: [20, 40],
      back: [0, 40 - by],
      kick: 1,
      score: 1,
    } as const;
    expect(slingshotFace(needle)).not.toBeNull();
    const table = new Table({ ...demoMachine, slingshots: [needle] });
    table.dispose();
  });

  it("kicks nothing and scores nothing off a slingshot's other sides, and reports the rubber met", () => {
    const [slingshot] = demoMachine.slingshots;
    const table = new Table(demoMachine);
    // Thrown at the upright outer side from the lane beside it.
    const x = slingshot.back[0] - demoMachine.ballRadius - 2;
    const y = (slingshot.back[1] + slingshot.from[1]) / 2;
    table.dropBall([x, y], [60, 0]);
    const hits: Hit[] = [];
    let fastest = 0;
    run(table, 0.4, (result) => {
      hits.push(...result.hits.map((hit) => ({ ...hit, ball: { ...hit.ball } })));
      fastest = Math.max(fastest, Math.abs(velocity(table)[0]));
      return false;
    });
    // Its own hits; bounced off, it goes on to meet the guide below.
    const own = hits.filter((hit) => hit.kind.startsWith("slingshot"));
    expect(own.map((hit) => `${hit.kind} ${hit.index} ${hit.score}`)).toEqual([
      "slingshotSide 0 0",
    ]);
    expect(hits.reduce((sum, hit) => sum + hit.score, 0)).toBe(0);
    // Heard: it came in at 60 and went back out at most of that.
    expect(own[0].impact).toBeGreaterThan(QUIET_IMPACT);
    // Nothing faster across the table than the throw itself.
    expect(fastest).toBeLessThanOrEqual(60);
    table.dispose();
  });

  it("rolls a ball off where a guide's end meets its flipper's pivot, rather than holding it", () => {
    const r = demoMachine.ballRadius;
    for (const [side, flipper] of demoMachine.flippers.entries()) {
      const { points } = guides[side];
      const end = points[points.length - 1];
      const before = points[points.length - 2];
      // Where a ball touching both the guide's round end and the pivot's
      // round sits: where the two circles its middle can be on cross, on
      // the side away from the rest of the guide.
      const toPivot = r + flipper.baseRadius;
      const toEnd = r + RAIL_RADIUS;
      const dx = end[0] - flipper.pivot[0];
      const dy = end[1] - flipper.pivot[1];
      const d = Math.hypot(dx, dy);
      const a = (toPivot ** 2 - toEnd ** 2 + d ** 2) / (2 * d);
      const h = Math.sqrt(toPivot ** 2 - a ** 2);
      const mid: Point = [flipper.pivot[0] + (a * dx) / d, flipper.pivot[1] + (a * dy) / d];
      const crossings: Point[] = [
        [mid[0] + (h * dy) / d, mid[1] - (h * dx) / d],
        [mid[0] - (h * dy) / d, mid[1] + (h * dx) / d],
      ];
      const away = (p: Point) => Math.hypot(p[0] - before[0], p[1] - before[1]);
      const notch = away(crossings[0]) > away(crossings[1]) ? crossings[0] : crossings[1];

      const table = new Table(demoMachine);
      table.dropBall(notch);
      let drained = false;
      run(table, 3, (result) => {
        drained ||= result.drained;
        return drained;
      });
      expect(drained, `the ball set down at ${notch} stopped at ${where(table)}`).toBe(true);
      table.dispose();
    }
  });

  const orbitBottom = orbit.points[orbit.points.length - 1];

  it("reports a face's kick as one slingshot hit, with no thud of its rubber", () => {
    const [slingshot] = demoMachine.slingshots;
    const face = faceOf(slingshot);
    const table = new Table(demoMachine);
    const along = face.length / 2;
    const gap = demoMachine.ballRadius + 1;
    table.dropBall(
      [
        face.from[0] + face.along[0] * along + face.out[0] * gap,
        face.from[1] + face.along[1] * along + face.out[1] * gap,
      ],
      [-face.out[0] * 40, -face.out[1] * 40],
    );
    const kinds = hitsIn(table, 0.3)
      .filter((hit) => hit.index === 0 && hit.kind.startsWith("slingshot"))
      .map((hit) => `${hit.kind} ${hit.impact}`);
    expect(kinds).toEqual(["slingshot 0"]);
    table.dispose();
  });

  it("reports a ball thrown at a rail as a rail hit, harder the faster it came", () => {
    const thrown = (speed: number): Hit[] => {
      const table = new Table(demoMachine);
      // At the orbit rail's straight run, below the bumpers.
      table.dropBall([orbitBottom[0] + 8, orbitBottom[1] + 3], [-speed, 0]);
      const hits = hitsIn(table, 0.4).filter((hit) => hit.kind === "rail");
      table.dispose();
      return hits;
    };
    const fast = thrown(200);
    const slow = thrown(60);
    expect(fast.length).toBeGreaterThan(0);
    expect(fast[0].index).toBe(demoMachine.rails.indexOf(orbit));
    expect(fast[0].score).toBe(0);
    expect(fast[0].impact).toBeGreaterThan(150);
    expect(slow[0].impact).toBeLessThan(fast[0].impact / 2);
    expect(slow[0].impact).toBeGreaterThan(QUIET_IMPACT);
  });

  it("stops a ball thrown at a rail, which it cannot pass over or under", () => {
    const table = new Table(demoMachine);
    // At the orbit rail's straight run, from the playfield's side.
    table.dropBall([orbitBottom[0] + 8, orbitBottom[1] + 10], [-200, 0]);
    let furthest = Infinity;
    run(table, 0.3, () => {
      furthest = Math.min(furthest, where(table)[0]);
      return false;
    });
    expect(furthest).toBeGreaterThan(orbitBottom[0]);
    table.dispose();
  });

  it("carries a ball down the orbit between its rail and the side", () => {
    const table = new Table(demoMachine);
    const lane = (orbitBottom[0] - demoMachine.width / 2) / 2;
    // Down the lane and across it, at the rail.
    table.dropBall([lane, orbit.points[orbit.points.length - 2][1]], [80, -20]);
    let widest: [number, number] = [Infinity, -Infinity];
    run(table, 3, () => {
      const [x, y] = where(table);
      if (y > orbitBottom[1]) {
        widest = [Math.min(widest[0], x), Math.max(widest[1], x)];
      }
      return y < orbitBottom[1] - 5;
    });
    expect(where(table)[1]).toBeLessThan(orbitBottom[1]);
    expect(widest[0]).toBeGreaterThan(-demoMachine.width / 2);
    expect(widest[1]).toBeLessThan(orbitBottom[0]);
    table.dispose();
  });

  it("lets a full pull past the orbit rail's top end and down the orbit", () => {
    const table = new Table(demoMachine);
    table.launch(1);
    let inOrbit = false;
    run(table, 4, () => {
      const [x, y] = where(table);
      inOrbit ||= x < orbitBottom[0] && y > orbitBottom[1] && y < orbit.points[0][1];
      return inOrbit;
    });
    expect(inOrbit).toBe(true);
    table.dispose();
  });
});

describe("the table's settings", () => {
  /** How far a ball let go on the open playfield rolls in `seconds`. */
  function rolled(speed: number, seconds: number): number {
    const table = new Table(demoMachine);
    table.setSpeed(speed);
    table.dropBall([0, 46]);
    run(table, seconds);
    const [, y] = where(table);
    table.dispose();
    return 46 - y;
  }

  it("runs the table's clock at the speed asked for", () => {
    // Rolling from rest, the distance goes with the square of the time, so
    // half the speed rolls a quarter as far and one and a half times it
    // more than twice as far.
    const normal = rolled(1, 0.3);
    expect(normal).toBeGreaterThan(2);
    expect(rolled(0.5, 0.3)).toBeLessThan(normal * 0.35);
    expect(rolled(1.5, 0.3)).toBeGreaterThan(normal * 1.9);
  });

  /**
   * Where a ball thrown at the left wall is, across the table, after
   * `seconds`.
   */
  function afterWall(bounce: number, seconds: number): number {
    const table = new Table(demoMachine);
    table.setWallBounce(bounce);
    // Clear of the posts below and the bumpers above, square to the wall.
    table.dropBall([-15, 45], [-200, 0]);
    run(table, seconds);
    const [x] = where(table);
    table.dispose();
    return x;
  }

  it("keeps a ball against a wall with no bounce, and sends it back off one with full bounce", () => {
    const against = -demoMachine.width / 2 + 0.4 + demoMachine.ballRadius;
    const dead = afterWall(0, 0.25);
    const full = afterWall(1, 0.25);
    expect(dead, "the wall with no bounce kept the ball against it").toBeLessThan(against + 1);
    // Thrown in at 200 cm/s, it comes back near that: most of the way
    // across the table in the time left.
    expect(full, "the wall with full bounce sent the ball back").toBeGreaterThan(against + 30);
    // The default lies between the two.
    const middling = afterWall(DEFAULT_WALL_BOUNCE, 0.25);
    expect(middling).toBeGreaterThan(dead);
    expect(middling).toBeLessThan(full);
  });

  it("lets a ball dropped onto the playfield hop, whatever the walls are set to", () => {
    for (const bounce of [0, DEFAULT_WALL_BOUNCE, 1]) {
      const table = new Table(demoMachine);
      table.setWallBounce(bounce);
      table.dropBall([0, 46]);
      // Thrown straight down at the wood, as a ball comes down off a hop.
      table.world.forEachRigidBody((body) => {
        if (body.isDynamic()) {
          body.setLinvel({ x: 0, y: -100, z: 0 }, true);
        }
      });
      // Read every step: gravity takes a hop's speed off within a frame.
      let rebound = 0;
      for (let i = 0; i < 40; i++) {
        table.step(STEP);
        table.world.forEachRigidBody((body) => {
          if (body.isDynamic()) {
            rebound = Math.max(rebound, body.linvel().y);
          }
        });
      }
      table.dispose();
      expect(rebound, `the ball came back up at ${rebound} cm/s`).toBeGreaterThan(10);
    }
  });

  it("sends a ball thrown up at the glass back down", () => {
    const table = new Table(demoMachine);
    // No gravity, so that whatever comes back down was given back by the
    // glass and not by the fall.
    table.world.gravity = { x: 0, y: 0, z: 0 };
    table.dropBall([0, 46]);
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setLinvel({ x: 0, y: 100, z: 0 }, true);
      }
    });
    let rebound = 0;
    for (let i = 0; i < 40; i++) {
      table.step(STEP);
      table.world.forEachRigidBody((body) => {
        if (body.isDynamic()) {
          rebound = Math.max(rebound, -body.linvel().y);
        }
      });
    }
    table.dispose();
    expect(rebound, `the ball came back down at ${rebound} cm/s`).toBeGreaterThan(10);
  });
});

describe("a flipper's swing", () => {
  const [flipper] = demoMachine.flippers;

  it("rises at its rate and stops at raised", () => {
    let angle = flipper.rest;
    angle = swing(angle, flipper, true);
    expect(angle).toBeCloseTo(flipper.rest + FLIPPER_RISE * STEP);
    for (let i = 0; i < 100; i++) {
      angle = swing(angle, flipper, true);
    }
    expect(angle).toBe(flipper.raised);
  });

  it("falls back to rest, more slowly", () => {
    let angle = flipper.raised;
    const after = swing(angle, flipper, false);
    expect(flipper.raised - after).toBeLessThan(FLIPPER_RISE * STEP);
    for (let i = 0; i < 100; i++) {
      angle = swing(angle, flipper, false);
    }
    expect(angle).toBe(flipper.rest);
  });
});

describe("a flap", () => {
  /** The demo with a flap across its middle, which lets the ball up. */
  const y = 40;
  const machine: Machine = {
    ...demoMachine,
    gates: [{ from: [-10, y], to: [10, y], pass: [0, 1] }],
  };
  /** Without a slope, so that the ball goes only where it is thrown. */
  const level = () => {
    const table = new Table(machine);
    table.world.gravity = { x: 0, y: 0, z: 0 };
    return table;
  };

  it("lets the ball through one way and stops it the other, reporting the stop", () => {
    const table = level();
    table.dropBall([0, y - 8], [0, 100]);
    expect(hitsIn(table, 0.2), "nothing met on the way up").toEqual([]);
    expect(where(table)[1]).toBeGreaterThan(y + 8);
    expect(velocity(table)[1], "not slowed").toBeGreaterThan(95);

    throwBall(table, [0, -100]);
    const hits = hitsIn(table, 0.4);
    expect(hits.map((hit) => `${hit.kind} ${hit.index} ${hit.score}`)).toEqual(["gate 0 0"]);
    expect(hits[0].impact).toBeGreaterThan(QUIET_IMPACT);
    expect(where(table)[1]).toBeGreaterThan(y);
    table.dispose();
  });

  it("lets the ball through past its end too, when the ball would clip it", () => {
    // The flap ends at 10. Several starts a fraction of a step apart, since
    // where in a step the ball reaches the flap is what they vary.
    for (const past of [0.4, 0.8, 1.2]) {
      for (const speed of [30, 100, 250]) {
        for (let k = 0; k < 6; k++) {
          const table = level();
          table.dropBall([10 + past, y - 4 - k * 0.17], [0, speed]);
          const hits = hitsIn(table, 10 / speed);
          const label = `${past} cm past the end at ${speed} cm/s`;
          expect(hits, label).toEqual([]);
          expect(where(table)[1], label).toBeGreaterThan(y + 4);
          table.dispose();
        }
      }
    }
  });

  it("lets the ball through at a slant from past its end", () => {
    // Aimed from past the end, on the side the flap opens to, at places on
    // the flap near the end.
    for (const from of [12, 13, 14]) {
      for (const to of [8.5, 9.5, 10.5]) {
        for (let k = 0; k < 6; k++) {
          const table = level();
          const start: Point = [from, y - 2 - k * 0.17];
          const across = to - start[0];
          const up = y - start[1];
          const speed = 200 / Math.hypot(across, up);
          table.dropBall(start, [across * speed, up * speed]);
          expect(hitsIn(table, 0.05), `from ${start} at ${to}`).toEqual([]);
          table.dispose();
        }
      }
    }
  });

  it("stays open for a ball that rolls back before it is through", () => {
    const table = level();
    table.dropBall([0, y - 4], [0, 60]);
    run(table, 2, () => where(table)[1] > y + 0.5);
    expect(where(table)[1]).toBeLessThan(y + demoMachine.ballRadius);
    throwBall(table, [0, -60]);
    run(table, 0.2);
    expect(where(table)[1]).toBeLessThan(y - 4);
    table.dispose();
  });

  it("holds a ball that comes to rest on it", () => {
    const table = new Table(machine);
    table.dropBall([0, y + 4]);
    run(table, 2);
    expect(where(table)[1]).toBeGreaterThan(y);
    table.dispose();
  });

  it("is shut to a ball that comes round its end", () => {
    const table = level();
    // Up past the flap's end, then in over it and down.
    table.dropBall([13, y - 3], [0, 100]);
    run(table, 0.07);
    throwBall(table, [-100, 0]);
    run(table, 0.1);
    expect(where(table)[0]).toBeLessThan(8);
    throwBall(table, [0, -100]);
    run(table, 0.2);
    expect(where(table)[1]).toBeGreaterThan(y);
    table.dispose();
  });

  it("opens again for a ball that has come round to its other side", () => {
    const table = level();
    table.dropBall([0, y + 10]);
    run(table, 0.1);
    // Shut under it. Then over the end, down past it, and back in below.
    throwBall(table, [165, 0]);
    run(table, 0.07);
    throwBall(table, [0, -200]);
    run(table, 0.1);
    throwBall(table, [-200, 0]);
    run(table, 0.07);
    const [x, below] = where(table);
    expect(Math.abs(x)).toBeLessThan(6);
    expect(below).toBeLessThan(y - 5);
    throwBall(table, [0, 200]);
    expect(hitsIn(table, 0.1).filter((hit) => hit.kind === "gate")).toEqual([]);
    expect(where(table)[1]).toBeGreaterThan(y + 5);
    table.dispose();
  });

  it("opens for a ball put down across it, wherever the ball was", () => {
    const table = level();
    // Over it first, which shuts it.
    table.dropBall([0, y + 10]);
    run(table, 0.1);
    table.dropBall([0, y + 0.5], [0, -60]);
    run(table, 0.2);
    expect(where(table)[1]).toBeLessThan(y - 5);
    table.dispose();
  });

  it("is lifted while the ball goes through it, and at no other time", () => {
    const table = level();
    table.dropBall([0, y - 8], [0, 100]);
    const lifted: number[] = [];
    run(table, 0.2, () => {
      if (table.gateLifted(0)) {
        lifted.push(where(table)[1]);
      }
      return false;
    });
    expect(lifted.length).toBeGreaterThan(0);
    for (const at of lifted) {
      expect(Math.abs(at - y)).toBeLessThan(demoMachine.ballRadius + 0.5);
    }
    // Back against it from over it.
    throwBall(table, [0, -100]);
    run(table, 0.3, () => {
      expect(table.gateLifted(0)).toBe(false);
      return false;
    });
    table.dispose();
  });
});

/** The strengths a full pull comes out at, from the weakest. */
const FULL_PULLS = Array.from({ length: 9 }, (_, i) => 1 - SHOT_SPREAD * (1 - i / 8));

describe.each(Object.entries(TABLES))("the %s table under Rapier", (_, machine) => {
  it("takes every full pull out of the lane, never back into it, and drains it", () => {
    for (const strength of FULL_PULLS) {
      const table = new Table(machine);
      table.launch(strength);
      let out = false;
      let back = false;
      let drained = false;
      run(table, 60, (result) => {
        out ||= where(table)[0] < LANE_INNER;
        back ||= out && table.ballInLane();
        drained = result.drained;
        return drained;
      });
      expect({ out, back, drained }, `at ${strength}`).toEqual({
        out: true,
        back: false,
        drained: true,
      });
      table.dispose();
    }
  });

  it("keeps a ball that comes over the divider's end out of the lane", () => {
    const table = new Table(machine);
    const { laneTop } = machine.plunger;
    const entered: string[] = [];
    // Lobbed up at the end from the playfield, just hard enough to roll over
    // it, and followed until the ball is well on its way back down.
    for (let x = 20.5; x < 23; x += 1) {
      for (let up = 48; up <= 52; up += 1) {
        for (let across = 11; across <= 20; across += 1.5) {
          table.dropBall([x, laneTop - 7], [across, up]);
          run(table, 1.2, () => table.ballInLane() || where(table)[1] < laneTop - 10);
          if (table.ballInLane()) {
            entered.push(`from ${x} at ${across}, ${up}`);
          }
        }
      }
    }
    expect(entered).toEqual([]);
    table.dispose();
  });

  it("sends full pulls down different paths", () => {
    const paths = FULL_PULLS.map((strength) => {
      const table = new Table(machine);
      table.launch(strength);
      const met: string[] = [];
      run(table, 10, (result) => {
        for (const { kind, index } of result.hits) {
          if (kind === "bumper" || kind === "post") {
            met.push(`${kind} ${index}`);
          }
        }
        return met.length >= 6 || result.drained;
      });
      table.dispose();
      return met.slice(0, 6).join(", ");
    });
    expect(new Set(paths).size, paths.join("; ")).toBeGreaterThanOrEqual(4);
  });

  it("drains a ball put down anywhere it can get to, with the flippers down", () => {
    const field = createField(machine);
    const table = new Table(machine);
    const stuck: string[] = [];
    for (let y = 16; y < machine.length; y += 7) {
      // Each row half a step across from the last, and none of them straight
      // over a post's middle, where a ball at rest would balance.
      for (let x = -23.7 + ((y - 16) % 2) * 3; x < LANE_INNER; x += 6) {
        if (!reaches(field, [x, y])) {
          continue;
        }
        table.dropBall([x, y]);
        let drained = false;
        run(table, 45, (result) => {
          drained = result.drained;
          return drained;
        });
        if (!drained) {
          stuck.push(`${x}, ${y} at ${where(table)}`);
        }
      }
    }
    expect(stuck).toEqual([]);
    table.dispose();
  });
});

describe("the Crown table's lanes and orbits", () => {
  it("lets a ball down every top lane and out at its foot", () => {
    for (let i = 1; i < LANE_RAILS_X.length; i++) {
      const [left, right] = [LANE_RAILS_X[i - 1], LANE_RAILS_X[i]];
      const table = new Table(crownMachine);
      table.dropBall([(left + right) / 2, LANE_RAIL_TOP - 1]);
      let stayed = true;
      run(table, 0.6, () => {
        const [x, y] = where(table);
        if (y > LANE_RAIL_BOTTOM && (x < left || x > right)) {
          stayed = false;
        }
        return y < LANE_RAIL_BOTTOM - 1;
      });
      expect(stayed, `lane ${i}`).toBe(true);
      expect(where(table)[1], `lane ${i}`).toBeLessThan(LANE_RAIL_BOTTOM);
      table.dispose();
    }
  });

  /** The furthest left and right the ball gets over the top lanes' rails. */
  function overTheTop(from: Point, velocity: Point): [left: number, right: number] {
    const table = new Table(crownMachine);
    table.dropBall(from, velocity);
    let left = Infinity;
    let right = -Infinity;
    run(table, 1.5, () => {
      const [x, y] = where(table);
      if (y > 88) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
      return false;
    });
    table.dispose();
    return [left, right];
  }

  it("lets a shot up the left orbit over to the right, and stops one up the right", () => {
    const [leftRail, rightRail] = orbits;
    const flapX = leftRail.points[0][0];
    const [, right] = overTheTop([-23.6, 60], [0, 260]);
    expect(right).toBeGreaterThan(LANE_RAILS_X[0]);
    const [left, across] = overTheTop([(rightRail.points[3][0] + LANE_INNER) / 2, 62], [0, 260]);
    expect(across).toBeGreaterThan(LANE_RAILS_X[3]);
    expect(left, "stopped by the flap").toBeGreaterThan(flapX - 2);
  });
});

describe("the Summit table's two levels", () => {
  const { ballRadius, partHeight } = summitMachine;
  const [mouth, next] = climb.points;
  const long = Math.hypot(next[0] - mouth[0], next[1] - mouth[1]);
  /** The way into the climb, across the table. */
  const way: Point = [(next[0] - mouth[0]) / long, (next[1] - mouth[1]) / long];

  /** Shoot the ball at the climb's mouth from `off` its middle. */
  function shoot(table: Table, speed: number, off = 0): void {
    table.dropBall(
      [mouth[0] - way[0] * 8 - way[1] * off, mouth[1] - way[1] * 8 + way[0] * off],
      [way[0] * speed, way[1] * speed],
    );
  }

  /** The height the top of a ball has when it rests on a rail's rod. */
  const overRail = 3 * ballRadius + RAIL_RADIUS;

  /** How high the bottom of the ball is over the playfield. */
  function height(table: Table): number {
    const pose: BallPose = { x: 0, y: 0, z: 0 };
    table.readBall(pose);
    return pose.y - ballRadius;
  }

  /** The ball's body, to put it where `dropBall` cannot: over the playfield. */
  function lift(table: Table, [x, y]: Point, h: number, up = 0): void {
    table.dropBall([x, y]);
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setTranslation({ x, y: h + ballRadius, z: -y }, true);
        body.setLinvel({ x: 0, y: up, z: 0 }, true);
      }
    });
  }

  it("carries a good shot up to the deck and scores it once", () => {
    for (const speed of [190, 250, 350, 500]) {
      for (const off of [-1, 0, 0.6]) {
        const table = new Table(summitMachine);
        shoot(table, speed, off);
        const scores: number[] = [];
        run(table, 1.2, ({ hits }) => {
          for (const { kind, index, score } of hits) {
            if (kind === "track") {
              expect(index).toBe(0);
              scores.push(score);
            }
          }
          return scores.length > 0;
        });
        expect(scores, `${speed} from ${off}`).toEqual([climb.score]);
        expect(height(table)).toBeCloseTo(DECK_HEIGHT, 0);
        expect(withinDeck(summitMachine.decks[0], where(table))).toBe(true);
        table.dispose();
      }
    }
  });

  it("rolls a weak shot back out of the mouth, and scores nothing", () => {
    const table = new Table(summitMachine);
    shoot(table, 110);
    let highest = 0;
    let out = false;
    const kinds = new Set<string>();
    run(table, 3, ({ hits }) => {
      hits.forEach(({ kind }) => kinds.add(kind));
      highest = Math.max(highest, height(table));
      out = highest > 1 && where(table)[1] < mouth[1] - 5;
      return out;
    });
    expect(highest).toBeLessThan(DECK_HEIGHT - 1);
    expect(out).toBe(true);
    expect(height(table)).toBeLessThan(0.5);
    expect(kinds).not.toContain("track");
    table.dispose();
  });

  it("keeps a ball in the climb on its line all the way up", () => {
    const table = new Table(summitMachine);
    const line = trackLine(climb);
    shoot(table, 300);
    let seen = 0;
    run(table, 1, ({ hits }) => {
      const [x, y] = where(table);
      const h = height(table);
      if (h > 2 && !hits.some(({ kind }) => kind === "track") && y < 76) {
        seen++;
        const off = Math.min(...line.points.map((p) => Math.hypot(p[0] - x, p[1] - y, p[2] - h)));
        expect(off, `at ${x}, ${y}`).toBeLessThan(0.6);
      }
      return hits.some(({ kind }) => kind === "track");
    });
    expect(seen).toBeGreaterThan(3);
    table.dispose();
  });

  it("brings a ball down the other side into the left inlane", () => {
    const table = new Table(summitMachine);
    const start = descent.points[0];
    lift(table, [start[0], start[1] + 2], DECK_HEIGHT);
    let landed: Point | null = null;
    run(table, 6, () => {
      if (height(table) < 0.5) {
        landed = where(table);
      }
      return landed !== null;
    });
    expect(landed).not.toBeNull();
    const [x, y] = landed!;
    // Between the left side and the slingshot, above the flipper's guide.
    expect(x).toBeLessThan(summitMachine.slingshots[0].back[0]);
    expect(y).toBeGreaterThan(20);
    table.dispose();
  });

  it("drains a ball put down anywhere on the deck, with the flippers down", () => {
    const table = new Table(summitMachine);
    const stuck: string[] = [];
    for (let y = 66; y < 89; y += 3) {
      for (let x = -12.8; x < 13; x += 3.1) {
        const at: Point = [x, y];
        const clear = summitMachine.bumpers.every(
          (bumper) =>
            !bumper.base ||
            Math.hypot(x - bumper.at[0], y - bumper.at[1]) > bumper.radius + ballRadius + 0.2,
        );
        const onDeck = nearestPart(partsOf(deckAsPlayfield), at).distance > ballRadius + 0.2;
        if (!clear || !onDeck || !withinDeck(summitMachine.decks[0], at)) {
          continue;
        }
        lift(table, at, DECK_HEIGHT);
        let drained = false;
        run(table, 40, (result) => {
          drained = result.drained;
          return drained;
        });
        if (!drained) {
          stuck.push(`${at} at ${where(table)}, ${height(table)} up`);
        }
      }
    }
    expect(stuck).toEqual([]);
    table.dispose();
  });

  /** The deck's own rails, as a drawing of one level. */
  const deckAsPlayfield: Machine = {
    ...summitMachine,
    tracks: [],
    walls: [],
    bumpers: [],
    posts: [],
    slingshots: [],
    rails: summitMachine.rails.filter(({ base }) => base).map(({ points }) => ({ points })),
  };

  it("lets a ball on the playfield pass under the deck", () => {
    const table = new Table(summitMachine);
    table.dropBall([2, 67.5], [0, 260]);
    let passed = false;
    run(table, 0.5, () => {
      expect(height(table)).toBeLessThan(partHeight);
      passed ||= where(table)[1] > 86;
      return passed;
    });
    expect(passed).toBe(true);
    table.dispose();
  });

  it("keeps a ball that hops off the playfield too low to clear a rail", () => {
    const table = new Table(summitMachine);
    lift(table, [0, 40], 0, 300);
    let highest = 0;
    for (let i = 0; i < 240; i++) {
      table.step(STEP);
      highest = Math.max(highest, height(table) + 2 * ballRadius);
    }
    expect(highest).toBeLessThan(overRail);
    table.dispose();
  });

  it("does so again once a ball has been up and come down", () => {
    const table = new Table(summitMachine);
    const start = descent.points[0];
    lift(table, [start[0], start[1] + 2], DECK_HEIGHT);
    run(table, 6, () => height(table) < 0.3);
    throwUp(table, 300);
    let highest = 0;
    for (let i = 0; i < 120; i++) {
      table.step(STEP);
      highest = Math.max(highest, height(table) + 2 * ballRadius);
    }
    expect(highest).toBeLessThan(overRail);
    table.dispose();
  });

  function throwUp(table: Table, up: number): void {
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setLinvel({ x: 0, y: up, z: 0 }, true);
      }
    });
  }

  it("takes a ball put down by hand out of the track it was in", () => {
    const table = new Table(summitMachine);
    shoot(table, 300);
    run(table, 1, () => height(table) > 3);
    expect(height(table)).toBeGreaterThan(3);
    table.placeBall();
    run(table, 0.5);
    expect(table.ballInLane()).toBe(true);
    expect(height(table)).toBeLessThan(0.1);
    // And it meets the parts again: the plunger's shot is held by the lane.
    table.launch(MIN_LAUNCH);
    run(table, 0.2);
    expect(where(table)[0]).toBeGreaterThan(LANE_INNER);
    table.dispose();
  });

  it("lifts no flap for a ball that is over it", () => {
    const flap = summitMachine.gates[1];
    const middle: Point = [(flap.from[0] + flap.to[0]) / 2, (flap.from[1] + flap.to[1]) / 2];
    const table = new Table(summitMachine);
    lift(table, middle, 0);
    table.step(STEP);
    expect(table.gateLifted(1)).toBe(true);
    lift(table, middle, DECK_HEIGHT);
    table.step(STEP);
    expect(table.gateLifted(1)).toBe(false);
    table.dispose();
  });

  it("never keeps a ball in the climb, however near it stops to the crest", () => {
    /** How long a ball let in at `speed` stays, and whether it got over. */
    const ride = (speed: number): { stayed: number; over: boolean } => {
      const table = new Table(summitMachine);
      shoot(table, speed);
      let over = false;
      let entered = 0;
      let left = 0;
      for (let i = 1; i < 240 * 12 && !left; i++) {
        over ||= table.step(STEP).hits.some(({ kind }) => kind === "track");
        const up = height(table) > 0.3;
        if (up && !entered) {
          entered = i;
        } else if (entered && (over || !up)) {
          left = i;
        }
      }
      table.dispose();
      return { stayed: left ? (left - entered) * STEP : Infinity, over };
    };
    // Halve down on the speed that only just gets over.
    let [weak, strong] = [110, 190];
    expect([ride(weak).over, ride(strong).over]).toEqual([false, true]);
    let longest = 0;
    for (let i = 0; i < 18; i++) {
      const middle = (weak + strong) / 2;
      const { stayed, over } = ride(middle);
      longest = Math.max(longest, stayed);
      if (over) {
        strong = middle;
      } else {
        weak = middle;
      }
    }
    expect(longest).toBeLessThan(8);
  });

  it("scores nothing for a ball that goes in at the top and comes back out there", () => {
    const table = new Table(summitMachine);
    const [x, y] = climb.points[climb.points.length - 1];
    lift(table, [x - 0.6, y], DECK_HEIGHT);
    throwBall(table, [16, 0]);
    let furthest = -Infinity;
    const kinds: string[] = [];
    run(table, 2, ({ hits }) => {
      kinds.push(...hits.map(({ kind }) => kind));
      furthest = Math.max(furthest, where(table)[0]);
      return furthest > x + 0.2 && where(table)[0] < x - 0.5;
    });
    expect(furthest).toBeGreaterThan(x + 0.2);
    expect(where(table)[0]).toBeLessThan(x - 0.5);
    expect(height(table)).toBeCloseTo(DECK_HEIGHT, 0);
    expect(kinds).not.toContain("track");
    table.dispose();
  });

  it("takes up most of the left flipper's good shots", () => {
    const table = new Table(summitMachine);
    const [flipper] = summitMachine.flippers;
    const slope = flipper.rest * DEGREES;
    let made = 0;
    const shares = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85];
    for (const share of shares) {
      // Down the inlane, and flipped as it gets that far along the blade.
      table.setFlipper(0, false);
      run(table, 0.2);
      table.dropBall([-22, 26], [0, -30]);
      const along = () => {
        const [x, y] = where(table);
        const [px, py] = flipper.pivot;
        return ((x - px) * Math.cos(slope) + (y - py) * Math.sin(slope)) / flipper.length;
      };
      for (let i = 0; i < 4 / STEP && !(along() > share && where(table)[1] < 14); i++) {
        table.step(STEP);
      }
      table.setFlipper(0, true);
      run(table, 1.5, ({ hits }) => {
        const over = hits.some(({ kind, index }) => kind === "track" && index === 0);
        made += over ? 1 : 0;
        return over;
      });
    }

    expect(made).toBeGreaterThanOrEqual(5);
    table.dispose();
  });

  it("shuts the flap behind a ball that has come up, and keeps it on the deck", () => {
    const table = new Table(summitMachine);
    const flap = summitMachine.gates.findIndex(({ base }) => base);
    shoot(table, 250);
    let lifted = false;
    run(table, 1.2, ({ hits }) => {
      lifted ||= table.gateLifted(flap);
      return hits.some(({ kind }) => kind === "track");
    });
    expect(lifted).toBe(true);
    // Then thrown back at the way it came.
    const [x, y] = climb.points[climb.points.length - 1];
    run(table, 1, () => where(table)[0] < x - 3);
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setTranslation({ x: x - 3, y: DECK_HEIGHT + ballRadius, z: -y }, true);
        body.setLinvel({ x: 150, y: 0, z: 0 }, true);
      }
    });
    let furthest = -Infinity;
    run(table, 0.3, () => {
      furthest = Math.max(furthest, where(table)[0]);
      return false;
    });
    expect(furthest).toBeGreaterThan(x - 2);
    expect(furthest).toBeLessThan(x);
    expect(height(table)).toBeCloseTo(DECK_HEIGHT, 0);
    table.dispose();
  });

  it("lifts no flap on the deck for a ball that is under it", () => {
    const table = new Table(summitMachine);
    const flap = summitMachine.gates.findIndex(({ base }) => base);
    const { from, to } = summitMachine.gates[flap];
    const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    lift(table, middle, DECK_HEIGHT);
    table.step(STEP);
    expect(table.gateLifted(flap)).toBe(true);
    table.dropBall(middle);
    table.step(STEP);
    expect(table.gateLifted(flap)).toBe(false);
    table.dispose();
  });

  it("throws a ball up the deck with the flipper on the button's side", () => {
    for (const side of [0, 1] as const) {
      const table = new Table(summitMachine);
      const index = summitMachine.upperFlippers.findIndex((flipper) => flipper.side === side);
      const { pivot, rest, raised, length } = summitMachine.upperFlippers[index];
      const tip = Math.sign(pivot[0]) * -length;
      const at: Point = [pivot[0] + tip * 0.6, pivot[1] + 1.5];
      lift(table, at, DECK_HEIGHT);
      // The other button moves neither it nor the ball.
      table.setFlipper(side === 0 ? 1 : 0, true);
      run(table, 0.1);
      expect(table.flipperAngle(2 + index)).toBe(rest);
      expect(where(table)[1]).toBeLessThan(at[1] + 0.5);
      table.setFlipper(side, true);
      const struck: number[] = [];
      let highest = 0;
      run(table, 0.4, ({ hits }) => {
        struck.push(...hits.filter(({ kind }) => kind === "flipper").map((hit) => hit.index));
        highest = Math.max(highest, where(table)[1]);
        return false;
      });
      expect(table.flipperAngle(2 + index)).toBe(raised);
      expect(highest).toBeGreaterThan(pivot[1] + 8);
      expect(struck).toContain(side);
      expect(struck).not.toContain(side === 0 ? 1 : 0);
      table.dispose();
    }
  });

  it("scores the loop either way round, and not for a ball that turns back", () => {
    const index = summitMachine.tracks.indexOf(loop);
    const last = loop.points.length - 1;
    for (const [end, speed, scores] of [
      [0, 200, [loop.score]],
      [last, 200, [loop.score]],
      [0, 60, []],
      [last, 60, []],
    ] as const) {
      const table = new Table(summitMachine);
      const [x, y] = loop.points[end];
      lift(table, [x, y - 1], DECK_HEIGHT);
      throwBall(table, [0, speed]);
      const scored: number[] = [];
      let entered = false;
      run(table, 1.5, ({ hits }) => {
        scored.push(
          ...hits.filter((hit) => hit.kind === "track" && hit.index === index).map((h) => h.score),
        );
        const [, up] = where(table);
        entered ||= up > y + 0.5;
        return entered && up < y - 0.5;
      });
      expect(entered).toBe(true);
      expect(scored, `from end ${end} at ${speed}`).toEqual(scores);
      expect(height(table)).toBeCloseTo(DECK_HEIGHT, 0);
      table.dispose();
    }
  });

  it("drops no ball off the deck beside the loop's ends", () => {
    // Shots from the deck's flippers, at each end's opening and the rails that
    // lead to it.
    const table = new Table(summitMachine);
    for (const side of [0, 1] as const) {
      const from: Point = [side === 0 ? -0.8 : 0.8, 70.3];
      for (let aim = 5; aim <= 9; aim += 0.1) {
        const way: Point = [(side === 0 ? aim : -aim) - from[0], 88 - from[1]];
        const scale = 313 / Math.hypot(way[0], way[1]);
        lift(table, from, DECK_HEIGHT);
        throwBall(table, [way[0] * scale, way[1] * scale]);
        run(table, 0.5, () => {
          if (where(table)[1] > 80) {
            expect(height(table), `aimed at ${aim} from ${from}`).toBeGreaterThan(DECK_HEIGHT - 1);
          }
          return false;
        });
      }
    }
    table.dispose();
  });

  it("scores nothing for a ball that goes down the climb", () => {
    const table = new Table(summitMachine);
    const [x, y] = climb.points[climb.points.length - 1];
    lift(table, [x - 0.6, y], DECK_HEIGHT);
    throwBall(table, [120, 0]);
    const kinds: string[] = [];
    run(table, 3, ({ hits }) => {
      kinds.push(...hits.map(({ kind }) => kind));
      return where(table)[1] < mouth[1] - 1;
    });
    expect(where(table)[1]).toBeLessThan(mouth[1]);
    expect(kinds).not.toContain("track");
    table.dispose();
  });

  it("reports a ball that lands on a deck's flipper by the flipper's side", () => {
    const table = new Table(summitMachine);
    const right = summitMachine.upperFlippers.find(({ side }) => side === 1)!;
    lift(table, [right.pivot[0] - right.length * 0.5, right.pivot[1] + 5], DECK_HEIGHT);
    throwBall(table, [0, -100]);
    const met: number[] = [];
    run(table, 1, ({ hits }) => {
      met.push(...hits.filter(({ kind }) => kind === "flipper").map(({ index }) => index));
      return met.length > 0;
    });
    expect(met).toEqual([1]);
    table.dispose();
  });

  it("counts a ball as raised from the climb's mouth on, before it is high", () => {
    const table = new Table(summitMachine);
    shoot(table, 200);
    expect(table.ballRaised()).toBe(false);
    for (let i = 0; i < 60 && !table.ballRaised(); i++) {
      table.step(STEP);
    }
    expect(table.ballRaised()).toBe(true);
    expect(height(table)).toBeLessThan(1);
    table.dispose();
  });

  it("takes in no ball that passes under a track's end", () => {
    const table = new Table(summitMachine);
    const [x, y, h] = descent.points[descent.points.length - 1];
    expect(h).toBeGreaterThan(2 * ballRadius);
    table.dropBall([x, y - 4], [0, 200]);
    run(table, 0.1, () => {
      expect(height(table)).toBeLessThan(1);
      return false;
    });
    expect(where(table)[1]).toBeGreaterThan(y + 8);
    table.dispose();
  });

  it("takes in no ball that passes beside a track's end", () => {
    // Without the rails that steer a ball into the climb or keep it out.
    const open = { ...summitMachine, rails: summitMachine.rails.filter((r) => r !== climbSides) };
    for (const [off, taken] of [
      [1.2, true],
      [1.9, false],
      [-1.9, false],
    ] as const) {
      const table = new Table(open);
      shoot(table, 200, off);
      let raised = false;
      run(table, 0.12, () => {
        raised ||= table.ballRaised();
        return false;
      });
      expect(raised, `${off} off the middle`).toBe(taken);
      table.dispose();
    }
  });
});

describe("the Nova table", () => {
  /** Put the ball on a flipper at rest, `along` its blade, and flip it. */
  function shoot(table: Table, side: 0 | 1, along: number): void {
    const { pivot, rest } = novaMachine.flippers[side];
    const angle = rest * DEGREES;
    const off = 0.9 + novaMachine.ballRadius;
    const up = side === 0 ? 1 : -1;
    table.setFlipper(side, false);
    run(table, 0.3);
    table.dropBall([
      pivot[0] + along * Math.cos(angle) - up * off * Math.sin(angle),
      pivot[1] + along * Math.sin(angle) + up * off * Math.cos(angle),
    ]);
    table.setFlipper(side, true);
  }

  it("reports a ball thrown at a target once, with its score, and sends it back", () => {
    const table = new Table(novaMachine);
    novaMachine.standUps.forEach(({ from, to, score }, index) => {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const out: Point = [(to[1] - from[1]) / length, -(to[0] - from[0]) / length];
      const at = (away: number): Point => [
        (from[0] + to[0]) / 2 + out[0] * away,
        (from[1] + to[1]) / 2 + out[1] * away,
      ];
      table.dropBall(at(2.6), [-out[0] * 150, -out[1] * 150]);
      const hits: Hit[] = [];
      const targets = () => hits.filter((hit) => hit.kind === "standUp");
      run(table, 0.1, (result) => {
        hits.push(...result.hits.map((hit) => ({ ...hit })));
        return targets().length > 0;
      });
      const met = targets();
      expect(met.map((hit) => [hit.index, hit.score])).toEqual([[index, score]]);
      expect(met[0].impact, `off ${index}`).toBeGreaterThan(100);
      const [vx, vy] = velocity(table);
      expect(vx * out[0] + vy * out[1], `off ${index}`).toBeGreaterThan(20);
    });
    table.dispose();
  });

  it("takes some of the right flipper's shots up the climb, over the deck and back down", () => {
    const table = new Table(novaMachine);
    let up = 0;
    for (let along = 2; along <= 7; along += 0.1) {
      shoot(table, 1, along);
      const tracks: number[] = [];
      run(table, 9, (result) => {
        tracks.push(...result.hits.filter((hit) => hit.kind === "track").map((hit) => hit.index));
        return result.drained || tracks.length === 2;
      });
      if (tracks[0] === 0) {
        up++;
        // Down the wire track, unless it turned back on the deck.
        if (tracks.length === 2) {
          expect(tracks).toEqual([0, 1]);
        }
      }
    }
    expect(up).toBeGreaterThanOrEqual(4);
    table.dispose();
  });

  it("brings a ball off the wire track to the right flipper, clear of the drain", () => {
    const table = new Table(novaMachine);
    const end = novaWire.points[0];
    let landed: number | null = null;
    table.world.forEachRigidBody((body) => {
      if (body.isDynamic()) {
        body.setTranslation(
          { x: end[0] + 0.3, y: end[2] + novaMachine.ballRadius, z: -end[1] - 0.2 },
          true,
        );
        body.setLinvel({ x: -60, y: 0, z: 40 }, true);
      }
    });
    run(table, 8, (result) => {
      const [x, y] = where(table);
      if (landed === null && y < 14) {
        landed = x;
      }
      return result.drained || landed !== null;
    });
    expect(landed).toBeGreaterThan(3.8);
    expect(landed).toBeLessThan(11);
    table.dispose();
  });

  it("drains a ball put down anywhere on its deck", () => {
    const table = new Table(novaMachine);
    const stuck: string[] = [];
    for (let x = -10.9; x <= -6.5; x += 0.75) {
      for (let y = 98; y <= 106.5; y += 0.85) {
        const clear = novaMachine.rails
          .filter(({ base }) => base)
          .every(({ points }) =>
            points
              .slice(1)
              .every(
                (to, i) =>
                  distanceToRun([x, y], points[i], to) > RAIL_RADIUS + novaMachine.ballRadius,
              ),
          );
        if (!clear || !withinDeck(novaDeck, [x, y])) {
          continue;
        }
        table.dropBall([x, y]);
        table.world.forEachRigidBody((body) => {
          if (body.isDynamic()) {
            body.setTranslation(
              { x, y: NOVA_DECK_HEIGHT + novaMachine.ballRadius + 0.05, z: -y },
              true,
            );
          }
        });
        let drained = false;
        run(table, 45, (result) => {
          drained = result.drained;
          return drained;
        });
        if (!drained) {
          stuck.push(`${x}, ${y} at ${where(table)}`);
        }
      }
    }
    expect(stuck).toEqual([]);
    table.dispose();
  });

  it("sends a shot up the left orbit over to the right, and one up the right into the lanes", () => {
    const table = new Table(novaMachine);
    table.dropBall([-23.6, 88], [0, 320]);
    run(table, 3, () => where(table)[0] > 22);
    expect(where(table)[0]).toBeGreaterThan(22);
    table.dropBall([24, 88], [40, 320]);
    run(table, 3, () => where(table)[1] < 101 && where(table)[0] < 15);
    const [x, y] = where(table);
    expect(y).toBeLessThan(101);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(15);
    table.dispose();
  });
});

describe("the Cascade table's kicker", () => {
  it("steers a ball running down the divider onto the kicker, which sends it across", () => {
    const index = cascadeMachine.slingshots.indexOf(kicker);
    const table = new Table(cascadeMachine);
    // Against the divider's playfield side, above the kicker's ramp,
    // rolling down it.
    const start = 66;
    table.dropBall([LANE_INNER - 0.4 - cascadeMachine.ballRadius - 0.05, start], [0, -40]);
    let highest = start;
    let across = 0;
    run(table, 1.5, (result) => {
      for (const hit of result.hits) {
        if (hit.kind === "slingshot" && hit.index === index) {
          across = velocity(table)[0];
          return true;
        }
      }
      highest = Math.max(highest, where(table)[1]);
      return false;
    });
    // Kicked by the face, leftwards at the kick, without first bouncing
    // back up the table off a corner.
    expect(across).toBeLessThan(-kicker.kick / 2);
    expect(highest).toBeLessThanOrEqual(start + 0.1);
    table.dispose();
  });
});

describe("a nudge under Rapier", () => {
  it("turns the ball the way it shoves, once, and says so", () => {
    const table = new Table(demoMachine);
    for (const [way, [x, y]] of Object.entries(NUDGES) as [Nudge, Point][]) {
      table.dropBall([0, 40], [10, -20]);
      table.nudge(way);
      expect(velocity(table)[0]).toBeCloseTo(10 + x, 4);
      expect(velocity(table)[1]).toBeCloseTo(-20 + y, 4);
      expect(table.step(STEP).nudged).toBe(way);
      expect(table.step(STEP).nudged).toBeNull();
    }
    table.dispose();
  });

  it("saves a ball falling between the flippers, given in time", () => {
    /** Whether a ball down the middle, nudged at `at`, meets a flipper. */
    const saved = (at: number | null) => {
      const table = new Table(demoMachine);
      table.dropBall([0, 45], [0, -60]);
      let nudged = at === null;
      let met = false;
      run(table, 3, (result) => {
        if (!nudged && where(table)[1] < (at ?? 0)) {
          nudged = true;
          table.nudge("left");
        }
        met ||= result.hits.some((hit) => hit.kind === "flipper");
        return met || result.drained;
      });
      table.dispose();
      return met;
    };
    expect(saved(null)).toBe(false);
    expect(saved(30)).toBe(true);
  });

  it("leaves a ball in a track to roll on as it was", () => {
    /** How many steps a ball takes up the climb, nudged on the way or not. */
    const climbed = (nudge: boolean) => {
      const table = new Table(summitMachine);
      const [[x, y], [nextX, nextY]] = climb.points;
      const reach = Math.hypot(nextX - x, nextY - y);
      const way: Point = [(nextX - x) / reach, (nextY - y) / reach];
      table.dropBall([x - way[0] * 2, y - way[1] * 2], [way[0] * 330, way[1] * 330]);
      let out = false;
      let nudged = !nudge;
      let steps = 0;
      // Step by step, since the nudge would change the time by a few only.
      while (!out && steps < 3 / STEP) {
        steps += 1;
        out = table.step(STEP).hits.some((hit) => hit.kind === "track");
        if (!nudged && table.ballRaised()) {
          nudged = true;
          table.nudge("up");
        }
      }
      table.dispose();
      expect(out && nudged).toBe(true);
      return steps;
    };
    expect(climbed(true)).toBe(climbed(false));
  });
});

describe("the coins and drones the table is given", () => {
  const target = (kind: Target["kind"], at: [number, number], kick = 0): Target => ({
    kind,
    at,
    radius: 1.5,
    score: 200,
    kick,
    live: true,
  });
  /** Throw the ball up the middle past `targets`, and keep the hits on them. */
  const shoot = (table: Table, targets: Target[], from: Point, up: number) => {
    table.setTargets(targets);
    table.dropBall(from, [0, up]);
    const hits: { kind: Hit["kind"]; index: number; score: number }[] = [];
    run(table, 0.5, (result) => {
      for (const { kind, index, score } of result.hits) {
        if (kind === "coin" || kind === "drone") {
          hits.push({ kind, index, score });
        }
      }
      return false;
    });
    return hits;
  };

  it("lets the ball through a coin, reports it once with its score, and puts it out", () => {
    // Fast enough to cross the coin within one frame.
    for (const up of [80, 400]) {
      const table = new Table(demoMachine);
      const far = target("coin", [12, 40]);
      const coin = target("coin", [0, 35]);
      expect(shoot(table, [far, coin], [0, 30], up)).toEqual([
        { kind: "coin", index: 1, score: 200 },
      ]);
      expect([far.live, coin.live]).toEqual([true, false]);
      table.dispose();
    }
  });

  it("does not slow the ball for a coin, and throws it back off a drone", () => {
    const table = new Table(demoMachine);
    table.setTargets([target("coin", [0, 35])]);
    table.dropBall([0, 30], [0, 200]);
    run(table, 0.05);
    expect(velocity(table)[1]).toBeGreaterThan(180);
    table.setTargets([target("drone", [0, 35], 120)]);
    table.dropBall([0, 30], [0, 200]);
    run(table, 0.05);
    expect(velocity(table)[1]).toBeLessThan(-110);
    table.dispose();
  });

  it("meets none that is not live", () => {
    const table = new Table(demoMachine);
    const gone = { ...target("drone", [0, 35], 120), live: false };
    expect(shoot(table, [gone], [0, 30], 200)).toEqual([]);
    table.dispose();
  });

  it("meets none under a ball on a deck or in a track", () => {
    const table = new Table(summitMachine);
    // All along the climb, and under the deck's middle where it comes out.
    const under = climb.points.slice(1).map(([x, y]) => target("coin", [x, y]));
    table.setTargets(under);
    const [[x, y]] = climb.points;
    table.dropBall([x - 0.8, y - 3], [90, 260]);
    let up = false;
    const met: number[] = [];
    run(table, 3, (result) => {
      met.push(...result.hits.filter(({ kind }) => kind === "coin").map(({ index }) => index));
      up ||= result.hits.some(({ kind }) => kind === "track");
      return up;
    });
    expect(up).toBe(true);
    expect(met).toEqual([]);
    table.dispose();
  });
});
