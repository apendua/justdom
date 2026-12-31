import { describe, expect, it } from "vitest";
import type * as THREE from "three";
import { demoMachine } from "./test/demo.ts";
import type { BallPose, Hit, StepResult } from "./physics/table.ts";
import {
  BUMPER,
  COIL,
  COIN,
  createFeedback,
  DRAIN,
  DRONE,
  LOUD_IMPACT,
  NUDGE,
  PLUNGER,
  QUIET_IMPACT,
  SLINGSHOT,
  STRIKE,
  strengthOf,
  TILT,
  TRACK_RING,
} from "./feedback.ts";

/**
 * The feedback against stand-ins: sounds that record what was played where
 * and how loud, and a session whose controllers record every pulse. The
 * machine is the demo's drawing, and every hit has the ball at one spot.
 */

const BALL: BallPose = { x: 3, y: 1.35, z: -40 };

function setup(rumble = 1) {
  const played: string[] = [];
  const sound =
    (name: string) =>
    (at: THREE.Vector3, loudness = 1) =>
      played.push(`${name} ${at.x} ${at.y} ${at.z} ${loudness.toFixed(2)}`);
  const sounds = {
    flipper: sound("flipper"),
    bumper: sound("bumper"),
    slingshot: sound("slingshot"),
    post: sound("post"),
    knock: sound("knock"),
    rail: sound("rail"),
    coin: sound("coin"),
    drone: sound("drone"),
    plunger: sound("plunger"),
    drain: sound("drain"),
    nudge: sound("nudge"),
    tilt: sound("tilt"),
  };
  const settings = { rumble };
  const feedback = createFeedback(demoMachine, sounds, settings);

  const felt: string[] = [];
  const hand = (handedness: XRHandedness) =>
    ({
      handedness,
      gamepad: {
        hapticActuators: [
          {
            playEffect: (_type: string, effect: { duration: number; strongMagnitude: number }) => {
              felt.push(`${handedness} ${effect.duration} ${effect.strongMagnitude.toFixed(3)}`);
              return Promise.resolve();
            },
          },
        ],
      },
    }) as unknown as XRInputSource;
  // A tracked hand has no gamepad, and so nothing to feel with.
  const trackedHand = { handedness: "left" } as unknown as XRInputSource;
  const session = {
    inputSources: [hand("left"), hand("right"), trackedHand],
  } as unknown as XRSession;
  return { feedback, played, felt, session, settings };
}

function result(overrides: Partial<StepResult> = {}): StepResult {
  return {
    hits: [],
    drained: false,
    flippers: [null, null],
    launched: null,
    nudged: null,
    ...overrides,
  };
}

function hit(kind: Hit["kind"], index: number, impact: number): Hit {
  return { kind, index, score: 0, impact, ball: { ...BALL } };
}

describe("strengthOf", () => {
  it("is nothing below the quiet impact, grows with it, and stops at full", () => {
    expect(strengthOf(QUIET_IMPACT - 1)).toBe(0);
    expect(strengthOf(LOUD_IMPACT / 2)).toBeCloseTo(0.5);
    expect(strengthOf(LOUD_IMPACT * 3)).toBe(1);
  });
});

describe("the feedback of a frame", () => {
  it("clacks a flipper's coil at its pivot, and clicks the hand on its side as it goes up", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(result({ flippers: ["up", null] }), session);
    feedback.frame(result({ flippers: [null, "down"] }), session);
    const [left, right] = demoMachine.flippers;
    const r = demoMachine.ballRadius;
    expect(played).toEqual([
      `flipper ${left.pivot[0]} ${r} ${-left.pivot[1]} 1.00`,
      `flipper ${right.pivot[0]} ${r} ${-right.pivot[1]} 0.40`,
    ]);
    expect(felt).toEqual([`left ${COIL.duration} ${COIL.strongMagnitude.toFixed(3)}`]);
  });

  it("strikes the hand on the flipper's side as hard as the ball was met, and knocks at the ball", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(result({ hits: [hit("flipper", 1, LOUD_IMPACT / 2)] }), session);
    expect(played).toEqual([`knock ${BALL.x} ${BALL.y} ${BALL.z} 0.50`]);
    expect(felt).toEqual([`right ${STRIKE.duration} ${(STRIKE.strongMagnitude / 2).toFixed(3)}`]);
  });

  it("rings the rail where the ball comes off a track", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(result({ hits: [hit("track", 0, 0)] }), session);
    expect(played).toEqual([`rail ${BALL.x} ${BALL.y} ${BALL.z} ${TRACK_RING.toFixed(2)}`]);
    expect(felt).toEqual([]);
  });

  it("makes no noise and no pulse for a contact softer than the quiet impact", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(
      result({
        hits: [
          hit("wall", 2, 0.3),
          hit("flipper", 0, 1),
          hit("post", 0, QUIET_IMPACT - 1),
          hit("rail", 0, QUIET_IMPACT - 1),
          hit("slingshotSide", 1, QUIET_IMPACT - 1),
        ],
      }),
      session,
    );
    expect(played).toEqual([]);
    expect(felt).toEqual([]);
  });

  it("shakes both hands for a bumper, the plunger's shot and the drain", () => {
    const { feedback, played, felt, session } = setup();
    const [bumper] = demoMachine.bumpers;
    feedback.frame(
      result({ hits: [{ kind: "bumper", index: 0, score: 100, impact: 0, ball: { ...BALL } }] }),
      session,
    );
    feedback.frame(result({ launched: 0.5 }), session);
    feedback.frame(result({ drained: true }), session);
    const r = demoMachine.ballRadius;
    const [laneX, laneY] = demoMachine.plunger.rest;
    expect(played).toEqual([
      `bumper ${bumper.at[0]} ${r} ${-bumper.at[1]} 1.00`,
      `plunger ${laneX} ${r} ${-laneY} 0.70`,
      `drain 0 ${r} ${-demoMachine.drain} 1.00`,
    ]);
    const both = (duration: number, magnitude: number) => [
      `left ${duration} ${magnitude.toFixed(3)}`,
      `right ${duration} ${magnitude.toFixed(3)}`,
    ];
    expect(felt).toEqual([
      ...both(BUMPER.duration, BUMPER.strongMagnitude),
      ...both(PLUNGER.duration, PLUNGER.strongMagnitude / 2),
      ...both(DRAIN.duration, DRAIN.strongMagnitude),
    ]);
  });

  it("thumps for a nudge and buzzes for a tilt, in both hands", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(result({ nudged: "left" }), session);
    feedback.tilt(session);
    const middle = `0 ${demoMachine.ballRadius} ${-demoMachine.length / 2} 1.00`;
    expect(played).toEqual([`nudge ${middle}`, `tilt ${middle}`]);
    expect(felt).toEqual([
      `left ${NUDGE.duration} ${NUDGE.strongMagnitude.toFixed(3)}`,
      `right ${NUDGE.duration} ${NUDGE.strongMagnitude.toFixed(3)}`,
      `left ${TILT.duration} ${TILT.strongMagnitude.toFixed(3)}`,
      `right ${TILT.duration} ${TILT.strongMagnitude.toFixed(3)}`,
    ]);
  });

  it("snaps a slingshot's kick at its face's middle, at full, and shakes both hands", () => {
    const { feedback, played, felt, session } = setup();
    const [, slingshot] = demoMachine.slingshots;
    feedback.frame(
      result({ hits: [{ kind: "slingshot", index: 1, score: 10, impact: 0, ball: { ...BALL } }] }),
      session,
    );
    const r = demoMachine.ballRadius;
    const x = (slingshot.from[0] + slingshot.to[0]) / 2;
    const y = (slingshot.from[1] + slingshot.to[1]) / 2;
    expect(played).toEqual([`slingshot ${x} ${r} ${-y} 1.00`]);
    expect(felt).toEqual([
      `left ${SLINGSHOT.duration} ${SLINGSHOT.strongMagnitude.toFixed(3)}`,
      `right ${SLINGSHOT.duration} ${SLINGSHOT.strongMagnitude.toFixed(3)}`,
    ]);
  });

  it("rings a coin and crashes a drone where the ball met them, in both hands", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(result({ hits: [hit("coin", 0, 0), hit("drone", 4, 0)] }), session);
    const at = `${BALL.x} ${BALL.y} ${BALL.z}`;
    expect(played).toEqual([`coin ${at} 1.00`, `drone ${at} 1.00`]);
    const pulse = ({ duration, strongMagnitude }: typeof COIN) =>
      `${duration} ${strongMagnitude.toFixed(3)}`;
    expect(felt).toEqual([
      `left ${pulse(COIN)}`,
      `right ${pulse(COIN)}`,
      `left ${pulse(DRONE)}`,
      `right ${pulse(DRONE)}`,
    ]);
  });

  it("thuds a slingshot's rubber like a post and rings a rail and a flap, as loud as the impact, felt in neither hand", () => {
    const { feedback, played, felt, session } = setup();
    feedback.frame(
      result({
        hits: [
          hit("slingshotSide", 0, LOUD_IMPACT / 2),
          hit("rail", 2, LOUD_IMPACT / 4),
          hit("gate", 0, LOUD_IMPACT),
        ],
      }),
      session,
    );
    expect(played).toEqual([
      `post ${BALL.x} ${BALL.y} ${BALL.z} 0.50`,
      `rail ${BALL.x} ${BALL.y} ${BALL.z} 0.25`,
      `rail ${BALL.x} ${BALL.y} ${BALL.z} 1.00`,
    ]);
    expect(felt).toEqual([]);
  });

  it("scales every pulse by the Rumble setting, read as it plays, and plays none at nought", () => {
    const { feedback, felt, session, settings } = setup(0.5);
    feedback.frame(result({ drained: true }), session);
    settings.rumble = 0;
    feedback.frame(result({ drained: true }), session);
    expect(felt).toEqual([
      `left ${DRAIN.duration} ${(DRAIN.strongMagnitude / 2).toFixed(3)}`,
      `right ${DRAIN.duration} ${(DRAIN.strongMagnitude / 2).toFixed(3)}`,
    ]);
  });

  it("still sounds on the page, where there is no session to feel it", () => {
    const { feedback, played, felt } = setup();
    feedback.frame(result({ flippers: ["up", "up"], drained: true }), null);
    expect(played).toHaveLength(3);
    expect(felt).toEqual([]);
  });
});
