import * as THREE from "three";
import { type HapticEffect, playHaptic, playHapticAll } from "justdom-three";
import type { Machine, Point } from "./machine/types.ts";
import type { BallPose, Side, StepResult } from "./physics/table.ts";
import type { Settings } from "./settings.ts";
import type { Sounds } from "./sounds.ts";

/**
 * What the player hears and feels of a frame: the events a step of the table
 * reports, turned into the machine's noises and into pulses of the
 * controllers' motors. The table says what happened; this is the one place
 * that says what each event sounds and feels like, so the keys, the deck and
 * the controllers all get the same machine.
 *
 * The rule for the hands: a flipper is felt in the hand on its side, which is
 * the hand whose trigger works it, when its coil fires and when its blade
 * strikes the ball; what shakes the whole cabinet, a bumper, a slingshot, the
 * plunger's shot, the drain, a nudge and a tilt, is felt in both, and so are a
 * coin and a drone. A hand with no motors, a tracked hand or the page's mouse,
 * feels nothing, and neither does anything outside a session.
 *
 * How hard a post, a wall, a rail, a flap, a flipper or a slingshot's side met
 * the ball decides how loud its noise is and how hard the hand is struck; such
 * a contact softer than `QUIET_IMPACT`, the ball settling against a wall it is
 * already beside, is not heard at all. A pop bumper and a slingshot's face are
 * coils that fire whenever they are touched, so they sound at full however
 * lightly the ball came. The Volume and Rumble settings scale everything on
 * top. A contact sounds from where the ball was on the step the table reported
 * it, which it reports with the hit.
 *
 * It runs once a frame in the render loop, so it allocates nothing of its
 * own: a sound's position and a pulse's magnitudes are written into one
 * scratch object each.
 */

/** Below this, in centimetres a second of change, a contact makes no noise. */
export const QUIET_IMPACT = 15;

/** At this, in centimetres a second of change, a contact is at its loudest. */
export const LOUD_IMPACT = 300;

/** The coil firing under the hand: a short, firm click. */
export const COIL: HapticEffect = { duration: 25, strongMagnitude: 0.35, weakMagnitude: 0.5 };

/** The blade meeting the ball, at its hardest. */
export const STRIKE: HapticEffect = { duration: 45, strongMagnitude: 0.8, weakMagnitude: 0.6 };

/** A pop bumper firing, through the cabinet. */
export const BUMPER: HapticEffect = { duration: 30, strongMagnitude: 0.3, weakMagnitude: 0.15 };

/**
 * A slingshot kicking, through the cabinet: shorter and sharper than a
 * bumper's.
 */
export const SLINGSHOT: HapticEffect = { duration: 20, strongMagnitude: 0.25, weakMagnitude: 0.3 };

/** A coin picked up: a tick. */
export const COIN: HapticEffect = { duration: 15, strongMagnitude: 0, weakMagnitude: 0.4 };

/** A bank of targets finished, through the cabinet. */
export const BANK: HapticEffect = { duration: 60, strongMagnitude: 0.3, weakMagnitude: 0.5 };

/** A drone destroyed, through the cabinet: longer than a bumper's. */
export const DRONE: HapticEffect = { duration: 90, strongMagnitude: 0.6, weakMagnitude: 0.4 };

/** The plunger's shot at full strength. */
export const PLUNGER: HapticEffect = { duration: 80, strongMagnitude: 0.9, weakMagnitude: 0.4 };

/** The ball lost: a long, low rumble. */
export const DRAIN: HapticEffect = { duration: 350, strongMagnitude: 0.6, weakMagnitude: 0.1 };

/** The cabinet shoved: a push back against the hands. */
export const NUDGE: HapticEffect = { duration: 60, strongMagnitude: 0.6, weakMagnitude: 0.2 };

/** The table tilted: a hard buzz. */
export const TILT: HapticEffect = { duration: 500, strongMagnitude: 0.8, weakMagnitude: 0.8 };

/** How loudly a track rings as the ball rolls off the end of it. */
export const TRACK_RING = 0.7;

export interface Feedback {
  /**
   * Sound and pulse what one frame's step reported, `session` being the one
   * presenting, or null on the page.
   */
  frame(result: StepResult, session: XRSession | null): void;
  /** Sound and pulse a bank of targets finished, by the last one hit. */
  bank(standUp: number, session: XRSession | null): void;
  /** Sound and pulse the table's tilt, once, as it happens. */
  tilt(session: XRSession | null): void;
}

/** How loud, or how hard, a contact of `impact` is, from 0 to 1. */
export function strengthOf(impact: number): number {
  if (impact < QUIET_IMPACT) {
    return 0;
  }
  return Math.min(1, impact / LOUD_IMPACT);
}

export function createFeedback(
  machine: Machine,
  sounds: Omit<Sounds, "object">,
  settings: Pick<Settings, "rumble">,
): Feedback {
  const at = new THREE.Vector3();
  const pulse: HapticEffect = { duration: 0, strongMagnitude: 0, weakMagnitude: 0 };

  /** A point of the drawing, on the level `base` up, in the table's frame. */
  const onLevel = ([x, y]: Point, base = 0): THREE.Vector3 =>
    at.set(x, base + machine.ballRadius, -y);

  const where = (ball: BallPose): THREE.Vector3 => at.set(ball.x, ball.y, ball.z);

  /** Where the cabinet's own noises come from. */
  const middleOfTable: Point = [0, machine.length / 2];

  /** The middle of a run of the drawing, written into one scratch point. */
  const middle: [number, number] = [0, 0];
  const midpoint = (from: Point, to: Point): Point => {
    middle[0] = (from[0] + to[0]) / 2;
    middle[1] = (from[1] + to[1]) / 2;
    return middle;
  };

  /**
   * Play `effect`, at `strength` of itself and the Rumble setting, on the hand
   * on `side`, or on every hand for `"both"`.
   */
  const feel = (
    session: XRSession | null,
    hands: Side | "both",
    effect: HapticEffect,
    strength: number,
  ): void => {
    const scale = strength * settings.rumble;
    if (!session || !(scale > 0)) {
      return;
    }
    pulse.duration = effect.duration;
    pulse.strongMagnitude = Math.min(1, effect.strongMagnitude * scale);
    pulse.weakMagnitude = Math.min(1, effect.weakMagnitude * scale);
    if (hands === "both") {
      playHapticAll(session, pulse);
      return;
    }
    const handedness = hands === 0 ? "left" : "right";
    const sources = session.inputSources;
    for (let i = 0; i < sources.length; i++) {
      if (sources[i].handedness === handedness) {
        playHaptic(sources[i], pulse);
      }
    }
  };

  return {
    bank(standUp, session) {
      const { from, to } = machine.standUps[standUp];
      sounds.coin(onLevel(midpoint(from, to)));
      feel(session, "both", BANK, 1);
    },
    frame(result, session) {
      for (let i = 0; i < result.flippers.length; i++) {
        const move = result.flippers[i];
        if (move !== null) {
          // Letting go is the coil's spring returning it: softer, and not
          // worth the hand's attention.
          sounds.flipper(onLevel(machine.flippers[i].pivot), move === "up" ? 1 : 0.4);
          if (move === "up") {
            feel(session, i as Side, COIL, 1);
          }
        }
      }
      for (let i = 0; i < result.hits.length; i++) {
        const hit = result.hits[i];
        switch (hit.kind) {
          case "bumper":
            sounds.bumper(onLevel(machine.bumpers[hit.index].at, machine.bumpers[hit.index].base));
            feel(session, "both", BUMPER, 1);
            break;
          case "slingshot": {
            const { from, to } = machine.slingshots[hit.index];
            sounds.slingshot(onLevel(midpoint(from, to)));
            feel(session, "both", SLINGSHOT, 1);
            break;
          }
          case "post":
          case "slingshotSide": {
            const strength = strengthOf(hit.impact);
            if (strength > 0) {
              sounds.post(where(hit.ball), strength);
            }
            break;
          }
          case "rail":
          case "gate": {
            const strength = strengthOf(hit.impact);
            if (strength > 0) {
              sounds.rail(where(hit.ball), strength);
            }
            break;
          }
          case "coin":
            sounds.coin(where(hit.ball));
            feel(session, "both", COIN, 1);
            break;
          case "drone":
            sounds.drone(where(hit.ball));
            feel(session, "both", DRONE, 1);
            break;
          case "track":
            sounds.rail(where(hit.ball), TRACK_RING);
            break;
          case "standUp":
          case "wall": {
            const strength = strengthOf(hit.impact);
            if (strength > 0) {
              sounds.knock(where(hit.ball), strength);
            }
            break;
          }
          case "flipper": {
            const strength = strengthOf(hit.impact);
            if (strength > 0) {
              sounds.knock(where(hit.ball), strength);
              feel(session, hit.index as Side, STRIKE, strength);
            }
            break;
          }
        }
      }
      if (result.launched !== null) {
        const strength = result.launched;
        sounds.plunger(onLevel(machine.plunger.rest), 0.4 + 0.6 * strength);
        feel(session, "both", PLUNGER, strength);
      }
      if (result.nudged !== null) {
        sounds.nudge(onLevel(middleOfTable));
        feel(session, "both", NUDGE, 1);
      }
      if (result.drained) {
        sounds.drain(onLevel([0, machine.drain]));
        feel(session, "both", DRAIN, 1);
      }
    },
    tilt(session) {
      sounds.tilt(onLevel(middleOfTable));
      feel(session, "both", TILT, 1);
    },
  };
}
