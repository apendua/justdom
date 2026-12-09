import assert from "node:assert/strict";
import { test } from "node:test";
import { XRSession } from "iwer";
import { hideFrameRate } from "./emulator.js";

test("the emulated session reports no frame rate, since its frames do not keep one", () => {
  // IWER reports the device's nominal rate while drawing on the window's
  // animation frames, so a readout taking it at its word charted a 60 Hz
  // monitor against 120. Goes red with the nominal rate left in place.
  const nominal = Object.getOwnPropertyDescriptor(XRSession.prototype, "frameRate");
  const session = Object.create(XRSession.prototype);
  hideFrameRate();
  try {
    assert.equal(session.frameRate, undefined);
    assert.ok(
      Object.getOwnPropertyDescriptor(XRSession.prototype, "supportedFrameRates"),
      "the rates on offer stay, for a request to pick from",
    );
  } finally {
    if (nominal) {
      Object.defineProperty(XRSession.prototype, "frameRate", nominal);
    }
  }
});
