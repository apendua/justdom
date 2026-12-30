/**
 * The machine's noises: a flipper's coil, a pop bumper, a slingshot's kick,
 * a rubber post, the plunger's shot, the ball going down the drain, the
 * steel ball meeting a wall or a flipper's blade, the ball ringing on a
 * steel rail, a coin picked up, a drone destroyed, the cabinet shoved, and the
 * buzz of a tilt.
 *
 * They follow `@apendua/sound`'s click: waveforms written out sample by
 * sample rather than shipped as files, so they cost no request and no
 * decode, and pure functions of the sample rate, so `sounds.test.ts` can
 * assert on them in Node. The ball's knock is the package's click itself.
 * `createSounds` is the three.js half: a pool of positional voices for each
 * noise under one object, which goes in the table's own frame, so a sound
 * asked for at a point of the table is heard from that point in the room.
 */
import * as THREE from "three";
import {
  createClickWaveform,
  createSweepWaveform,
  createVoices,
  type Voices,
} from "@apendua/sound";

/**
 * A flipper's coil firing or letting go: a low thud under the snap of the
 * plunger in the solenoid striking its stop.
 */
export function createFlipperWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 160,
    to: 90,
    duration: 0.09,
    decay: 40,
    edge: 0.6,
    noise: 0.9,
  });
}

/** A pop bumper firing: a bright knock that sinks as its skirt kicks. */
export function createBumperWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 520,
    to: 160,
    duration: 0.2,
    decay: 18,
    edge: 0.4,
    noise: 0.5,
  });
}

/**
 * A slingshot kicking: its coil snapping the rubber out, sharper and
 * shorter than a bumper's pop, and sinking fast.
 */
export function createSlingshotWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 700,
    to: 220,
    duration: 0.12,
    decay: 30,
    edge: 0.5,
    noise: 0.6,
  });
}

/**
 * The steel ball on a steel rail: a short, high ring, nearly level, with
 * little of the rubber's thud or the wood's knock in it.
 */
export function createRailWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 1800,
    to: 1550,
    duration: 0.15,
    decay: 28,
    edge: 0.1,
    noise: 0.15,
  });
}

/** A rubber post: short, dull, and nearly level, a bounce rather than a hit. */
export function createPostWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 380,
    to: 300,
    duration: 0.09,
    decay: 45,
    edge: 0.2,
    noise: 0.3,
  });
}

/** A coin picked up: a clear, high note that rises. */
export function createCoinWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 1200,
    to: 2100,
    duration: 0.3,
    decay: 11,
    edge: 0.25,
    noise: 0,
  });
}

/** A drone destroyed: a crackling crash that drops as its rotors stop. */
export function createDroneWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 900,
    to: 70,
    duration: 0.45,
    decay: 8,
    edge: 0.7,
    noise: 1,
  });
}

/** The plunger let go: the spring's thump as the rod hits the ball. */
export function createPlungerWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 200,
    to: 70,
    duration: 0.3,
    decay: 12,
    edge: 0.5,
    noise: 0.8,
  });
}

/** The cabinet shoved: a dull thump of wood, lower than anything on it. */
export function createNudgeWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 110,
    to: 55,
    duration: 0.16,
    decay: 22,
    edge: 0.3,
    noise: 0.7,
  });
}

/** The table tilted: a harsh, low buzz, held and then cut off. */
export function createTiltWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 150,
    to: 120,
    duration: 0.6,
    decay: 2,
    edge: 0.9,
    noise: 0.2,
  });
}

/** The ball lost down the drain: one long note falling away. */
export function createDrainWaveform(sampleRate: number): Float32Array<ArrayBuffer> {
  return createSweepWaveform(sampleRate, {
    from: 440,
    to: 110,
    duration: 0.8,
    decay: 3,
    edge: 0.3,
    noise: 0,
  });
}

/**
 * Each noise, played at a point in the table's frame, at a loudness from 0
 * to 1 on top of the player's Volume setting.
 */
export interface Sounds {
  /**
   * Holds the voices. It goes in the table's frame, the one the physics
   * reports positions in, so a position read off the table is where it
   * sounds.
   */
  object: THREE.Object3D;
  flipper: Voices["play"];
  bumper: Voices["play"];
  slingshot: Voices["play"];
  /** A rubber post, and a slingshot's rubber where it does not kick. */
  post: Voices["play"];
  /** The ball meeting a wall or a flipper's blade. */
  knock: Voices["play"];
  /** The ball meeting a rail. */
  rail: Voices["play"];
  coin: Voices["play"];
  drone: Voices["play"];
  plunger: Voices["play"];
  drain: Voices["play"];
  /** The cabinet shoved. */
  nudge: Voices["play"];
  /** The table tilted, by a shove too many. */
  tilt: Voices["play"];
}

/**
 * How far off a sound is still at full volume, in the room's metres. The
 * table is a metre long and starts at arm's length, so this is about its
 * near half: a bumper at the far end is quieter than a flipper under the
 * hands without being lost.
 */
const REF_DISTANCE = 0.6;

/** `volume` is the Volume setting, read as each sound is played. */
export function createSounds(listener: THREE.AudioListener, volume: () => number): Sounds {
  const object = new THREE.Group();
  const rate = listener.context.sampleRate;
  const pool = (samples: Float32Array<ArrayBuffer>, loudest: number, voices: number) => {
    const made = createVoices(listener, samples, {
      voices,
      refDistance: REF_DISTANCE,
      volume: loudest,
      gain: volume,
    });
    object.add(made.object);
    return made.play;
  };
  return {
    object,
    flipper: pool(createFlipperWaveform(rate), 0.5, 4),
    bumper: pool(createBumperWaveform(rate), 0.6, 4),
    slingshot: pool(createSlingshotWaveform(rate), 0.55, 2),
    post: pool(createPostWaveform(rate), 0.5, 2),
    knock: pool(createClickWaveform(rate), 0.4, 4),
    rail: pool(createRailWaveform(rate), 0.3, 4),
    coin: pool(createCoinWaveform(rate), 0.35, 2),
    drone: pool(createDroneWaveform(rate), 0.6, 2),
    plunger: pool(createPlungerWaveform(rate), 0.6, 1),
    drain: pool(createDrainWaveform(rate), 0.45, 1),
    nudge: pool(createNudgeWaveform(rate), 0.6, 2),
    tilt: pool(createTiltWaveform(rate), 0.5, 1),
  };
}
