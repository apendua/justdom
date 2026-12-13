import assert from "node:assert/strict";
import { test } from "node:test";
import { setupJsdom } from "@apendua/jsdom-env";
import { XRSession } from "iwer";
import { pageHud } from "justdom-three/page";
import { hideFrameRate, offerPageHud } from "./emulator.js";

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

test("the dev UI's HUD place is the window's top left corner, over the scene", () => {
  setupJsdom();
  pageHud.set(null);
  offerPageHud();
  const slot = pageHud.get();
  assert.ok(slot, "offered");
  assert.equal(slot.parentElement, document.body);
  assert.equal(slot.style.position, "fixed");
  assert.equal(slot.style.top, "16px");
  assert.equal(slot.style.left, "16px");
  assert.ok(Number(slot.style.zIndex) > 999, "over IWER's canvas");
  assert.equal(slot.style.pointerEvents, "none");
});
