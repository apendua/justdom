import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { watchAncestorAnimations } from "./ancestorAnimations.js";
import { resetRenderingUpdatesForTests } from "../renderingUpdates.js";
import { fakeClock } from "../../test/clock.js";
import { fakeFrames, PAST_THE_TIMEOUT, renderingStep } from "../../test/frames.js";
import { syntheticEvent } from "../../test/events.js";

/**
 * @import {MutationBatch} from './animationClock.js';
 */

/**
 * An animation the way `getAnimations()` reports one, moving `property`
 * for `duration` ms. With no `startTime` it is one started where the page
 * is not rendered, which moves only when something moves it.
 *
 * @param {string} property camelCased, as keyframes name it.
 * @param {number} [duration]
 * @param {number | null} [startTime]
 */
function fakeAnimation(property, duration = 1000, startTime = null) {
  return {
    currentTime: 0,
    startTime,
    effect: { getKeyframes: () => [{ [property]: "a" }, { [property]: "b" }] },
    get playState() {
      return this.currentTime >= duration ? "finished" : "running";
    },
    pending: false,
  };
}

/**
 * A wrapper in the document with `panels` roots in it, each followed by a
 * watcher of its own, and the animations the wrapper reports.
 *
 * @param {{ panels?: number, held?: () => boolean }} [options]
 */
function setup({ panels = 1, held } = {}) {
  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);
  /** @type {ReturnType<typeof fakeAnimation>[]} */
  let animations = [];
  let looks = 0;
  Object.assign(wrapper, {
    getAnimations: () => {
      looks += 1;
      return animations.filter((animation) => animation.playState !== "finished");
    },
  });
  const watched = Array.from({ length: panels }, () => {
    const root = document.createElement("div");
    wrapper.appendChild(root);
    /** @type {MutationBatch[][]} */
    const emitted = [];
    const frames = fakeFrames();
    const watcher = watchAncestorAnimations(
      root,
      (batches) => emitted.push(batches),
      frames.requestFrames,
      { held },
    );
    return { root, emitted, frames, watcher };
  });
  return {
    wrapper,
    watched,
    ...watched[0],
    /** @param {ReturnType<typeof fakeAnimation>[]} next */
    run: (next) => {
      animations = next;
    },
    looks: () => looks,
    cleanup: () => {
      for (const { watcher } of watched) {
        watcher.stop();
      }
      wrapper.remove();
    },
  };
}

/**
 * What a sample asked for, as text: each batch's types, and its targets
 * as "root" or "all".
 *
 * @param {MutationBatch[]} batches
 * @param {Element} root
 * @returns {string[]}
 */
function shape(batches, root) {
  return batches.map(({ types, targets }) => {
    const reach = targets === null ? "all" : [...targets].every((node) => node === root) && "root";
    return `${[...types].join("+")}:${reach}`;
  });
}

/**
 * Run `body` on a page that is not rendered: the rendering step never
 * runs, and real time is the test's to move.
 *
 * @param {(time: ReturnType<typeof fakeClock>) => void} body
 */
function withStalledClocks(body) {
  const time = fakeClock();
  const step = renderingStep();
  resetRenderingUpdatesForTests();
  Object.defineProperty(document, "timeline", {
    configurable: true,
    value: { currentTime: 500 },
  });
  try {
    body(time);
  } finally {
    time.restore();
    step.restore();
    resetRenderingUpdatesForTests();
  }
}

describe("watchAncestorAnimations", () => {
  test("samples the root while an ancestor moves a colour, and once more when it ends", () => {
    const { root, emitted, frames, watcher, run, cleanup } = setup();
    try {
      assert.equal(frames.running, false);
      const fade = fakeAnimation("color");
      run([fade]);
      watcher.look();
      assert.equal(frames.running, true);

      frames.step();
      frames.step();
      assert.equal(emitted.length, 2, "a sample per frame");
      assert.deepEqual(shape(emitted[0], root), ["animated:root"]);

      // Ended: the colour has landed, and no later frame will read it.
      fade.currentTime = 1000;
      frames.step();
      assert.equal(emitted.length, 3, "one last sample");
      assert.deepEqual(shape(emitted[2], root), ["animated:root"]);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("a look that finds nothing holds one frame, which looks again", () => {
    const { emitted, frames, watcher, looks, cleanup } = setup();
    try {
      watcher.look();
      assert.equal(looks(), 1);
      assert.equal(frames.running, true);
      frames.step();
      assert.equal(looks(), 2);
      assert.equal(frames.running, false);
      assert.deepEqual(emitted, []);
    } finally {
      cleanup();
    }
  });

  test("the frame after a look finds what the look was too early for", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    try {
      watcher.look();
      run([fakeAnimation("color")]);
      frames.step();
      assert.equal(emitted.length, 1);
      assert.equal(frames.running, true);
    } finally {
      cleanup();
    }
  });

  test("an animation of nothing a panel inherits is not followed", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    try {
      run([fakeAnimation("backgroundColor"), fakeAnimation("transform")]);
      watcher.look();
      frames.step();
      assert.deepEqual(emitted, []);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("a layout property re-measures everything as well", () => {
    const { root, emitted, frames, watcher, run, cleanup } = setup();
    try {
      // Beside a colour, whichever comes first.
      run([fakeAnimation("color"), fakeAnimation("fontSize"), fakeAnimation("color")]);
      watcher.look();
      frames.step();
      assert.deepEqual(shape(emitted[0], root), ["animated:root", "reflow:all"]);
    } finally {
      cleanup();
    }
  });

  test("an event from an ancestor asks for a look, and one from elsewhere does not", () => {
    const { wrapper, root, frames, run, looks, cleanup } = setup();
    try {
      run([fakeAnimation("color")]);
      root.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), 0, "from inside the panel, which is the clock's");
      assert.equal(frames.running, false);

      wrapper.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), 1);
      assert.equal(frames.running, true);
    } finally {
      cleanup();
    }
  });

  test("a held panel announces no sample, and the end all the same", () => {
    let held = true;
    const { emitted, frames, watcher, run, cleanup } = setup({ held: () => held });
    try {
      const fade = fakeAnimation("color");
      run([fade]);
      watcher.look();
      frames.step();
      assert.deepEqual(emitted, [], "held");
      held = false;
      frames.step();
      assert.equal(emitted.length, 1, "let go");
      held = true;
      fade.currentTime = 1000;
      frames.step();
      assert.equal(emitted.length, 2, "the end, held or not");
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });

  test("stopping lets the frames go and stops listening", () => {
    const { wrapper, emitted, frames, watcher, run, looks, cleanup } = setup();
    try {
      run([fakeAnimation("color")]);
      watcher.look();
      frames.step();
      watcher.stop();
      assert.equal(frames.running, false);
      assert.equal(emitted.length, 1, "no last sample for a panel going away");
      const before = looks();
      wrapper.dispatchEvent(syntheticEvent("transitionrun", { propertyName: "color" }));
      assert.equal(looks(), before);
      assert.equal(frames.running, false);
    } finally {
      cleanup();
    }
  });
});

describe("watchAncestorAnimations where the page is not rendered", () => {
  test("moves an animation by the time that passed, once for every panel under it", () => {
    const { watched, run, cleanup } = setup({ panels: 3 });
    withStalledClocks((time) => {
      try {
        const fade = fakeAnimation("color", 100);
        run([fade]);
        const frame = () => {
          for (const { frames } of watched) {
            frames.step();
          }
        };
        for (const { watcher } of watched) {
          watcher.look();
        }
        // The frame request has only just gone in: not a stopped page yet.
        time.set(16);
        frame();
        assert.equal(fade.currentTime, 0);
        // Stopped. The first frame to see the animation opens its account.
        time.set(PAST_THE_TIMEOUT);
        frame();
        assert.equal(fade.currentTime, 0);
        time.set(PAST_THE_TIMEOUT + 16);
        frame();
        assert.equal(fade.currentTime, 16, "16 ms, not 16 for each of three panels");
        time.set(PAST_THE_TIMEOUT + 48);
        frame();
        assert.equal(fade.currentTime, 48);

        // Carried past its end by the first panel's frame, and every
        // panel says so.
        time.set(PAST_THE_TIMEOUT + 216);
        frame();
        assert.equal(fade.playState, "finished");
        for (const { emitted, frames } of watched) {
          assert.equal(emitted.length, 5, "four samples and the end");
          assert.equal(frames.running, false);
        }
      } finally {
        cleanup();
      }
    });
  });

  test("moves what the panel does not inherit too, so that it ends", () => {
    const { emitted, frames, watcher, run, cleanup } = setup();
    withStalledClocks((time) => {
      try {
        const background = fakeAnimation("backgroundColor", 1000);
        run([fakeAnimation("color", 1000), background]);
        watcher.look();
        // The frame that puts the detector's request in, then one long
        // enough after it that no rendering step can be coming.
        time.set(16);
        frames.step();
        time.set(PAST_THE_TIMEOUT);
        frames.step();
        time.set(PAST_THE_TIMEOUT + 16);
        frames.step();
        assert.equal(background.currentTime, 16);
        assert.equal(emitted.length, 3, "and the colour beside it is sampled");
      } finally {
        cleanup();
      }
    });
  });

  test("an animation the timeline carries is moved only by what the timeline did not", () => {
    const { frames, watcher, run, cleanup } = setup();
    withStalledClocks((time) => {
      try {
        const fade = fakeAnimation("color", 1000, 0);
        run([fade]);
        watcher.look();
        // The frame that puts the detector's request in, then one long
        // enough after it that no rendering step can be coming.
        time.set(16);
        frames.step();
        time.set(PAST_THE_TIMEOUT);
        frames.step();
        // 16 ms passed and the timeline covered 10 of them.
        Object.defineProperty(document, "timeline", {
          configurable: true,
          value: { currentTime: 510 },
        });
        time.set(PAST_THE_TIMEOUT + 16);
        frames.step();
        assert.equal(fade.currentTime, 6);
      } finally {
        cleanup();
      }
    });
  });

  test("a held panel moves nothing, and its first frame after makes up the hold", () => {
    let held = true;
    const { frames, watcher, run, cleanup } = setup({ held: () => held });
    withStalledClocks((time) => {
      try {
        const fade = fakeAnimation("color", 1000);
        run([fade]);
        watcher.look();
        // The frame that puts the detector's request in, then one long
        // enough after it that no rendering step can be coming.
        time.set(16);
        frames.step();
        time.set(PAST_THE_TIMEOUT);
        frames.step();
        time.set(PAST_THE_TIMEOUT + 100);
        frames.step();
        assert.equal(fade.currentTime, 0, "held");
        held = false;
        time.set(PAST_THE_TIMEOUT + 116);
        frames.step();
        assert.equal(fade.currentTime, 116);
      } finally {
        cleanup();
      }
    });
  });

  test("a frame on a rendered page closes the account", () => {
    const { frames, watcher, run, cleanup } = setup();
    const time = fakeClock();
    const step = renderingStep();
    resetRenderingUpdatesForTests();
    try {
      const fade = fakeAnimation("color", 10_000);
      run([fade]);
      watcher.look();
      time.set(16);
      frames.step();
      time.set(PAST_THE_TIMEOUT);
      frames.step();
      time.set(PAST_THE_TIMEOUT + 16);
      frames.step();
      assert.equal(fade.currentTime, 16);

      // The page renders again for a second, and the browser has the
      // animation. Then it stops: that second is not owed.
      step.run();
      time.set(PAST_THE_TIMEOUT + 1016);
      frames.step();
      assert.equal(fade.currentTime, 16, "rendered: the browser's to move");
      time.set(2 * PAST_THE_TIMEOUT + 1016);
      frames.step();
      assert.equal(fade.currentTime, 16, "stopped again: a new account");
      time.set(2 * PAST_THE_TIMEOUT + 1032);
      frames.step();
      assert.equal(fade.currentTime, 32);
    } finally {
      time.restore();
      step.restore();
      resetRenderingUpdatesForTests();
      cleanup();
    }
  });
});
