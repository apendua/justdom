/**
 * The two frame sources a test of a sampler steps by hand: the frames the
 * sampler asks its panel for, and the page's own rendering step. Their own
 * module, apart from `portalHarness.js` of `justdom-three`, since that one
 * installs a frame queue of its own.
 */
import assert from "node:assert/strict";

/**
 * A frame source the test steps by hand, standing in for the renderer's
 * loop. `running` is the observable contract: the clock must hold frames
 * while anything animates and let go the moment nothing does.
 */
export function fakeFrames() {
  /** @type {(() => void) | null} */
  let tick = null;
  return {
    /** @param {() => void} callback */
    requestFrames: (callback) => {
      tick = callback;
      return () => {
        tick = null;
      };
    },
    step: () => {
      assert.ok(tick, "expected the clock to be holding frames");
      tick();
    },
    get running() {
      return tick !== null;
    },
  };
}

/**
 * The rendering step, as a thing a test can decide to run or not to run: the
 * detector asks for a frame and reads whether it was ever given one, so a
 * queue that gets drained is a document being rendered and one that does not
 * is a page behind a headset. There is no `requestAnimationFrame` under the
 * test runner, which is why this can simply be installed.
 */
export function renderingStep() {
  /** @type {FrameRequestCallback[]} */
  let queue = [];
  Object.defineProperty(globalThis, "requestAnimationFrame", {
    configurable: true,
    value: /** @param {FrameRequestCallback} callback */ (callback) => queue.push(callback),
  });
  return {
    run(time = 0) {
      const due = queue;
      queue = [];
      for (const callback of due) {
        callback(time);
      }
    },
    restore() {
      Reflect.deleteProperty(globalThis, "requestAnimationFrame");
    },
  };
}

/** How long the detector waits for a frame before calling the step stopped. */
export const PAST_THE_TIMEOUT = 400;
