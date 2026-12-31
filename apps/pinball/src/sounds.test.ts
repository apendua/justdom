import { describe, expect, it } from "vitest";
import {
  createBumperWaveform,
  createCoinWaveform,
  createDrainWaveform,
  createDroneWaveform,
  createFlipperWaveform,
  createNudgeWaveform,
  createPlungerWaveform,
  createPostWaveform,
  createRailWaveform,
  createSlingshotWaveform,
  createTiltWaveform,
} from "./sounds.ts";

/**
 * The machine's noises as numbers: each one starts and ends at silence, so
 * it cannot pop, peaks at exactly one, so the voice's volume is the whole
 * of its loudness, and lasts about as long as what it is the noise of.
 */
const waveforms = {
  flipper: [createFlipperWaveform, 0.09],
  bumper: [createBumperWaveform, 0.2],
  slingshot: [createSlingshotWaveform, 0.12],
  rail: [createRailWaveform, 0.15],
  post: [createPostWaveform, 0.09],
  coin: [createCoinWaveform, 0.3],
  drone: [createDroneWaveform, 0.45],
  plunger: [createPlungerWaveform, 0.3],
  drain: [createDrainWaveform, 0.8],
  nudge: [createNudgeWaveform, 0.16],
  tilt: [createTiltWaveform, 0.6],
} as const;

describe("the machine's noises", () => {
  for (const [name, [create, seconds]] of Object.entries(waveforms)) {
    it(`makes the ${name} ${seconds} s long, from silence to silence, peaking at one`, () => {
      const samples = create(48000);
      expect(samples.length).toBe(Math.round(seconds * 48000));
      expect(samples[0]).toBe(0);
      expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.01);
      let peak = 0;
      for (const sample of samples) {
        peak = Math.max(peak, Math.abs(sample));
      }
      expect(peak).toBe(1);
    });
  }
});
